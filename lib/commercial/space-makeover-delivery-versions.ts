import "server-only";

import { storage } from "@/lib/server-storage";
import { listSpaceMakeoverRecords } from "@/lib/commercial/space-makeover-store";

import {
  getSpaceMakeoverDelivery,
  type SpaceMakeoverDeliveryDocument,
} from "@/lib/commercial/space-makeover-delivery-store";

import {
  assertSpaceMakeoverDesignAllowed,
} from "@/lib/commercial/space-makeover-agent";

import {
  isTrustedObjectKey,
} from "@/lib/runtime/media/durable-storage";

const KEY_PREFIX =
  "aios:founder:space-makeover:delivery-versions:";

const ASSET_KEY_PREFIX = "aios:media:asset:";
const MAX_VERSIONS = 100;

interface ArchivedImage {
  id: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

interface ArchivedOrder {
  id: string;
  customerName: string;
  city: string;
  spaceType: string;
  dimensions: string;
  budget: string;
  style: string;
  goals: string;
  packageType: string;
  quotedAmountFen: number;
}

export interface SpaceMakeoverDeliveryVersion {
  id: string;
  orderId: string;
  versionNumber: number;
  sourceDocumentRevision: number;
  archiveRevision: number;
  createdAt: number;
  order: ArchivedOrder;
  document: SpaceMakeoverDeliveryDocument;
  images: ArchivedImage[];
}

interface VersionState {
  revision: number;
  versions: SpaceMakeoverDeliveryVersion[];
}

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function assertOrderId(orderId: string): void {
  if (!/^sm-[0-9a-f-]{36}$/i.test(orderId)) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_INVALID_ORDER_ID",
    );
  }
}

function storageKey(orderId: string): string {
  return `${KEY_PREFIX}${orderId}`;
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_REDIS_UNAVAILABLE",
    );
  }
}

function normalizeState(value: unknown): VersionState {
  if (!isObject(value)) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_STORAGE_CORRUPTED",
    );
  }

  if (
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    !Array.isArray(value.versions)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_STORAGE_CORRUPTED",
    );
  }

  const revision = Number(value.revision);

  const versions =
    value.versions as SpaceMakeoverDeliveryVersion[];

  if (
    versions.length > MAX_VERSIONS ||
    versions.length !== revision
  ) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_STORAGE_CORRUPTED",
    );
  }

  return {
    revision,
    versions,
  };
}

async function verifyImages(
  orderId: string,
  document: SpaceMakeoverDeliveryDocument,
): Promise<ArchivedImage[]> {
  const match = /^sm-([0-9a-f-]{36})$/i.exec(orderId);

  if (!match) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_INVALID_ORDER_ID",
    );
  }

  const uuid = match[1].toLowerCase();

  const ownerUserId = `space-makeover-${uuid}`;
  const projectId = `cfp_${uuid}`;

  const ids = [...new Set(document.imageReferences)];

  if (ids.length !== document.imageReferences.length) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_DUPLICATE_IMAGE",
    );
  }

  const images = await Promise.all(
    ids.map(async (id): Promise<ArchivedImage> => {
      if (!/^[a-f0-9]{32}$/.test(id)) {
        throw new Error(
          "SPACE_MAKEOVER_VERSION_INVALID_IMAGE",
        );
      }

      const record = await storage.get<{
        id: string;
        ownerUserId: string;
        projectId: string;
        objectKey: string;
        mimeType: string;
        sizeBytes: number;
        type: string;
        createdAt: number;
      }>(`${ASSET_KEY_PREFIX}${id}`);

      if (
        !record ||
        record.id !== id ||
        record.ownerUserId !== ownerUserId ||
        record.projectId !== projectId ||
        record.type !== "image" ||
        !isTrustedObjectKey(record.objectKey) ||
        !Number.isSafeInteger(record.sizeBytes) ||
        record.sizeBytes <= 0 ||
        typeof record.mimeType !== "string"
      ) {
        throw new Error(
          "SPACE_MAKEOVER_VERSION_IMAGE_NOT_OWNED",
        );
      }

      return {
        id: record.id,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
      };
    }),
  );

  return images;
}

