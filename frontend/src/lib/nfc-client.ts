import { getNfcStatusAction } from "@/app/dashboard/tickets/actions";
import {
  checkLocalNfcBridgeStatus,
  NfcMode,
  NfcStatus,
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
