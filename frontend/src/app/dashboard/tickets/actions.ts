"use server";

import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";

export type RedeemTicketState = {
  success?: boolean;
  message?: string;
  txHash?: string;
  blockNumber?: number;
};

// Server Action untuk mengeksekusi update markUsed on-chain di Speolia via Relayer
export async function redeemTicketAction(
  tokenId: number,
): Promise<RedeemTicketState> {
  // ambil data session pengguna yg lagi login skrg
  const session = await getSession();

  if (!session?.walletAddress) {
    return {
      success: false,
      message:
        "Alamat dompet tidak ditemukan. Silahkan login atau signup terlebih dulu",
    };
  }

  try {
    console.log(
      `[REDEEM ACTION] User ${session.userId} redeem untuk Token ID #${tokenId}`,
    );

    // Panggil API Backend Relayer
    const response = await backendFetch(
      "/api/tickets/redeem",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokenId: Number(tokenId),
          walletAddress: session.walletAddress, // kirim juga wallet address user
        }),
      },
    );

    // Parsing data JSON dari response backend
    const resData = await response.json();

    // jika backend mengembalikan pesan error (non-200), kembalikan ke frontend
    if (!response.ok) {
      return {
        success: false,
        message: resData.message || "Gagal redeem tiket on-chain",
      };
    }

    // jika sukses, kembalikan data hasil tx hash ke frontend
    return {
      success: true,
      message: resData.message,
      txHash: resData.txHash,
      blockNumber: resData.blockNumber,
    };
  } catch (error) {
    console.error(`[REDEEM ACTION] Error saat redeem tiket:`, error);
    const errorMessage =
      error instanceof Error ? error.message : "Error tidak diketahui";

    return {
      success: false,
      message: `Gagal redeem tiket: ${errorMessage}`,
    };
  }
}

export type ResaleActionState = {
  success: boolean;
  message: string;
  txHash?: string;
  lockedPrice?: number;
};

// Server Action untuk mengecek status tiket terkini secara real-time dari MySQL/Blockchain
export async function checkTicketStatusAction(
  tokenId: number,
): Promise<{ used: boolean }> {
  const session = await getSession();
  if (!session?.userId) return { used: false };
  try {
    const res = await backendFetch(`/api/tickets/status/${tokenId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      return { used: Boolean(data.used) };
    }
  } catch (error) {
    console.error("[CHECK TICKET STATUS ERROR]:", error);
  }
  return { used: false };
}

// Server Action untuk daftarin tiket ke Pasar Sekunder (harga dikunci = originalPrice nya)
export async function listTicketForResaleAction(
  tokenId: number,
): Promise<ResaleActionState>{
  // ambil session pengguna yg lagi login
  const session = await getSession();
  if(!session?.walletAddress){
    return{
      success: false,
      message: "Alamat dompet tidak ditemukan. Silahkan aktifkan dompet terlebih dahulu.",
    };
  }

  try{
    console.log(`[RESALE LIST ACTION] User ${session.userId} mendaftarkan jual Token ID #${tokenId}`,);

    const response = await backendFetch("/api/tickets/resale/list",
      {
        method: "POST",
        headers:{
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokenId: Number(tokenId),
          sellerWallet: session.walletAddress,
        }),
      },  
    );

    const resData = await response.json();
    if (!response.ok) {
      return {
        success: false,
        message: resData.message || "Gagal mendaftarkan tiket ke pasar sekunder",
      };
    }
    return {
      success: true,
      message: "Tiket berhasil terdaftar di Pasar Sekunder Resmi!",
      txHash: resData.txHash,
      lockedPrice: Number(resData.lockedPrice),
    };
  } catch (error) {
    console.error("[RESALE LIST ACTION] Error:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Error tidak diketahui";
    return {
      success: false,
      message: `Gagal mendaftarkan resale: ${errorMessage}`,
    };
  }
}
// Server Action untuk membatalkan penjualan tiket di Pasar Sekunder
export async function cancelResaleListingAction(
  tokenId: number,
): Promise<ResaleActionState> {
  const session = await getSession();
  if (!session?.walletAddress) {
    return {
      success: false,
      message: "Alamat dompet tidak ditemukan.",
    };
  }
  try {
    const response = await backendFetch(
      "/api/tickets/resale/cancel",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokenId: Number(tokenId),
          sellerWallet: session.walletAddress,
        }),
      },
    );
    const resData = await response.json();
    if (!response.ok) {
      return {
        success: false,
        message: resData.message || "Gagal membatalkan listing resale",
      };
    }
    return {
      success: true,
      message: "Penjualan tiket berhasil dibatalkan!",
      txHash: resData.txHash,
    };
  } catch (error) {
    console.error("[RESALE CANCEL ACTION] Error:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Error tidak diketahui";
    return {
      success: false,
      message: `Gagal membatalkan listing: ${errorMessage}`,
    };
  }
}

export type SoldListing = {
  id: string;
  ticketCacheTokenId: number;
  lockedPrice: string;
  sellerFee: string | null;
  sellerProceeds: string | null;
  ticketCache?: { event?: { eventName?: string } };
};

