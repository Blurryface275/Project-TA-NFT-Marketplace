export const PRE_MINT_BATCH_SIZE = 50;

export function normalizeOrganizerName(raw?: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return 'Organizer';
}

export function formatPinataGatewayUri(cid: string, gateway?: string): string {
  const cleanGateway = (gateway || 'gateway.pinata.cloud')
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  return `https://${cleanGateway}/ipfs/${cid}`;
}

export function buildEventMetadataPayload(params: {
  eventName: string;
  venueLocation: string;
  image: string;
  category: string;
  startDateIso: string;
  organizerName: string;
}) {
  return {
    name: params.eventName,
    description: `${params.eventName} - ${params.venueLocation}`,
    image: params.image,
    attributes: [
      { trait_type: 'Category', value: params.category },
      { trait_type: 'Venue', value: params.venueLocation },
      { trait_type: 'Date', value: params.startDateIso },
      { trait_type: 'Organizer', value: params.organizerName },
    ],
  };
}

export function buildCreateEventInput(params: {
  onChainEventId: bigint;
  organizerWallet: `0x${string}`;
  organizerId: number | bigint;
  organizerName: string;
  eventName: string;
  venueLocation: string;
  startDate: Date | string;
  maxPerWallet: number;
  eventURI: string;
}) {
  return {
    eventId: params.onChainEventId,
    organizer: params.organizerWallet,
    organizerId: BigInt(params.organizerId),
    organizerName: params.organizerName,
    eventName: params.eventName,
    venueLocation: params.venueLocation,
    eventTimestamp: BigInt(
      Math.floor(new Date(params.startDate).getTime() / 1000),
    ),
    maxPerWallet: params.maxPerWallet,
    eventURI: params.eventURI,
  };
}

export function planPreMintBatches(
  quota: number,
  alreadyPreMinted = 0,
  batchSize = PRE_MINT_BATCH_SIZE,
): number[] {
  const batches: number[] = [];
  let cursor = Math.max(0, Math.floor(alreadyPreMinted));
  const target = Math.max(0, Math.floor(quota));
  const step = Math.max(1, Math.floor(batchSize));

  while (cursor < target) {
    const count = Math.min(target - cursor, step);
    batches.push(count);
    cursor += count;
  }

  return batches;
}
