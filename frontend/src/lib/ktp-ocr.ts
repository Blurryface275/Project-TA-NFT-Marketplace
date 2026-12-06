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
  rawText?: string;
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

function isValidProvinceCode(nik: string): boolean {
  const prov = Number(nik.slice(0, 2));
  return prov >= 11 && prov <= 94;
}

function findBestSlidingNik(normalized: string): string | null {
  let fallback: string | null = null;
  for (let i = 0; i <= normalized.length - 16; i++) {
    const candidate = normalized.slice(i, i + 16);
    if (!isValidNikCandidate(candidate)) continue;
    if (isValidProvinceCode(candidate)) {
      return candidate;
    }
    if (!fallback) {
      fallback = candidate;
    }
  }
  return fallback;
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

      if (normalized.length === 16) {
        if (isValidNikCandidate(normalized)) {
          return normalized;
        }
        continue;
      }

      // If run has > 16 digits (e.g. "1 3578012345670001"), prefer an exact 16-digit token first
      const tokens = run.trim().split(/\s+/);
      for (const token of tokens) {
        const normToken = normalizeDigitRun(token);
        if (normToken.length === 16 && isValidNikCandidate(normToken)) {
          return normToken;
        }
      }

      // Otherwise check sliding windows, preferring valid Indonesian province codes (11..94)
      const slidingMatch = findBestSlidingNik(normalized);
      if (slidingMatch) {
        return slidingMatch;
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
        tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
        user_defined_dpi: "300",
      });
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }

  return workerPromise;
}

/**
 * Crop and apply percentile contrast-enhanced grayscale (p5..p90 linear stretch
 * with mild contrast boost) so dark e-KTP NIK digits stand out cleanly while
 * preserving anti-aliased edges for Tesseract's LSTM.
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
  const histogram = new Uint32Array(256);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    gray[p] = lum;
    histogram[lum]++;
  }

  const p5Target = totalPixels * 0.05;
  const p90Target = totalPixels * 0.9;
  let cumulative = 0;
  let p5 = 0;
  let p90 = 255;
  let foundP5 = false;

  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i];
    if (!foundP5 && cumulative >= p5Target) {
      p5 = i;
      foundP5 = true;
    }
    if (cumulative >= p90Target) {
      p90 = i;
      break;
    }
  }

  const range = Math.max(1, p90 - p5);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const norm = Math.min(1, Math.max(0, (i - p5) / range));
    // Mild contrast boost around midpoint: dark text -> 0..40, card bg -> 200..255
    const boosted = Math.min(1, Math.max(0, (norm - 0.5) * 1.35 + 0.5));
    lut[i] = Math.round(boosted * 255);
  }

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const val = lut[gray[p]];
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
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
  return {
    nik,
    durationMs: Math.round(performance.now() - start),
    rawText: data.text,
  };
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

    // 1. Try top-half NIK band first
    const topBandCanvas = preprocessNikCrop(img, {
      x: 0.05,
      y: 0.12,
      w: 0.9,
      h: 0.35,
    });
    const topResult = await worker.recognize(topBandCanvas);
    let nik = extractNikFromOcrText(topResult.data.text);
    let rawText = topResult.data.text;

    // 2. Fallback to full card image (contrast-enhanced)
    if (!nik) {
      const fullCanvas = preprocessNikCrop(img);
      const fullResult = await worker.recognize(fullCanvas);
      nik = extractNikFromOcrText(fullResult.data.text);
      if (fullResult.data.text.trim()) {
        rawText = fullResult.data.text;
      }
    }

    // 3. Fallback to raw uncropped image (in case contrast stretch hurt clean/dark photos)
    if (!nik) {
      const rawResult = await worker.recognize(img);
      nik = extractNikFromOcrText(rawResult.data.text);
      if (rawResult.data.text.trim()) {
        rawText = rawResult.data.text;
      }
    }

    return {
      nik,
      durationMs: Math.round(performance.now() - start),
      rawText,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
