import {
  confirmTicketNfcWriteAction,
  getNfcStatusAction,
  prepareTicketNfcWriteAction,
  writeTicketNfcAction,
} from "@/app/dashboard/tickets/actions";
import {
  checkLocalNfcBridgeStatus,
  NfcMode,
  NfcStatus,
  tapLocalNfcBridge,
  writeLocalNfcBridge,
} from "./nfc-bridge";

const EMPTY_STATUS: NfcStatus = {
  available: false,
  readers: [],
  activeCardUid: null,
};

export async function detectNfcMode(): Promise<{
  mode: NfcMode;
  status: NfcStatus;
}> {
  const bridgeStatus = await checkLocalNfcBridgeStatus();
  if (bridgeStatus?.available) {
    return { mode: "bridge", status: bridgeStatus };
  }

  try {
    const serverStatus = await getNfcStatusAction();
    if (serverStatus.available) {
      return { mode: "server", status: serverStatus };
    }
    return { mode: "none", status: bridgeStatus ?? serverStatus };
  } catch {
    return { mode: "none", status: bridgeStatus ?? EMPTY_STATUS };
  }
}

export async function writeTicketWithNfcFallback(params: {
  tokenId: number;
  walletAddress?: string;
  mode: NfcMode;
}): Promise<{
  success: boolean;
  message: string;
  tagUid?: string;
  readerName?: string;
}> {
  if (params.mode === "bridge") {
    const tap = await tapLocalNfcBridge();
    const prepared = await prepareTicketNfcWriteAction({
      tokenId: params.tokenId,
      tagUid: tap.tagUid,
      walletAddress: params.walletAddress,
    });
    if (!prepared.success || !prepared.rawText) {
      return {
        success: false,
        message: prepared.message || "Gagal menyiapkan payload NFC.",
      };
    }

    const written = await writeLocalNfcBridge(prepared.rawText);
    const confirmed = await confirmTicketNfcWriteAction({
      tokenId: params.tokenId,
      tagUid: written.tagUid,
      walletAddress: params.walletAddress,
    });
    if (!confirmed.success) {
      return {
        success: false,
        message: confirmed.message || "Gagal mengonfirmasi penulisan tag NFC.",
      };
    }

    return {
      success: true,
      message: confirmed.message,
      tagUid: written.tagUid,
      readerName: written.readerName,
    };
  }

  return writeTicketNfcAction({
    tokenId: params.tokenId,
    walletAddress: params.walletAddress,
  });
}
