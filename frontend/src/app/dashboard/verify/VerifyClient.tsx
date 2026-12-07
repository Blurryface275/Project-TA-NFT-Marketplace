"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import type { Html5Qrcode } from "html5-qrcode";
import {
  verifyDualScanAction,
  readTicketNfcAction,
  verifyNfcTagPayloadAction,
  lookupScannedTicketAction,
  getPendingNfcWritesAction,
  dismissPendingNfcWriteAction,
  type PendingNfcWriteItem,
  DualScanState,
} from "./actions";
import {
  readLocalNfcBridge,
  type NfcMode,
  type NfcStatus,
} from "@/lib/nfc-bridge";
import { detectNfcMode, writeTicketWithNfcFallback } from "@/lib/nfc-client";
import KtpOcrScanner from "./KtpOcrScanner";
import { warmupKtpOcrWorker } from "@/lib/ktp-ocr";
import { formatTicketId } from "@/lib/utils";
import {
  QrCode,
  UserCheck,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Camera,
  Keyboard,
  RefreshCw,
  Loader2,
  ExternalLink,
  Calendar,
  Ticket,
  Nfc,
  SwitchCamera,
} from "lucide-react";

interface ScannedTicketData {
  tokenId: number;
  eventName?: string;
  categoryName?: string;
  ownerName?: string | null;
  venueLocation?: string | null;
  startDate?: string | null;
  used?: boolean;
  walletAddress: string;
  owner?: string;
  signedAt?: string;
  expiresInSeconds?: number;
  signature: string;
  authenticatorData?: string;
  clientDataJSON?: string;
  credentialId?: string;
  nonce?: number;
  nfcTagUid?: string;
  nfcProof?: string;
}

function formatWibDate(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return `${formatted} WIB`;
}

