import type { Worker } from "tesseract.js";

export interface NormalizedCropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface KtpScanResult {
  nik: string | null;
  durationMs: number;
}

const OCR_CHAR_MAP: Record<string, string> = {
  O: "0",
  o: "0",
  D: "0",
  Q: "0",
  I: "1",
  l: "1",
  "|": "1",
  "!": "1",
  Z: "2",
  z: "2",
  S: "5",
  s: "5",
  G: "6",
  B: "8",
};

const CANDIDATE_RUN_REGEX = /[0-9OoDQIl|!ZzSsGB\s\-.:]{16,}/g;
const SEPARATOR_REGEX = /[\s\-.:]+/g;
const CONFUSABLE_CHAR_REGEX = /[OoDQIl|!ZzSsGB]/g;

function isValidNikCandidate(nik: string): boolean {
  if (!/^\d{16}$/.test(nik)) return false;
  if (/^0{6}/.test(nik)) return false;
  if (/^(\d)\1{15}$/.test(nik)) return false;
  return true;
}

function normalizeDigitRun(rawRun: string): string {
  const compact = rawRun.replace(SEPARATOR_REGEX, "");
  if (compact.length < 16) return "";

  const realDigitCount = (compact.match(/\d/g) ?? []).length;
  // Guard against plain Indonesian words made of confusable letters (e.g. GOLONGAN)
  if (realDigitCount < 6 && realDigitCount < compact.length * 0.4) {
    return "";
  }

  return compact.replace(
    CONFUSABLE_CHAR_REGEX,
    (ch) => OCR_CHAR_MAP[ch] ?? ch,
  );
}

/**
 * Extract a 16-digit Indonesian NIK from raw OCR text.
 * Pure function with zero DOM/Tesseract dependencies so it runs in Node tests.
 */
export function extractNikFromOcrText(rawText: string): string | null {
  if (!rawText) return null;

  const lines = rawText.split(/\r?\n/);

  for (const line of lines) {
    const runs = line.match(CANDIDATE_RUN_REGEX);
    if (!runs) continue;

    for (const run of runs) {
      const normalized = normalizeDigitRun(run);
      if (!normalized) continue;

      const matches = normalized.match(/\d{16}/g);
      if (!matches) continue;

      for (const candidate of matches) {
        if (isValidNikCandidate(candidate)) {
          return candidate;
        }
      }
    }
  }

  return null;
}

let workerPromise: Promise<Worker> | null = null;

/**
 * Lazily initialize and cache a single Tesseract worker configured for fast
 * single-line digit recognition in the browser.
 */
export async function warmupKtpOcrWorker(): Promise<Worker | null> {
  if (typeof window === "undefined") return null;

  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import("tesseract.js");
      const worker = await Tesseract.createWorker("eng", 1);
      await worker.setParameters({
        tessedit_char_whitelist: "0123456789",
        tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE,
      });
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }

  return workerPromise;
}

function computeOtsuThreshold(histogram: Uint32Array, totalPixels: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    sum += i * histogram[i];
  }

  let sumBackground = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  let threshold = 128;

  for (let i = 0; i < 256; i++) {
    weightBackground += histogram[i];
    if (weightBackground === 0) continue;

    const weightForeground = totalPixels - weightBackground;
    if (weightForeground === 0) break;

    sumBackground += i * histogram[i];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const diff = meanBackground - meanForeground;
    const betweenVariance = weightBackground * weightForeground * diff * diff;

    if (betweenVariance > maxVariance) {
      maxVariance = betweenVariance;
      threshold = i;
    }
  }

  return threshold;
}

/**
 * Crop and binarize a video frame or image element so dark e-KTP NIK digits
 * stand out cleanly against the blue card background.
 */
export function preprocessNikCrop(
  source: HTMLVideoElement | HTMLImageElement,
  cropNorm?: NormalizedCropBox,
): HTMLCanvasElement {
  const srcW =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;

  const canvas = document.createElement("canvas");
  if (srcW <= 0 || srcH <= 0) {
    canvas.width = 1;
    canvas.height = 1;
    return canvas;
  }

  const sx = cropNorm ? Math.max(0, Math.round(cropNorm.x * srcW)) : 0;
  const sy = cropNorm ? Math.max(0, Math.round(cropNorm.y * srcH)) : 0;
  const sw = cropNorm
    ? Math.max(1, Math.min(srcW - sx, Math.round(cropNorm.w * srcW)))
    : srcW;
  const sh = cropNorm
    ? Math.max(1, Math.min(srcH - sy, Math.round(cropNorm.h * srcH)))
    : srcH;

  const targetWidth = cropNorm ? 640 : 720;
  const scale = targetWidth / sw;
  const targetHeight = Math.max(1, Math.round(sh * scale));

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const data = imageData.data;
  const totalPixels = targetWidth * targetHeight;
  const gray = new Uint8Array(totalPixels);

  let minGray = 255;
  let maxGray = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    gray[p] = lum;
    if (lum < minGray) minGray = lum;
    if (lum > maxGray) maxGray = lum;
  }

  const range = Math.max(1, maxGray - minGray);
  const histogram = new Uint32Array(256);

  for (let p = 0; p < totalPixels; p++) {
    const stretched = Math.min(
      255,
      Math.max(0, Math.round(((gray[p] - minGray) * 255) / range)),
    );
    gray[p] = stretched;
    histogram[stretched]++;
  }

  const threshold = computeOtsuThreshold(histogram, totalPixels);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const bin = gray[p] <= threshold ? 0 : 255;
    data[i] = bin;
    data[i + 1] = bin;
    data[i + 2] = bin;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

export async function scanNikFromVideoFrame(
  video: HTMLVideoElement,
  cropNorm: NormalizedCropBox,
): Promise<KtpScanResult> {
  const start = performance.now();
  const worker = await warmupKtpOcrWorker();
  if (!worker || video.videoWidth === 0 || video.videoHeight === 0) {
    return { nik: null, durationMs: Math.round(performance.now() - start) };
  }

  const canvas = preprocessNikCrop(video, cropNorm);
  const { data } = await worker.recognize(canvas);
  const nik = extractNikFromOcrText(data.text);
  return { nik, durationMs: Math.round(performance.now() - start) };
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar KTP."));
    img.src = url;
  });
}

export async function scanNikFromImageFile(file: File): Promise<KtpScanResult> {
  const start = performance.now();
  const worker = await warmupKtpOcrWorker();
  if (!worker) {
    return { nik: null, durationMs: Math.round(performance.now() - start) };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromUrl(objectUrl);

    // 1. Try top-half NIK band first (fast single-line mode)
    const topBandCanvas = preprocessNikCrop(img, {
      x: 0.08,
      y: 0.14,
      w: 0.84,
      h: 0.28,
    });
    const topResult = await worker.recognize(topBandCanvas);
    let nik = extractNikFromOcrText(topResult.data.text);

    // 2. Fallback to full card image in multi-line block mode
    if (!nik) {
      const Tesseract = await import("tesseract.js");
      try {
        await worker.setParameters({
          tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
        });
        const fullCanvas = preprocessNikCrop(img);
        const fullResult = await worker.recognize(fullCanvas);
        nik = extractNikFromOcrText(fullResult.data.text);
      } finally {
        await worker.setParameters({
          tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE,
        });
      }
    }

    return { nik, durationMs: Math.round(performance.now() - start) };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