// Server Action menandai popup "tiket terjual" sudah dilihat (wallet diambil dari session)
export async function markSoldListingsSeenAction(
  listingIds: string[],
): Promise<void> {
  const session = await getSession();
  if (!session?.walletAddress) return;
  try {
    await backendFetch("/api/tickets/resale/sold-seen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sellerWallet: session.walletAddress,
        listingIds,
      }),
    });
  } catch (error) {
    console.error("[SOLD SEEN ACTION] Error:", error);
  }
}

export async function getNfcStatusAction(): Promise<{
  available: boolean;
  readers: string[];
  activeCardUid: string | null;
}> {
  try {
    const res = await backendFetch("/api/tickets/nfc/status", {
      cache: "no-store",
    });
    if (!res.ok) {
      return { available: false, readers: [], activeCardUid: null };
    }
    const data = await res.json();
    return {
      available: Boolean(data.available),
      readers: Array.isArray(data.readers) ? data.readers : [],
      activeCardUid: data.activeCardUid ?? null,
    };
  } catch {
    return { available: false, readers: [], activeCardUid: null };
  }
}

export async function writeTicketNfcAction(payload: {
  tokenId: number;
  walletAddress?: string;
}): Promise<{
  success: boolean;
  message: string;
  tagUid?: string;
  readerName?: string;
}> {
  const session = await getSession();
  if (!session?.userId) {
    return { success: false, message: "Sesi login berakhir." };
  }

  try {
    const response = await backendFetch(
      `/api/tickets/${payload.tokenId}/nfc-write`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          walletAddress: payload.walletAddress,
          organizerUserId:
            session.role === "ORGANIZER" ? Number(session.userId) : undefined,
        }),
        cache: "no-store",
      },
    );

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal menulis ke tag NFC.",
      };
    }

    return {
      success: true,
      message: "Tiket berhasil ditulis ke kartu/gelang NFC!",
      tagUid: data.tagUid,
      readerName: data.readerName,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Gagal menulis ke tag NFC.",
    };
  }
}

export async function prepareTicketNfcWriteAction(payload: {
  tokenId: number;
  tagUid: string;
  walletAddress?: string;
}): Promise<{
  success: boolean;
  message?: string;
  rawText?: string;
  tagUid?: string;
  ownerWallet?: string;
}> {
  const session = await getSession();
  if (!session?.userId) {
    return { success: false, message: "Sesi login berakhir." };
  }

  try {
    const response = await backendFetch(
      `/api/tickets/${payload.tokenId}/nfc-prepare-write`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tagUid: payload.tagUid,
          walletAddress: payload.walletAddress,
          organizerUserId:
            session.role === "ORGANIZER" ? Number(session.userId) : undefined,
        }),
        cache: "no-store",
      },
    );

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal menyiapkan payload NFC.",
      };
    }

    return {
      success: true,
      rawText: data.rawText,
      tagUid: data.tagUid,
      ownerWallet: data.ownerWallet,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "Gagal menyiapkan payload NFC.",
    };
  }
}

export async function confirmTicketNfcWriteAction(payload: {
  tokenId: number;
  tagUid: string;
  walletAddress?: string;
}): Promise<{
  success: boolean;
  message: string;
  tagUid?: string;
}> {
  const session = await getSession();
  if (!session?.userId) {
    return { success: false, message: "Sesi login berakhir." };
  }

  try {
    const response = await backendFetch(
      `/api/tickets/${payload.tokenId}/nfc-confirm-write`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tagUid: payload.tagUid,
          walletAddress: payload.walletAddress,
          organizerUserId:
            session.role === "ORGANIZER" ? Number(session.userId) : undefined,
        }),
        cache: "no-store",
      },
    );

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal mengonfirmasi penulisan tag NFC.",
      };
    }

    return {
      success: true,
      message: "Tiket berhasil ditulis ke kartu/gelang NFC!",
      tagUid: data.tagUid,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Gagal mengonfirmasi penulisan tag NFC.",
    };
  }
}

export async function provisionTicketNfcHceAction(tokenId: number): Promise<{
  success: boolean;
  message: string;
  hceTagId?: string;
  deepLinkUrl?: string;
}> {
  const session = await getSession();
  if (!session?.walletAddress) {
    return {
      success: false,
      message:
        "Alamat dompet tidak ditemukan. Silahkan login atau aktifkan dompet terlebih dahulu.",
    };
  }

  try {
    const response = await backendFetch(
      `/api/tickets/${Number(tokenId)}/nfc-hce-provision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          walletAddress: session.walletAddress,
        }),
        cache: "no-store",
      },
    );

    const data = await response.json();
    if (!response.ok || data?.success === false) {
      return {
        success: false,
        message: data?.message || "Gagal menyiapkan tiket untuk NFC HP.",
      };
    }

    return {
      success: true,
      message: data?.message || "Tiket siap disimpan ke NFC HP.",
      hceTagId: data.hceTagId,
      deepLinkUrl: data.deepLinkUrl,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Gagal menyiapkan tiket untuk NFC HP.",
    };
  }
}