export async function listSpaceMakeoverDeliveryVersions(
  orderId: string,
): Promise<VersionState> {
  assertOrderId(orderId);

  await assertReady();

  // Reading archived versions does not require payment.
  await getSpaceMakeoverDelivery(orderId);

  const stored = await storage.get<unknown>(
    storageKey(orderId),
  );

  if (stored === null) {
    return {
      revision: 0,
      versions: [],
    };
  }

  return normalizeState(stored);
}

export async function createSpaceMakeoverDeliveryVersion(
  orderId: string,
  expectedArchiveRevision: number,
  expectedDocumentRevision: number,
): Promise<SpaceMakeoverDeliveryVersion> {
  assertOrderId(orderId);

  await assertReady();

  // Archive creation is a design/delivery write.
  await assertSpaceMakeoverDesignAllowed(orderId);

  if (
    !Number.isSafeInteger(expectedArchiveRevision) ||
    expectedArchiveRevision < 0 ||
    !Number.isSafeInteger(expectedDocumentRevision) ||
    expectedDocumentRevision < 1
  ) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_INVALID_REVISION",
    );
  }

  const [document, records] = await Promise.all([
    getSpaceMakeoverDelivery(orderId),
    listSpaceMakeoverRecords(),
  ]);

  const order = records.find(
    (record) => record.id === orderId,
  );

  if (!order) {
    throw new Error(
      "SPACE_MAKEOVER_RECORD_NOT_FOUND",
    );
  }

  if (document.revision !== expectedDocumentRevision) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_DOCUMENT_CHANGED",
    );
  }

  if (
    !document.problemSummary &&
    !document.layoutPlan &&
    !document.designNotes &&
    !document.customerHandover &&
    document.imageReferences.length === 0 &&
    document.shoppingItems.length === 0
  ) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_EMPTY_DOCUMENT",
    );
  }

  const key = storageKey(orderId);

  const stored = await storage.get<unknown>(key);

  let current: VersionState = {
    revision: 0,
    versions: [],
  };

  if (stored !== null) {
    current = normalizeState(stored);
  }

  if (current.revision !== expectedArchiveRevision) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_REVISION_CONFLICT",
    );
  }

  if (current.versions.length >= MAX_VERSIONS) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_LIMIT",
    );
  }

  if (
    current.versions.some(
      (version) =>
        version.sourceDocumentRevision ===
        document.revision,
    )
  ) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_ALREADY_ARCHIVED",
    );
  }

  const images = await verifyImages(
    orderId,
    document,
  );

  const nextRevision = current.revision + 1;

  const archivedDocument: SpaceMakeoverDeliveryDocument = {
    ...document,
    imageReferences: [...document.imageReferences],
    shoppingItems: document.shoppingItems.map(
      (item) => ({ ...item }),
    ),
  };

  const version: SpaceMakeoverDeliveryVersion = {
    id: `${orderId}-v${nextRevision}`,
    orderId,
    versionNumber: nextRevision,
    sourceDocumentRevision: document.revision,
    archiveRevision: nextRevision,
    createdAt: Date.now(),
    order: {
      id: order.id,
      customerName: order.customerName,
      city: order.city,
      spaceType: order.spaceType,
      dimensions: order.dimensions,
      budget: order.budget,
      style: order.style,
      goals: order.goals,
      packageType: order.packageType,
      quotedAmountFen: order.quotedAmountFen,
    },
    document: archivedDocument,
    images,
  };

  const nextState: VersionState = {
    revision: nextRevision,
    versions: [
      ...current.versions,
      version,
    ],
  };

  const saved = await storage.compareAndSetRevision(
    key,
    current.revision,
    nextState,
  );

  if (!saved) {
    throw new Error(
      "SPACE_MAKEOVER_VERSION_REVISION_CONFLICT",
    );
  }

  return version;
}
