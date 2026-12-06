"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, ScanLine, X } from "lucide-react";
import {
  scanNikFromImageFile,
  scanNikFromVideoFrame,
  warmupKtpOcrWorker,
  type NormalizedCropBox,
} from "@/lib/ktp-ocr";

const NIK_CROP_BOX: NormalizedCropBox = {
  x: 0.12,
  y: 0.38,
  w: 0.76,
  h: 0.22,
};

interface KtpOcrScannerProps {
  onNikDetected: (nik: string, durationMs: number) => void;
  onCameraOpen?: () => void;
  disabled?: boolean;
}

export default function KtpOcrScanner({
  onNikDetected,
  onCameraOpen,
  disabled = false,
}: KtpOcrScannerProps) {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isMountedRef = useRef(true);
  const isCameraOpenRef = useRef(false);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onNikDetectedRef = useRef(onNikDetected);

  useEffect(() => {
    onNikDetectedRef.current = onNikDetected;
  }, [onNikDetected]);

  const stopCamera = useCallback(() => {
    isCameraOpenRef.current = false;
    if (scanTimerRef.current) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (isMountedRef.current) {
      setIsCameraOpen(false);
      setIsPreparing(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const scheduleNextFrame = useCallback(() => {
    const tick = () => {
      if (!isMountedRef.current || !isCameraOpenRef.current) return;

      scanTimerRef.current = setTimeout(async () => {
        if (!isMountedRef.current || !isCameraOpenRef.current) return;

        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0) {
          try {
            const { nik, durationMs } = await scanNikFromVideoFrame(
              video,
              NIK_CROP_BOX,
            );
            if (!isMountedRef.current || !isCameraOpenRef.current) return;

            if (nik) {
              stopCamera();
              setStatusMessage(null);
              setErrorMessage(null);
              onNikDetectedRef.current(nik, durationMs);
              return;
            }
          } catch {
            // Continue scanning next frame on transient frame errors
          }
        }

        tick();
      }, 80);
    };

    tick();
  }, [stopCamera]);

  const handleOpenCamera = async () => {
    if (disabled || isProcessingFile) return;

    if (isCameraOpenRef.current) {
      stopCamera();
      setStatusMessage(null);
      return;
    }

    onCameraOpen?.();
    setErrorMessage(null);
    setStatusMessage("Menyiapkan pemindai KTP...");
    setIsPreparing(true);
    setIsCameraOpen(true);
    isCameraOpenRef.current = true;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Kamera tidak didukung di browser ini. Gunakan tombol Foto KTP.",
        );
      }

      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        }),
        warmupKtpOcrWorker(),
      ]);

      if (!isMountedRef.current || !isCameraOpenRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setIsPreparing(false);
      setStatusMessage("Arahkan baris 16 digit NIK KTP ke dalam kotak");
      scheduleNextFrame();
    } catch (err: unknown) {
      stopCamera();
      setStatusMessage(null);
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Izin kamera ditolak atau kamera tidak tersedia. Gunakan Foto KTP.",
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || disabled) return;

    stopCamera();
    setErrorMessage(null);
    setStatusMessage("Menyiapkan pemindai KTP...");
    setIsProcessingFile(true);

    try {
      const { nik, durationMs } = await scanNikFromImageFile(file);
      if (!isMountedRef.current) return;

      if (nik) {
        setStatusMessage(null);
        onNikDetectedRef.current(nik, durationMs);
      } else {
        setStatusMessage(null);
        setErrorMessage(
          "NIK tidak terbaca dari foto, coba lebih dekat/terang",
        );
      }
    } catch {
      if (!isMountedRef.current) return;
      setStatusMessage(null);
      setErrorMessage("Gagal memproses foto KTP. Silakan coba lagi.");
    } finally {
      if (isMountedRef.current) {
        setIsProcessingFile(false);
      }
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleOpenCamera}
          disabled={disabled || isProcessingFile}
          className={`flex-1 min-w-[150px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            isCameraOpen
              ? "bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100"
              : "bg-[#FBECE7] text-[#D94520] border border-[#D94520]/25 hover:bg-[#F7DDD4]"
          }`}
        >
          {isCameraOpen ? (
            <>
              <X className="w-3.5 h-3.5" />
              <span>Tutup pemindai KTP</span>
            </>
          ) : (
            <>
              <Camera className="w-3.5 h-3.5" />
              <span>Pindai KTP (Kamera)</span>
            </>
          )}
        </button>

        <label
          className={`flex-1 min-w-[130px] px-3 py-2 rounded-xl text-xs font-semibold bg-[#F0EDE4] hover:bg-stone-200/80 text-[#171717] border border-black/[0.08] flex items-center justify-center gap-1.5 transition ${
            disabled || isProcessingFile
              ? "opacity-50 pointer-events-none"
              : "cursor-pointer"
          }`}
        >
          {isProcessingFile ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D94520]" />
              <span>Membaca foto...</span>
            </>
          ) : (
            <>
              <ImagePlus className="w-3.5 h-3.5 text-[#D94520]" />
              <span>Foto KTP</span>
            </>
          )}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={disabled || isProcessingFile}
            onChange={handleFileChange}
          />
        </label>
      </div>

      {isCameraOpen && (
        <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-stone-900 border border-black/[0.12]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Horizontal ROI guide box with outer translucent mask */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute rounded-lg border-2 border-[#FF5A36] shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]"
            style={{
              left: `${NIK_CROP_BOX.x * 100}%`,
              top: `${NIK_CROP_BOX.y * 100}%`,
              width: `${NIK_CROP_BOX.w * 100}%`,
              height: `${NIK_CROP_BOX.h * 100}%`,
            }}
          >
            <span className="absolute -top-5 left-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#D94520] text-white text-[10px] font-bold tracking-wide">
              <ScanLine className="w-3 h-3" />
              <span>BARIS 16 DIGIT NIK</span>
            </span>
          </div>

          {isPreparing && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center gap-2 text-white text-xs font-semibold">
              <Loader2 className="w-4 h-4 animate-spin text-[#FF5A36]" />
              <span>Menyiapkan pemindai KTP...</span>
            </div>
          )}
        </div>
      )}

      {statusMessage && !errorMessage && (
        <p className="text-[11px] font-medium text-[#736E65] flex items-center gap-1.5">
          {isProcessingFile || isPreparing ? (
            <Loader2 className="w-3 h-3 animate-spin text-[#D94520] shrink-0" />
          ) : (
            <ScanLine className="w-3 h-3 text-[#D94520] shrink-0" />
          )}
          <span>{statusMessage}</span>
        </p>
      )}

      {errorMessage && (
        <p role="alert" className="text-[11px] font-semibold text-amber-700">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
