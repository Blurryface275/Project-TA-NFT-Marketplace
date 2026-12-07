const NFC_BRIDGE_URL = (
  process.env.NEXT_PUBLIC_NFC_BRIDGE_URL || "http://127.0.0.1:3939"
).replace(/\/+$/, "");

export interface NfcStatus {
  available: boolean;
  readers: string[];
  activeCardUid: string | null;
}

export type NfcMode = "bridge" | "server" | "none";

async function parseBridgeJson<T>(res: Response, fallbackError: string): Promise<T> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      data &&
      typeof data === "object" &&
      "message" in data &&
      typeof (data as { message: unknown }).message === "string"
        ? (data as { message: string }).message
        : fallbackError;
    throw new Error(message);
  }

  return data as T;
}

export async function checkLocalNfcBridgeStatus(): Promise<NfcStatus | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);

  try {
    const res = await fetch(`${NFC_BRIDGE_URL}/status`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as Partial<NfcStatus>;
    return {
      available: Boolean(data.available),
      readers: Array.isArray(data.readers) ? data.readers : [],
      activeCardUid: data.activeCardUid ?? null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function tapLocalNfcBridge(): Promise<{
  tagUid: string;
  readerName: string;
}> {
  const res = await fetch(`${NFC_BRIDGE_URL}/tap`, {
    method: "POST",
    cache: "no-store",
  });
  return parseBridgeJson<{ tagUid: string; readerName: string }>(
    res,
    "Gagal membaca UID kartu NFC dari bridge lokal.",
  );
}

export async function writeLocalNfcBridge(rawText: string): Promise<{
  tagUid: string;
  readerName: string;
}> {
  const res = await fetch(`${NFC_BRIDGE_URL}/write`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawText }),
    cache: "no-store",
  });
  return parseBridgeJson<{ tagUid: string; readerName: string }>(
    res,
    "Gagal menulis payload ke tag NFC melalui bridge lokal.",
  );
}

export async function readLocalNfcBridge(): Promise<{
  tagUid: string;
  rawText: string;
  readerName: string;
}> {
  const res = await fetch(`${NFC_BRIDGE_URL}/read`, {
    method: "POST",
    cache: "no-store",
  });
  return parseBridgeJson<{
    tagUid: string;
    rawText: string;
    readerName: string;
  }>(res, "Gagal membaca tag NFC melalui bridge lokal.");
}
