"use server";

import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";

export interface DualScanState {
  success: boolean;
  message: string;
  tokenId?: number;
  walletAddress?: string;
  txHash?: string;
  blockNumber?: number;
  ownerName?: string;
  purchasedAt?: string | null;
  kycVerifiedAt?: string | null;
  verificationMethod?: string;
  eventName?: string | null;
  categoryName?: string | null;
}

export async function verifyDualScanAction(payload: {
  tokenId: number;
  walletAddress?: string;
  signedAt?: string;
  signature?: string;
  authenticatorData?: string;
  clientDataJSON?: string;
  credentialId?: string;
  nonce?: number;
  nik?: string;
  nfcTagUid?: string;
  nfcProof?: string;
}): Promise<DualScanState> {
  try {
    const session = await getSession();

    if(!session?.userId || session.role !== "ORGANIZER"){
      return {
        success: false,
        message: "Akses ditolak: hanya organizer yang boleh verifikasi tiket."
      };
    }


    const response = await backendFetch("/api/tickets/verify-dual-scan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...payload,
        organizerUserId: Number(session.userId),
      }),
      cache: "no-store",
    });

    const data = await response.json();

    if (!response.ok) {
      return {
        success: false,
        message: data.message || "Verifikasi Dual-Scan di gerbang gagal.",
      };
    }

    return {
      success: true,
      message: data.message || "Tiket valid & verifikasi KTP berhasil! Pengunjung dipersilakan masuk.",
      tokenId: data.tokenId,
      walletAddress: data.walletAddress,
      txHash: data.txHash,
      blockNumber: data.blockNumber,
      ownerName: data.ownerName,
      purchasedAt: data.purchasedAt ?? null,
      kycVerifiedAt: data.kycVerifiedAt ?? null,
      verificationMethod: data.verificationMethod,
      eventName: data.eventName ?? null,
      categoryName: data.categoryName ?? null,
    };
  } catch (error: unknown) {
    console.error("[VERIFY ACTION ERROR]:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Koneksi ke backend server gagal.",
    };
  }
}

export async function readTicketNfcAction(): Promise<{
  success: boolean;
  message?: string;
  tokenId?: number;
  walletAddress?: string;
  tagUid?: string;
  nfcProof?: string;
  eventName?: string;
  categoryName?: string;
  ownerName?: string | null;
  venueLocation?: string | null;
  startDate?: string | null;
  used?: boolean;
  readerName?: string;
}> {
  try {
    const session = await getSession();
    if (!session?.userId || session.role !== "ORGANIZER") {
      return {
        success: false,
        message:
          "Akses ditolak: hanya organizer yang boleh membaca tag NFC di gerbang.",
      };
    }

    const response = await backendFetch("/api/tickets/nfc/read", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        organizerUserId: Number(session.userId),
      }),
      cache: "no-store",
    });

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal membaca kartu/gelang NFC.",
      };
    }

    return {
      success: true,
      message: data.message,
      tokenId:
        data.tokenId !== undefined ? Number(data.tokenId) : undefined,
      walletAddress: data.walletAddress,
      tagUid: data.tagUid,
      nfcProof: data.nfcProof,
      eventName: data.eventName,
      categoryName: data.categoryName,
      ownerName: data.ownerName ?? null,
      venueLocation: data.venueLocation ?? null,
      startDate: data.startDate ?? null,
      used: typeof data.used === "boolean" ? data.used : undefined,
      readerName: data.readerName,
    };
  } catch (error: unknown) {
    console.error("[READ NFC ACTION ERROR]:", error);
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Koneksi ke reader NFC gagal.",
    };
  }
}

export async function verifyNfcTagPayloadAction(payload: {
  tagUid: string;
  rawText: string;
}): Promise<{
  success: boolean;
  message?: string;
  tokenId?: number;
  walletAddress?: string;
  tagUid?: string;
  nfcProof?: string;
  eventName?: string;
  categoryName?: string;
  ownerName?: string | null;
  venueLocation?: string | null;
  startDate?: string | null;
  used?: boolean;
}> {
  try {
    const session = await getSession();
    if (!session?.userId || session.role !== "ORGANIZER") {
      return {
        success: false,
        message:
          "Akses ditolak: hanya organizer yang boleh memverifikasi tag NFC di gerbang.",
      };
    }

    const response = await backendFetch("/api/tickets/nfc/verify-tag", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        tagUid: payload.tagUid,
        rawText: payload.rawText,
      }),
      cache: "no-store",
    });

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal memverifikasi payload tag NFC.",
      };
    }

    return {
      success: true,
      tokenId:
        data.tokenId !== undefined ? Number(data.tokenId) : undefined,
      walletAddress: data.walletAddress,
      tagUid: data.tagUid,
      nfcProof: data.nfcProof,
      eventName: data.eventName,
      categoryName: data.categoryName,
      ownerName: data.ownerName ?? null,
      venueLocation: data.venueLocation ?? null,
      startDate: data.startDate ?? null,
      used: typeof data.used === "boolean" ? data.used : undefined,
    };
  } catch (error: unknown) {
    console.error("[VERIFY NFC TAG PAYLOAD ERROR]:", error);
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Koneksi ke backend verifikasi NFC gagal.",
    };
  }
}

export async function lookupScannedTicketAction(tokenId: number): Promise<{
  success: boolean;
  eventName?: string | null;
  categoryName?: string | null;
  ownerName?: string | null;
  venueLocation?: string | null;
  startDate?: string | null;
  used?: boolean;
}> {
  try {
    const session = await getSession();
    if (!session?.userId || session.role !== "ORGANIZER") {
      return { success: false };
    }
    const res = await backendFetch(`/api/tickets/${Number(tokenId)}`, {
      cache: "no-store",
    });
    if (!res.ok) return { success: false };
    const data = await res.json();
    return {
      success: true,
      eventName: data.eventName ?? null,
      categoryName: data.categoryName ?? null,
      ownerName: data.ownerName ?? null,
      venueLocation: data.venueLocation ?? null,
      startDate: data.startDate ?? null,
      used: typeof data.used === "boolean" ? data.used : undefined,
    };
  } catch {
    return { success: false };
  }
}

export type PendingNfcWriteItem = {
  tokenId: number;
  eventName: string | null;
  categoryName: string | null;
  ownerName: string | null;
  queuedAt: string;
};

export async function getPendingNfcWritesAction(): Promise<{
  success: boolean;
  items: PendingNfcWriteItem[];
}> {
  try {
    const session = await getSession();
    if (!session?.userId || session.role !== "ORGANIZER") {
      return { success: false, items: [] };
    }
    const res = await backendFetch(
      `/api/tickets/nfc/pending-writes?organizerUserId=${encodeURIComponent(String(session.userId))}`,
      { cache: "no-store" },
    );
    if (!res.ok) return { success: false, items: [] };
    const data = await res.json().catch(() => []);
    return {
      success: true,
      items: Array.isArray(data) ? data : [],
    };
  } catch {
    return { success: false, items: [] };
  }
}

export async function dismissPendingNfcWriteAction(
  tokenId: number,
): Promise<{ success: boolean }> {
  try {
    const session = await getSession();
    if (!session?.userId || session.role !== "ORGANIZER") {
      return { success: false };
    }
    const res = await backendFetch(
      `/api/tickets/nfc/pending-writes/${Number(tokenId)}/dismiss`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizerUserId: Number(session.userId) }),
        cache: "no-store",
      },
    );
    return { success: res.ok };
  } catch {
    return { success: false };
  }
}
