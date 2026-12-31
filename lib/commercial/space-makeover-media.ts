import "server-only";

import { storage } from "@/lib/server-storage";

import {
  completePresignedMediaUpload,
  createPresignedMediaUpload,
  cancelPendingMediaUpload,
  isTrustedObjectKey,
  readDurableMediaObject,
  type DurableMediaAssetRecord,
} from "@/lib/runtime/media/durable-storage";

import {
  getSpaceMakeoverDelivery,
  saveSpaceMakeoverDelivery,
  type SpaceMakeoverDeliveryDocument,
} from "@/lib/commercial/space-makeover-delivery-store";

import {
  assertSpaceMakeoverDesignAllowed,
} from "@/lib/commercial/space-makeover-agent";

const ASSET_KEY_PREFIX = "aios:media:asset:";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export interface SpaceMakeoverImageAsset {
  id: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  url: string;
}

function getIdentity(
  orderId: string,
): {
  ownerUserId: string;
  projectId: string;
} {
  const match =
    /^sm-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
      orderId,
    );

  if (!match) {
    throw new Error(
      "SPACE_MAKEOVER_MEDIA_INVALID_ORDER_ID",
    );
  }

  const uuid = match[1].toLowerCase();

  return {
    ownerUserId: `space-makeover-${uuid}`,
    projectId: `cfp_${uuid}`,
  };
}

function isAssetId(value: string): boolean {
  return /^[a-f0-9]{32}$/.test(value);
}

async function getOwnedAsset(
  orderId: string,
  assetId: string,
): Promise<DurableMediaAssetRecord | null> {
  if (!isAssetId(assetId)) return null;

  const identity = getIdentity(orderId);

  const record =
    await storage.get<DurableMediaAssetRecord>(
      `${ASSET_KEY_PREFIX}${assetId}`,
    );

  if (
    !record ||
    record.id !== assetId ||
    record.ownerUserId !== identity.ownerUserId ||
    record.projectId !== identity.projectId ||
    record.type !== "image" ||
    !isTrustedObjectKey(record.objectKey)
  ) {
    return null;
  }

  return record;
}

export async function createSpaceMakeoverImageUpload(
  orderId: string,
  input: {
    mimeType: string;
    sizeBytes: number;
  },
) {
  const identity = getIdentity(orderId);

  await assertSpaceMakeoverDesignAllowed(orderId);

  if (
    !ALLOWED_IMAGE_TYPES.has(input.mimeType) ||
    !Number.isSafeInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_IMAGE_BYTES
  ) {
    throw new Error(
      "SPACE_MAKEOVER_MEDIA_INVALID_IMAGE",
    );
  }

  return createPresignedMediaUpload({
    ...identity,
    type: "image",
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
  });
}

export async function attachCompletedSpaceMakeoverImage(
  orderId: string,
  assetId: string,
): Promise<SpaceMakeoverDeliveryDocument> {
  const identity = getIdentity(orderId);

  await assertSpaceMakeoverDesignAllowed(orderId);

  const current = await getSpaceMakeoverDelivery(
    orderId,
  );

  if (!isAssetId(assetId)) {
    throw new Error(
      "SPACE_MAKEOVER_MEDIA_INVALID_ASSET_ID",
    );
  }

  if (current.imageReferences.includes(assetId)) {
    return current;
  }

  if (current.imageReferences.length >= 20) {
    throw new Error(
      "SPACE_MAKEOVER_MEDIA_IMAGE_LIMIT",
    );
  }

  await completePresignedMediaUpload({
    ...identity,
    assetId,
  });

  // Retry CAS conflicts without overwriting another editor's changes.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const latest = await getSpaceMakeoverDelivery(
      orderId,
    );

    if (latest.imageReferences.includes(assetId)) {
      return latest;
    }

    try {
      return await saveSpaceMakeoverDelivery(
        orderId,
        latest.revision,
        {
          ...latest,
          imageReferences: [
            ...latest.imageReferences,
            assetId,
          ],
        },
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !==
          "SPACE_MAKEOVER_DELIVERY_REVISION_CONFLICT" ||
        attempt === 3
      ) {
        throw error;
      }
    }
  }

  throw new Error(
    "SPACE_MAKEOVER_MEDIA_ATTACH_CONFLICT",
  );
}

export async function cancelSpaceMakeoverImageUpload(
  orderId: string,
  assetId: string,
): Promise<boolean> {
  return cancelPendingMediaUpload({
    ...getIdentity(orderId),
    assetId,
  });
}

export async function listSpaceMakeoverImageAssets(
  orderId: string,
): Promise<SpaceMakeoverImageAsset[]> {
  const identity = getIdentity(orderId);

  const document = await getSpaceMakeoverDelivery(
    orderId,
  );

  const ids = document.imageReferences.filter(
    isAssetId,
  );

  const assets = await Promise.all(
    ids.map(async (id) => {
      const record = await getOwnedAsset(
        orderId,
        id,
      );

      if (
        !record ||
        record.ownerUserId !== identity.ownerUserId
      ) {
        return null;
      }

      return {
        id: record.id,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
        url:
          `/api/founder/space-makeover/` +
          `${encodeURIComponent(orderId)}/assets/${record.id}`,
      };
    }),
  );

  return assets.filter(
    (asset): asset is SpaceMakeoverImageAsset =>
      asset !== null,
  );
}

export async function readSpaceMakeoverImageAsset(
  orderId: string,
  assetId: string,
) {
  const record = await getOwnedAsset(
    orderId,
    assetId,
  );

  if (!record) {
    throw new Error(
      "SPACE_MAKEOVER_MEDIA_ASSET_NOT_FOUND",
    );
  }

  const object = await readDurableMediaObject(
    record.objectKey,
  );

  return {
    body: object.body,
    contentType: record.mimeType,
    sizeBytes: record.sizeBytes,
  };
}