function VerificationResultCard({
  result,
  onReset,
  resetLabel,
  nfcAvailable = false,
  isWritingNfc = false,
  nfcFeedback = null,
  onWriteNfc,
}: {
  result: DualScanState;
  onReset: () => void;
  resetLabel: string;
  nfcAvailable?: boolean;
  isWritingNfc?: boolean;
  nfcFeedback?: { success: boolean; message: string } | null;
  onWriteNfc?: (tokenId: number) => void;
}) {
  const purchasedAtText = formatWibDate(result.purchasedAt) ?? "-";
  const kycVerifiedText = formatWibDate(result.kycVerifiedAt);
  const ticketParts = [
    result.eventName,
    result.categoryName,
    result.tokenId !== undefined
      ? `#${formatTicketId(String(result.tokenId))}`
      : null,
  ].filter(Boolean);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`p-5 rounded-2xl border text-xs space-y-3 ${
        result.success
          ? "bg-emerald-50 border-emerald-300 text-emerald-950"
          : "bg-rose-50 border-rose-300 text-rose-950"
      }`}
    >
      <div className="flex items-center gap-2 font-black text-sm">
        {result.success ? (
          <>
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>BOLEH MASUK — TIKET VALID</span>
          </>
        ) : (
          <>
            <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>DITOLAK — TIKET TIDAK VALID</span>
          </>
        )}
      </div>

      <p className="font-semibold text-xs leading-relaxed">{result.message}</p>

      {result.success && (
        <div className="pt-3 border-t border-emerald-200 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white/80 border border-emerald-200/80 rounded-xl p-3">
            <div>
              <p className="text-[11px] font-semibold text-emerald-800">
                Nama Pemilik Tiket
              </p>
              <p className="text-xs font-bold text-emerald-950 mt-0.5">
                {result.ownerName || "Pemegang Tiket Terverifikasi"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-emerald-800">
                Tanggal Pembelian
              </p>
              <p className="text-xs font-bold text-emerald-950 mt-0.5">
                {purchasedAtText}
              </p>
            </div>
          </div>

          <div className="bg-white/80 border border-emerald-200/80 rounded-xl p-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
              Kredensial Publik Pembeli
            </p>
            <dl className="space-y-1.5 text-[11px]">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-emerald-800 font-medium">Identitas KTP</dt>
                <dd className="font-bold text-emerald-950 sm:text-right">
                  Terverifikasi &amp; cocok dengan KTP fisik
                  {kycVerifiedText && (
                    <span className="block font-normal text-emerald-800">
                      Terdaftar sejak {kycVerifiedText}
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-emerald-800 font-medium">
                  Bukti Kepemilikan
                </dt>
                <dd className="font-bold text-emerald-950 sm:text-right">
                  {result.verificationMethod || "-"}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-emerald-800 font-medium">
                  Tiket &amp; Acara
                </dt>
                <dd className="font-bold text-emerald-950 sm:text-right">
                  {ticketParts.length > 0 ? ticketParts.join(" • ") : "-"}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {result.success && result.txHash && (
        <div className="pt-2 border-t border-emerald-200 flex items-center justify-between text-[11px]">
          <span className="text-emerald-800">Bukti keaslian tiket:</span>
          <a
            href={`https://sepolia.etherscan.io/tx/${result.txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono underline flex items-center gap-1 font-bold"
          >
            <span>Lihat bukti</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {result.success &&
        nfcAvailable &&
        result.tokenId !== undefined &&
        onWriteNfc && (
          <div className="pt-2 border-t border-emerald-200 space-y-2">
            <button
              type="button"
              onClick={() => onWriteNfc(result.tokenId!)}
              disabled={isWritingNfc}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              {isWritingNfc ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menulis ke Tag NFC (tempelkan gelang)...</span>
                </>
              ) : (
                <>
                  <Nfc className="w-3.5 h-3.5" />
                  <span>Tulis ke Tag NFC (Gelang/Souvenir)</span>
                </>
              )}
            </button>
            {nfcFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                  nfcFeedback.success
                    ? "bg-white border-emerald-300 text-emerald-900"
                    : "bg-rose-50 border-rose-200 text-rose-800"
                }`}
              >
                {nfcFeedback.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{nfcFeedback.message}</span>
              </div>
            )}
          </div>
        )}

      <button
        type="button"
        onClick={onReset}
        className="w-full mt-3 py-2.5 bg-white border border-black/[0.08] rounded-xl text-[#171717] font-bold text-xs text-center hover:bg-stone-50 transition cursor-pointer"
      >
        {resetLabel}
      </button>
    </div>
  );
}

export default function VerifyClient() {
  const searchParams = useSearchParams();
  const eventIdParam = searchParams.get("eventId");

  const [activeTab, setActiveTab] = useState<"camera" | "nfc" | "manual">(
    "camera",
  );
  const [nfcStatus, setNfcStatus] = useState<NfcStatus>({
    available: false,
    readers: [],
    activeCardUid: null,
  });
  const [nfcMode, setNfcMode] = useState<NfcMode>("none");
  const [isCheckingNfc, setIsCheckingNfc] = useState<boolean>(false);
  const [isReadingNfc, setIsReadingNfc] = useState<boolean>(false);
  const [nfcReadError, setNfcReadError] = useState<string | null>(null);
  const [isWritingManualNfc, setIsWritingManualNfc] = useState<boolean>(false);
  const [manualNfcFeedback, setManualNfcFeedback] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [isWritingPostVerifyNfc, setIsWritingPostVerifyNfc] =
    useState<boolean>(false);
  const [postVerifyNfcFeedback, setPostVerifyNfcFeedback] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [pendingNfcQueue, setPendingNfcQueue] = useState<PendingNfcWriteItem[]>(
    [],
  );
  const [isAutoWritingNfc, setIsAutoWritingNfc] = useState<boolean>(false);
  const [autoNfcFeedback, setAutoNfcFeedback] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const autoWritingRef = useRef<boolean>(false);
  const attemptedAutoTokenIdsRef = useRef<Set<number>>(new Set());

  const [scannedData, setScannedData] = useState<ScannedTicketData | null>(
    null,
  );
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">(
    "environment",
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [nikInput, setNikInput] = useState<string>("");

  const [manualTokenId, setManualTokenId] = useState<string>("");
  const [manualNik, setManualNik] = useState<string>("");
  const [cameraOcrBadge, setCameraOcrBadge] = useState<string | null>(null);
  const [manualOcrBadge, setManualOcrBadge] = useState<string | null>(null);

  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [verifyResult, setVerifyResult] = useState<DualScanState | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const nikInputElemRef = useRef<HTMLInputElement>(null);
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const isVerifyingRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const nikInputRef = useRef<string>("");
  const nfcAutoTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    nikInputRef.current = nikInput;
  }, [nikInput]);

  useEffect(() => {
    void warmupKtpOcrWorker();
  }, []);

  const refreshNfcStatus = useCallback(async () => {
    setIsCheckingNfc(true);
    try {
      const { mode, status } = await detectNfcMode();
      setNfcMode(mode);
      setNfcStatus(status);
    } catch {
      setNfcMode("none");
      setNfcStatus({ available: false, readers: [], activeCardUid: null });
    } finally {
      setIsCheckingNfc(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    detectNfcMode()
      .then(({ mode, status }) => {
        if (active) {
          setNfcMode(mode);
          setNfcStatus(status);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const formatOcrDurationBadge = (durationMs: number) => {
    const secs = (durationMs / 1000).toFixed(1).replace(".", ",");
    return `NIK terbaca otomatis (${secs} dtk)`;
  };

  const handleCameraOcrDetected = (nik: string, durationMs: number) => {
    playBeep(true);
    setNikInput(nik);
    setCameraOcrBadge(formatOcrDurationBadge(durationMs));
    nikInputElemRef.current?.focus();
  };

  const handleManualOcrDetected = (nik: string, durationMs: number) => {
    playBeep(true);
    setManualNik(nik);
    setManualOcrBadge(formatOcrDurationBadge(durationMs));
  };

  const stopQrCameraForOcr = () => {
    if (cameraActive) {
      setCameraActive(false);
    }
  };

  const playBeep = (isSuccess: boolean) => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(isSuccess ? 880 : 330, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.01,
        ctx.currentTime + (isSuccess ? 0.2 : 0.4),
      );
      osc.start();
      osc.stop(ctx.currentTime + (isSuccess ? 0.2 : 0.4));
    } catch {}
  };

  useEffect(() => {
    let isMounted = true;

    const stopScanner = async () => {
      const scanner = html5QrCodeRef.current;
      html5QrCodeRef.current = null;
      if (!scanner) return;
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
      } catch {}
      try {
        scanner.clear();
      } catch {}
    };

    if (activeTab !== "camera" || !cameraActive) {
      void stopScanner();
      return;
    }

    let startTimer: ReturnType<typeof setTimeout> | null = null;

    const startScanner = async () => {
      setCameraError(null);
      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Browser tidak mendukung akses kamera atau halaman tidak dibuka lewat HTTPS.",
          );
        }

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (!isMounted) return;

        await stopScanner();
        if (!isMounted) return;

        const qrCodeScanner = new Html5Qrcode("qr-reader-container", {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        html5QrCodeRef.current = qrCodeScanner;

        const scanConfig = {
          fps: 25,
          videoConstraints: {
            facingMode: cameraFacing,
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        };

        const onScanCallback = async (decodedText: string) => {
          if (isVerifyingRef.current || isPausedRef.current) return;

          try {
            const parsed = JSON.parse(decodedText) as ScannedTicketData;
            if (parsed.tokenId && (parsed.walletAddress || parsed.owner)) {
              const signedMs = parsed.signedAt
                ? Date.parse(parsed.signedAt)
                : NaN;
              const now = Date.now();

              if (
                isNaN(signedMs) ||
                now - signedMs > 60_000 ||
                now - signedMs < -5_000
              ) {
                isPausedRef.current = true;
                try {
                  if (html5QrCodeRef.current?.isScanning) {
                    html5QrCodeRef.current.pause();
                  }
                } catch {}

                playBeep(false);
                setScanError(
                  "QR Code tiket sudah kedaluwarsa (lebih dari 60 detik). Minta pengunjung menekan 'Perbarui QR' di HP-nya, lalu arahkan ulang ke kamera.",
                );

                setTimeout(() => {
                  if (!isMounted) return;
                  isPausedRef.current = false;
                  try {
                    html5QrCodeRef.current?.resume();
                  } catch {}
                }, 1500);
                return;
              }

              isPausedRef.current = true;

              try {
                if (html5QrCodeRef.current?.isScanning) {
                  html5QrCodeRef.current.pause();
                }
              } catch {}

              const completeData: ScannedTicketData = {
                ...parsed,
                walletAddress: parsed.walletAddress || parsed.owner || "",
              };
              setScannedData(completeData);
              setVerifyResult(null);
              setScanError(null);

              // Beri nada beep bahwa QR berhasil terbaca
              playBeep(true);

              // Lengkapi info manusiawi tiket (nama pemilik, event, lokasi, tanggal, status)
              void lookupScannedTicketAction(Number(parsed.tokenId)).then(
                (info) => {
                  if (!isMounted || !info.success) return;
                  setScannedData((prev) =>
                    prev && Number(prev.tokenId) === Number(parsed.tokenId)
                      ? {
                          ...prev,
                          eventName: info.eventName || prev.eventName,
                          categoryName: info.categoryName || prev.categoryName,
                          ownerName: info.ownerName ?? prev.ownerName,
                          venueLocation:
                            info.venueLocation ?? prev.venueLocation,
                          startDate: info.startDate ?? prev.startDate,
                          used: info.used ?? prev.used,
                        }
                      : prev,
                  );
                },
              );

              // Auto-focus ke input NIK KTP untuk operator tanpa mematikan input textbox
              setTimeout(() => {
                nikInputElemRef.current?.focus();
              }, 150);
            }
          } catch {}
        };

        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (!isMounted) return;

        const targetRegex =
          cameraFacing === "environment"
            ? /back|rear|belakang|environment/i
            : /front|depan|user|selfie/i;
        const matchedCamera = cameras.find((c) => targetRegex.test(c.label));
        const fallbackCamera =
          cameraFacing === "environment"
            ? cameras[cameras.length - 1]
            : cameras[0];
        const chosenCameraId = matchedCamera?.id ?? fallbackCamera?.id;

        try {
          if (chosenCameraId) {
            await qrCodeScanner.start(
              chosenCameraId,
              { fps: 25 },
              onScanCallback,
              () => {},
            );
          } else {
            await qrCodeScanner.start(
              { facingMode: cameraFacing },
              scanConfig,
              onScanCallback,
              () => {},
            );
          }
        } catch {
          await qrCodeScanner.start(
            { facingMode: cameraFacing },
            { fps: 25 },
            onScanCallback,
            () => {},
          );
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        setCameraError(
          err instanceof Error
            ? err.message
            : "Izin kamera ditolak atau kamera tidak tersedia. Gunakan pencarian manual.",
        );
        setCameraActive(false);
      }
    };

    // Tunggu 1 frame agar #qr-reader-container sudah visible sebelum start()
    startTimer = setTimeout(() => {
      if (isMounted) void startScanner();
    }, 50);

    return () => {
      isMounted = false;
      if (startTimer) clearTimeout(startTimer);
      void stopScanner();
    };
  }, [cameraActive, activeTab, cameraFacing]);

  const handleProcessDualScanCamera = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!scannedData || nikInput.trim().length !== 16) return;

    setIsVerifying(true);
    setVerifyResult(null);

    const res = await verifyDualScanAction({
      tokenId: Number(scannedData.tokenId),
      walletAddress: scannedData.walletAddress,
      signedAt: scannedData.signedAt,
      signature: scannedData.signature,
      authenticatorData: scannedData.authenticatorData,
      clientDataJSON: scannedData.clientDataJSON,
      credentialId: scannedData.credentialId,
      nonce: scannedData.nonce,
      nik: nikInput.trim(),
      nfcTagUid: scannedData.nfcTagUid,
      nfcProof: scannedData.nfcProof,
    });

    playBeep(res.success);
    setVerifyResult(res);
    setIsVerifying(false);
  };

  const handleReadNfc = useCallback(async () => {
    if (isReadingNfc) return;
    setIsReadingNfc(true);
    setNfcReadError(null);
    setVerifyResult(null);
    setScanError(null);

    try {
      const res =
        nfcMode === "bridge"
          ? await (async () => {
              const bridgeRead = await readLocalNfcBridge();
              return verifyNfcTagPayloadAction({
                tagUid: bridgeRead.tagUid,
                rawText: bridgeRead.rawText,
              });
            })()
          : await readTicketNfcAction();
      if (res.success && res.tokenId) {
        setScannedData({
          tokenId: res.tokenId,
          walletAddress: res.walletAddress || "",
          signature: "0xnfc",
          nfcTagUid: res.tagUid,
          nfcProof: res.nfcProof,
          eventName: res.eventName,
          categoryName: res.categoryName,
          ownerName: res.ownerName ?? null,
          venueLocation: res.venueLocation ?? null,
          startDate: res.startDate ?? null,
          used: res.used,
          signedAt: new Date().toISOString(),
        });
        playBeep(true);
        setTimeout(() => {
          nikInputElemRef.current?.focus();
        }, 150);
      } else {
        playBeep(false);
        setNfcReadError(
          res.message || "Gagal membaca kartu/gelang NFC. Silakan coba tap ulang.",
        );
      }
    } catch (err: unknown) {
      playBeep(false);
      setNfcReadError(
        err instanceof Error ? err.message : "Gagal membaca kartu/gelang NFC.",
      );
    } finally {
      setIsReadingNfc(false);
    }
  }, [isReadingNfc, nfcMode]);

  useEffect(() => {
    if (activeTab !== "nfc") {
      nfcAutoTriggeredRef.current = false;
      return;
    }
    if (
      nfcStatus.available &&
      !scannedData &&
      !isReadingNfc &&
      !nfcAutoTriggeredRef.current
    ) {
      nfcAutoTriggeredRef.current = true;
      void handleReadNfc();
    }
  }, [activeTab, nfcStatus.available, scannedData, isReadingNfc, handleReadNfc]);

  const handleWriteManualNfc = async () => {
    const tokenIdNum = Number(manualTokenId.replace(/-/g, ""));
    if (!manualTokenId || isNaN(tokenIdNum) || tokenIdNum <= 0 || isWritingManualNfc) {
      return;
    }
    setIsWritingManualNfc(true);
    setManualNfcFeedback(null);

    try {
      const res = await writeTicketWithNfcFallback({
        tokenId: tokenIdNum,
        mode: nfcMode,
      });
      setManualNfcFeedback({
        success: res.success,
        message: res.message,
      });
    } catch (err: unknown) {
      setManualNfcFeedback({
        success: false,
        message:
          err instanceof Error ? err.message : "Gagal menulis ke tag NFC.",
      });
    } finally {
      setIsWritingManualNfc(false);
    }
  };

  const handleProcessDualScanManual = async (e: React.FormEvent) => {
    e.preventDefault();

    const tokenIdNum = Number(manualTokenId.replace(/-/g, ""));
    if (!manualTokenId || isNaN(tokenIdNum) || tokenIdNum <= 0) return;
    if (manualNik.trim().length !== 16) return;

    setIsVerifying(true);
    setVerifyResult(null);

    const res = await verifyDualScanAction({
      tokenId: tokenIdNum,
      walletAddress: "",
      signedAt: new Date().toISOString(),
      signature: "0xmanual",
      nik: manualNik.trim(),
    });

    playBeep(res.success);
    setVerifyResult(res);
    setIsVerifying(false);
  };

  const handleWritePostVerifyNfc = async (tokenIdNum: number) => {
    if (!tokenIdNum || isNaN(tokenIdNum) || tokenIdNum <= 0 || isWritingPostVerifyNfc) {
      return;
    }
    setIsWritingPostVerifyNfc(true);
    setPostVerifyNfcFeedback(null);
    try {
      const res = await writeTicketWithNfcFallback({
        tokenId: tokenIdNum,
        mode: nfcMode,
      });
      setPostVerifyNfcFeedback({
        success: res.success,
        message: res.message,
      });
    } catch (err: unknown) {
      setPostVerifyNfcFeedback({
        success: false,
        message:
          err instanceof Error ? err.message : "Gagal menulis ke tag NFC.",
      });
    } finally {
      setIsWritingPostVerifyNfc(false);
    }
  };

  const handleAutoWriteQueuedNfc = useCallback(
    async (item: PendingNfcWriteItem) => {
      if (autoWritingRef.current || !nfcStatus.available) return;
      autoWritingRef.current = true;
      setIsAutoWritingNfc(true);
      setAutoNfcFeedback(null);

      try {
        const res = await writeTicketWithNfcFallback({
          tokenId: item.tokenId,
          mode: nfcMode,
        });
        if (res.success) {
          playBeep(true);
          setAutoNfcFeedback({
            success: true,
            message: `Gelang NFC #${formatTicketId(String(item.tokenId))} (${item.ownerName || "Pengunjung"}) berhasil ditulis otomatis!`,
          });
          setPendingNfcQueue((prev) =>
            prev.filter((q) => q.tokenId !== item.tokenId),
          );
        } else {
          playBeep(false);
          setAutoNfcFeedback({
            success: false,
            message:
              res.message ||
              `Gagal menulis otomatis #${formatTicketId(String(item.tokenId))}. Tempelkan gelang lalu klik Tulis sekarang.`,
          });
        }
      } catch (err: unknown) {
        playBeep(false);
        setAutoNfcFeedback({
          success: false,
          message:
            err instanceof Error ? err.message : "Gagal menulis ke tag NFC.",
        });
      } finally {
        autoWritingRef.current = false;
        setIsAutoWritingNfc(false);
      }
    },
    [nfcMode, nfcStatus.available],
  );

  useEffect(() => {
    if (!nfcStatus.available) return;
    let active = true;

    const pollPending = async () => {
      const res = await getPendingNfcWritesAction();
      if (!active || !res.success) return;
      setPendingNfcQueue(res.items);

      const head = res.items[0];
      if (
        head &&
        !autoWritingRef.current &&
        !attemptedAutoTokenIdsRef.current.has(head.tokenId)
      ) {
        attemptedAutoTokenIdsRef.current.add(head.tokenId);
        void handleAutoWriteQueuedNfc(head);
      }
    };

    void pollPending();
    const interval = setInterval(() => {
      void pollPending();
    }, 2500);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [nfcStatus.available, handleAutoWriteQueuedNfc]);

  const handleDismissPendingNfc = async (tokenId: number) => {
    await dismissPendingNfcWriteAction(tokenId);
    setPendingNfcQueue((prev) => prev.filter((q) => q.tokenId !== tokenId));
    setAutoNfcFeedback(null);
  };

  const handleReset = () => {
    setScannedData(null);
    setNikInput("");
    setManualTokenId("");
    setManualNik("");
    setCameraOcrBadge(null);
    setManualOcrBadge(null);
    setVerifyResult(null);
    setScanError(null);
    setNfcReadError(null);
    setManualNfcFeedback(null);
    setPostVerifyNfcFeedback(null);
    isVerifyingRef.current = false;
    if (activeTab === "camera") {
      try {
        if (isPausedRef.current && html5QrCodeRef.current) {
          html5QrCodeRef.current.resume();
          isPausedRef.current = false;
        } else if (!cameraActive) {
          isPausedRef.current = false;
          setCameraActive(true);
        }
      } catch {
        isPausedRef.current = false;
        setCameraActive(true);
      }
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* 1. Header Gate Access Control */}
      <div className="bg-white rounded-2xl border border-black/[0.08] p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#FBECE7] border border-[#D94520]/20 text-[#D94520] text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              Terminal gerbang venue
            </span>
            {eventIdParam && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F0EDE4] text-[#171717] text-xs font-medium">
                <Calendar className="w-3 h-3 text-[#D94520]" />
                Event #{eventIdParam}
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#171717] tracking-tight">
            Verifikasi masuk dual-scan
          </h1>
          <p className="text-xs text-[#736E65]">
            Validasi QR dinamis dipadukan dengan pencocokan hash NIK KTP
            penonton.
          </p>
        </div>

        {/* Tab Toggle */}
        <div className="w-full sm:w-auto grid grid-cols-3 bg-[#F0EDE4] p-1 rounded-xl gap-1 select-none">
          <button
            type="button"
            onClick={() => {
              setActiveTab("camera");
              setVerifyResult(null);
            }}
            className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "camera"
                ? "bg-white text-[#171717] shadow-xs"
                : "text-[#736E65] hover:text-[#171717]"
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Kamera QR</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("nfc");
              if (html5QrCodeRef.current?.isScanning) {
                html5QrCodeRef.current.stop().catch(() => {});
              }
              setCameraActive(false);
              setVerifyResult(null);
              setNfcReadError(null);
            }}
            className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "nfc"
                ? "bg-white text-[#171717] shadow-xs"
                : "text-[#736E65] hover:text-[#171717]"
            }`}
          >
            <Nfc className="w-3.5 h-3.5" />
            <span>Tap NFC</span>
            {nfcStatus.available && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("manual");
              if (html5QrCodeRef.current?.isScanning) {
                html5QrCodeRef.current.stop().catch(() => {});
              }
              setCameraActive(false);
              setVerifyResult(null);
            }}
            className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "manual"
                ? "bg-white text-[#171717] shadow-xs"
                : "text-[#736E65] hover:text-[#171717]"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Cari manual</span>
          </button>
        </div>
      </div>

      {/* Auto-Write NFC Queue Banner (aktif di laptop dengan reader ACR122U) */}
      {nfcStatus.available &&
        (pendingNfcQueue.length > 0 || autoNfcFeedback) && (
          <div className="max-w-3xl mx-auto rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs space-y-2.5">
            {pendingNfcQueue.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#FFF5F2] border border-[#FF5A36]/20 flex items-center justify-center shrink-0">
                    {isAutoWritingNfc ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#FF5A36]" />
                    ) : (
                      <Nfc className="w-4 h-4 text-[#FF5A36]" />
                    )}
                  </div>
                  <div className="text-xs">
                    <p className="font-bold text-[#171717]">
                      {isAutoWritingNfc
                        ? `Menulis otomatis ke NFC: #${formatTicketId(String(pendingNfcQueue[0].tokenId))}`
                        : `Antrean tulis NFC (${pendingNfcQueue.length}): #${formatTicketId(String(pendingNfcQueue[0].tokenId))}`}
                    </p>
                    <p className="text-[#736E65]">
                      {pendingNfcQueue[0].ownerName || "Pengunjung"} •{" "}
                      {[
                        pendingNfcQueue[0].eventName,
                        pendingNfcQueue[0].categoryName,
                      ]
                        .filter(Boolean)
                        .join(" • ") || "Tiket terverifikasi"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isAutoWritingNfc && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAutoWriteQueuedNfc(pendingNfcQueue[0])
                      }
                      className="px-3 py-1.5 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs font-bold transition cursor-pointer"
                    >
                      Tulis sekarang
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void handleDismissPendingNfc(pendingNfcQueue[0].tokenId)
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#F0EDE4] hover:bg-stone-200 text-[#171717] text-xs font-semibold transition cursor-pointer"
                  >
                    Lewati
                  </button>
                </div>
              </div>
            )}

            {autoNfcFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                  autoNfcFeedback.success
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                }`}
              >
                {autoNfcFeedback.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>{autoNfcFeedback.message}</span>
              </div>
            )}
          </div>
        )}

      {/* 2. Verification Area */}
      {activeTab === "camera" || activeTab === "nfc" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Left Viewfinder / NFC Reader */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-black/[0.06] pb-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-[#D94520] text-white text-xs font-bold flex items-center justify-center">
                  1
                </span>
                <h2 className="text-sm font-bold text-[#171717]">
                  {activeTab === "nfc" ? "Tap kartu / gelang NFC" : "Pindai QR dinamis"}
                </h2>
              </div>
              {activeTab === "camera" ? (
                <div className="flex items-center gap-2">
                  {cameraActive && (
                    <button
                      type="button"
                      onClick={() =>
                        setCameraFacing((prev) =>
                          prev === "environment" ? "user" : "environment",
                        )
                      }
                      title={
                        cameraFacing === "environment"
                          ? "Ganti ke kamera depan"
                          : "Ganti ke kamera belakang"
                      }
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer bg-[#F0EDE4] text-[#171717] hover:bg-stone-200"
                    >
                      <SwitchCamera className="w-3.5 h-3.5" />
                      <span>
                        {cameraFacing === "environment" ? "Belakang" : "Depan"}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCameraActive((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                      cameraActive
                        ? "bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100"
                        : "bg-[#F0EDE4] text-[#171717] hover:bg-stone-200"
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{cameraActive ? "Matikan" : "Nyalakan kamera"}</span>
                  </button>
                </div>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                    nfcStatus.available
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-amber-50 border-amber-200 text-amber-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      nfcStatus.available ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {nfcStatus.available
                    ? "ACS ACR122 Terhubung"
                    : "Reader NFC tidak terdeteksi"}
                </span>
              )}
            </div>

            {activeTab === "camera" && (
              <>
                {cameraError && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => setActiveTab("manual")}
                        className="underline font-bold text-amber-900"
                      >
                        Beralih ke input manual ➔
                      </button>
                    </div>
                  </div>
                )}

                <div className={cameraActive ? "space-y-3" : "hidden"}>
                  <div
                    id="qr-reader-container"
                    className="w-full overflow-hidden rounded-xl border border-dashed border-stone-300 bg-stone-50"
                  />
                  <p className="text-[11px] text-center text-[#736E65]">
                    Arahkan QR dinamis penonton ke dalam bingkai pemindai.
                  </p>
                </div>

                {!cameraActive && !scannedData ? (
                  <div className="py-12 border border-dashed border-stone-200 rounded-xl bg-[#F0EDE4]/40 flex flex-col items-center justify-center gap-3 text-center px-4">
                    <div className="w-12 h-12 rounded-xl bg-white border border-black/[0.08] flex items-center justify-center text-[#736E65]">
                      <QrCode className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#171717]">
                        Pemindai kamera tidak aktif
                      </p>
                      <p className="text-[11px] text-[#736E65] mt-0.5">
                        Click &apos;Start Camera&apos; to begin continuous scanning.
                      </p>
                    </div>
                  </div>
                ) : null}
              </>
            )}

            {activeTab === "nfc" && !scannedData && (
              <div className="py-8 border border-dashed border-stone-200 rounded-xl bg-[#F0EDE4]/40 flex flex-col items-center justify-center gap-4 text-center px-5">
                <div
                  className={`w-14 h-14 rounded-2xl border flex items-center justify-center ${
                    nfcStatus.available
                      ? "bg-[#FBECE7] border-[#D94520]/20 text-[#D94520]"
                      : "bg-white border-black/[0.08] text-[#736E65]"
                  }`}
                >
                  {isReadingNfc ? (
                    <Loader2 className="w-7 h-7 animate-spin" />
                  ) : (
                    <Nfc className="w-7 h-7" />
                  )}
                </div>

                <div className="space-y-1 max-w-sm">
                  <p className="text-xs font-bold text-[#171717]">
                    {nfcStatus.available
                      ? "ACS ACR122 Terhubung"
                      : "Reader NFC tidak terdeteksi — pastikan alat tercolok di komputer"}
                  </p>
                  <p className="text-[11px] text-[#736E65]">
                    {nfcStatus.available
                      ? "Tempelkan kartu atau gelang NFC pengunjung ke permukaan reader."
                      : "Hubungkan perangkat reader ACS ACR122 melalui USB. Jika web dibuka dari VPS, jalankan npm run nfc:bridge di laptop yang terhubung ke ACS ACR122."}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleReadNfc}
                    disabled={!nfcStatus.available || isReadingNfc}
                    className="px-4 py-2.5 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs font-bold transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isReadingNfc ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Menunggu tap kartu NFC...</span>
                      </>
                    ) : (
                      <>
                        <Nfc className="w-4 h-4" />
                        <span>Tunggu Tap Kartu NFC</span>
                      </>
                    )}
                  </button>

                  {!nfcStatus.available && (
                    <button
                      type="button"
                      onClick={() => void refreshNfcStatus()}
                      disabled={isCheckingNfc}
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-black/[0.08] hover:bg-stone-50 text-[#171717] text-xs font-semibold transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isCheckingNfc ? "animate-spin" : ""}`}
                      />
                      <span>Cek ulang reader</span>
                    </button>
                  )}
                </div>

                {nfcReadError && (
                  <div className="w-full p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 text-left">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{nfcReadError}</span>
                  </div>
                )}
              </div>
            )}

            {scannedData && (
              <div className="bg-[#F0EDE4] rounded-xl p-4 border border-black/[0.06] space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-[#D94520] uppercase tracking-wider">
                      {scannedData.categoryName || "Tiket terpindai"}
                    </span>
                    <h3 className="text-sm font-bold text-[#171717]">
                      {scannedData.eventName || `Pass #${scannedData.tokenId}`}
                    </h3>
                  </div>
                  <span className="font-mono text-xs font-bold bg-white px-2.5 py-1 rounded-lg border border-black/[0.08] text-[#171717]">
                    #{scannedData.tokenId}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-[#736E65] pt-2 border-t border-black/[0.06]">
                  <div className="flex justify-between gap-2">
                    <span>Pemilik tiket:</span>
                    <span className="font-semibold text-right text-[#171717]">
                      {scannedData.ownerName || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Lokasi event:</span>
                    <span className="font-medium text-right text-[#171717]">
                      {scannedData.venueLocation || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Tanggal &amp; waktu:</span>
                    <span className="font-medium text-right text-[#171717]">
                      {formatWibDate(scannedData.startDate) || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span>Status tiket:</span>
                    {scannedData.used === undefined ? (
                      <span className="text-[#171717]">-</span>
                    ) : scannedData.used ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        Sudah digunakan
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Aktif (belum dipakai)
                      </span>
                    )}
                  </div>
                  {scannedData.nfcTagUid && (
                    <div className="flex justify-between gap-2">
                      <span>UID Kartu NFC:</span>
                      <span className="font-mono font-medium text-[#171717]">
                        {scannedData.nfcTagUid}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span>Waktu pembacaan:</span>
                    <span className="text-[#171717]">
                      {scannedData.signedAt
                        ? `${new Date(scannedData.signedAt).toLocaleTimeString("id-ID")} WIB`
                        : "-"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleReset}
                  className="w-full text-center text-xs font-semibold text-[#D94520] hover:underline py-1 cursor-pointer"
                >
                  Pindai / tap tiket berikutnya
                </button>
              </div>
            )}
          </div>

          {/* Right KTP NIK Input & Execution */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-black/[0.06] pb-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-[#D94520] text-white text-xs font-bold flex items-center justify-center">
                  2
                </span>
                <h2 className="text-sm font-bold text-[#171717]">
                  Verifikasi KTP Fisik (Wajib Dual-Scan)
                </h2>
              </div>
              {scannedData ? (
                scannedData.signature === "0xnfc" ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                    <Nfc className="w-3 h-3" />
                    Tag NFC Terbaca
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-bold bg-emerald-50 border-emerald-200 text-emerald-700">
                    <CheckCircle2 className="w-3 h-3" />
                    QR Terbaca
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold">
                  <AlertCircle className="w-3 h-3" />
                  {activeTab === "nfc" ? "Menunggu Tap NFC" : "Menunggu Scan QR"}
                </span>
              )}
            </div>

            {scannedData?.signature === "0xnfc" && scannedData.used ? (
              <div
                role="status"
                aria-live="polite"
                className="p-5 rounded-2xl border bg-emerald-50 border-emerald-300 text-emerald-950 text-xs space-y-3"
              >
                <div className="flex items-center gap-2 font-black text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>GELANG VALID — SUDAH CHECK-IN (BOLEH KELUAR/MASUK VENUE)</span>
                </div>
                <p className="font-semibold text-xs leading-relaxed">
                  Gelang NFC terverifikasi sah milik pemegang tiket dan sudah melewati pemeriksaan KTP awal. Pengunjung dapat keluar-masuk venue tanpa scan QR ulang.
                </p>
                <div className="bg-white/80 border border-emerald-200/80 rounded-xl p-3 space-y-1.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-emerald-800 font-medium">Pemilik Tiket</span>
                    <span className="font-bold text-emerald-950">{scannedData.ownerName || "-"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-emerald-800 font-medium">Acara &amp; Kategori</span>
                    <span className="font-bold text-emerald-950">
                      {[scannedData.eventName, scannedData.categoryName].filter(Boolean).join(" • ") || `#${scannedData.tokenId}`}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-emerald-800 font-medium">UID Gelang NFC</span>
                    <span className="font-mono font-bold text-emerald-950">{scannedData.nfcTagUid || "-"}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="w-full py-2.5 bg-white border border-black/[0.08] rounded-xl text-[#171717] font-bold text-xs text-center hover:bg-stone-50 transition cursor-pointer"
                >
                  Tap gelang berikutnya
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={handleProcessDualScanCamera} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="nik"
                      className="text-xs font-semibold text-[#171717] flex items-center justify-between"
                    >
                      <div className="flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-[#D94520]" />
                        <span>NIK KTP Fisik Pengunjung (16 Digit)</span>
                      </div>
                      <span className="text-[10px] font-bold text-[#D94520]">
                        Wajib
                      </span>
                    </label>
                    <KtpOcrScanner
                      onNikDetected={handleCameraOcrDetected}
                      onCameraOpen={stopQrCameraForOcr}
                      disabled={isVerifying}
                    />
                    {cameraOcrBadge && (
                      <p className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{cameraOcrBadge}</span>
                      </p>
                    )}
                    <input
                      ref={nikInputElemRef}
                      id="nik"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={16}
                      value={nikInput}
                      onChange={(e) => {
                        setNikInput(e.target.value.replace(/\D/g, ""));
                        setCameraOcrBadge(null);
                      }}
                      placeholder="Ketik 16 digit NIK dari KTP fisik (contoh: 3578012345670001)"
                      className="w-full bg-[#F0EDE4] border border-black/[0.08] rounded-xl px-4 py-3 text-xs font-mono font-medium text-[#171717] placeholder:text-[#736E65]/60 outline-none focus:border-[#D94520] transition"
                      disabled={isVerifying}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      !scannedData ||
                      nikInput.length !== 16 ||
                      isVerifying
                    }
                    className="w-full py-3 px-4 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs font-bold transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isVerifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Memverifikasi tiket & identitas masuk...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Verifikasi masuk venue</span>
                      </>
                    )}
                  </button>
                </form>

                {scanError && (
                  <p role="alert" className="text-xs font-semibold text-rose-700">
                    {scanError}
                  </p>
                )}

                {/* High-contrast feedback card */}
                {verifyResult && (
                  <VerificationResultCard
                    result={verifyResult}
                    onReset={handleReset}
                    resetLabel="Pindai penonton berikutnya"
                    nfcAvailable={nfcStatus.available}
                    isWritingNfc={isWritingPostVerifyNfc}
                    nfcFeedback={postVerifyNfcFeedback}
                    onWriteNfc={handleWritePostVerifyNfc}
                  />
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        /* Manual Mode */
        <div className="max-w-xl mx-auto bg-white rounded-2xl border border-black/[0.08] p-6 sm:p-8 shadow-xs space-y-6">
          <div className="space-y-1 border-b border-black/[0.06] pb-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#F0EDE4] text-[#171717] text-xs font-semibold">
              <Keyboard className="w-3.5 h-3.5 text-[#D94520]" />
              <span>Pengecekan gerbang manual</span>
            </div>
            <h2 className="text-lg font-bold text-[#171717]">
              Cari tiket dengan ID tiket dan NIK
            </h2>
            <p className="text-xs text-[#736E65]">
              Use this fallback if an attendee&apos;s device battery is depleted
              or the screen is unreadable.
            </p>
          </div>

          <form onSubmit={handleProcessDualScanManual} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="manual-token"
                className="text-xs font-semibold text-[#171717] flex items-center gap-1.5"
              >
                <Ticket className="w-3.5 h-3.5 text-[#D94520]" />
                <span>ID tiket</span>
              </label>
              <input
                id="manual-token"
                type="text"
                inputMode="numeric"
                maxLength={11}
                value={manualTokenId}
                onChange={(e) => {
                  setManualTokenId(formatTicketId(e.target.value));
                  setManualNfcFeedback(null);
                }}
                placeholder="e.g. 123-456-789"
                className="w-full bg-[#F0EDE4] border border-black/[0.08] rounded-xl px-4 py-3 text-sm font-mono font-bold text-[#171717] placeholder:text-[#736E65]/60 outline-none focus:border-[#D94520] transition"
                disabled={isVerifying}
              />
              {nfcStatus.available &&
                manualTokenId.replace(/\D/g, "").length === 9 && (
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      onClick={handleWriteManualNfc}
                      disabled={isWritingManualNfc}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-black/[0.08] hover:bg-stone-50 text-xs font-semibold text-[#171717] transition cursor-pointer disabled:opacity-50"
                    >
                      {isWritingManualNfc ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D94520]" />
                          <span>Menulis ke Tag NFC...</span>
                        </>
                      ) : (
                        <>
                          <Nfc className="w-3.5 h-3.5 text-[#D94520]" />
                          <span>Tulis tiket ini ke Tag NFC</span>
                        </>
                      )}
                    </button>
                    {manualNfcFeedback && (
                      <div
                        className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                          manualNfcFeedback.success
                            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                            : "bg-rose-50 border-rose-200 text-rose-800"
                        }`}
                      >
                        {manualNfcFeedback.success ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <span>{manualNfcFeedback.message}</span>
                      </div>
                    )}
                  </div>
                )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="manual-nik"
                className="text-xs font-semibold text-[#171717] flex items-center justify-between"
              >
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#D94520]" />
                  <span>NIK KTP Fisik Pengunjung (16 Digit)</span>
                </div>
                <span className="text-[10px] font-bold text-[#D94520]">
                  Wajib
                </span>
              </label>
              <KtpOcrScanner
                onNikDetected={handleManualOcrDetected}
                disabled={isVerifying}
              />
              {manualOcrBadge && (
                <p className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{manualOcrBadge}</span>
                </p>
              )}
              <input
                id="manual-nik"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={16}
                value={manualNik}
                onChange={(e) => {
                  setManualNik(e.target.value.replace(/\D/g, ""));
                  setManualOcrBadge(null);
                }}
                placeholder="Ketik 16 digit NIK dari KTP fisik (contoh: 3578012345670001)"
                className="w-full bg-[#F0EDE4] border border-black/[0.08] rounded-xl px-4 py-3 text-xs font-mono font-medium text-[#171717] placeholder:text-[#736E65]/60 outline-none focus:border-[#D94520] transition"
                disabled={isVerifying}
              />
            </div>

            <button
              type="submit"
              disabled={
                !manualTokenId || manualNik.length !== 16 || isVerifying
              }
              className="w-full py-3.5 px-4 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs sm:text-sm font-bold transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi status tiket...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Verifikasi tiket dan izinkan masuk</span>
                </>
              )}
            </button>
          </form>

          {verifyResult && (
            <VerificationResultCard
              result={verifyResult}
              onReset={handleReset}
              resetLabel="Cari penonton berikutnya"
              nfcAvailable={nfcStatus.available}
              isWritingNfc={isWritingPostVerifyNfc}
              nfcFeedback={postVerifyNfcFeedback}
              onWriteNfc={handleWritePostVerifyNfc}
            />
          )}
        </div>
      )}
    </div>
  );
}
