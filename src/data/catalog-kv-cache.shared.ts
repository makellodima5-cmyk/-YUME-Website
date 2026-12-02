import type { CatalogState } from "@/data/catalog-r2.shared";

const PREFIX = "yume:catalog:v1";
const CHUNK_BYTES = 512 * 1024;
const MAX_SINGLE_VALUE_BYTES = 24 * 1024 * 1024;
const encoder = new TextEncoder();

type CacheManifest = {
  schemaVersion: 1;
  revision: number;
  chunks: number;
  byteLength: number;
  checksum: string;
};

export type CatalogCachePointer = {
  schemaVersion: 1;
  revision: number;
  updatedAt: string;
};

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const stride = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += stride) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + stride, bytes.length)));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function writeCatalogSnapshotCache(kv: KVNamespace, state: CatalogState, publishPointer = true): Promise<void> {
  const body = JSON.stringify(state);
  const bytes = encoder.encode(body);
  const chunks: Uint8Array[] = [];
  if (bytes.byteLength > MAX_SINGLE_VALUE_BYTES) {
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      chunks.push(bytes.slice(offset, Math.min(offset + CHUNK_BYTES, bytes.length)));
    }
  }
  const base = `${PREFIX}:revision:${state.revision}`;
  const manifest: CacheManifest = {
    schemaVersion: 1,
    revision: state.revision,
    chunks: chunks.length,
    byteLength: bytes.length,
    checksum: await digest(bytes),
  };

  if (chunks.length === 0) {
    await kv.put(`${base}:body`, body);
  } else {
    await kv.delete(`${base}:body`);
    await Promise.all(chunks.map((chunk, index) => kv.put(`${base}:chunk:${index}`, toBase64(chunk))));
  }
  await kv.put(`${base}:manifest`, JSON.stringify(manifest));
  if (publishPointer) await publishCatalogSnapshotCachePointer(kv, state);
}

export async function publishCatalogSnapshotCachePointer(kv: KVNamespace, state: Pick<CatalogState, "revision" | "updatedAt">): Promise<void> {
  await kv.put(`${PREFIX}:current`, JSON.stringify({
    schemaVersion: 1,
    revision: state.revision,
    updatedAt: state.updatedAt,
  } satisfies CatalogCachePointer));
}

const ADMIN_CURRENT_KEY = `${PREFIX}:admin-current`;

const ADMIN_STATUS_METADATA_KEYS = [
  "admin_import_target",
  "admin_import_cursor",
  "admin_import_added",
  "admin_import_skipped",
  "admin_import_incomplete",
  "admin_import_errors",
  "admin_import_state",
  "admin_import_run_id",
  "admin_import_block_18_plus",
  "admin_import_status_filter",
  "metadata_refresh_cursor",
  "metadata_refresh_state",
  "admin_poster_refresh_run_id",
  "admin_poster_refresh_source",
  "admin_poster_refresh_cursor",
  "admin_poster_refresh_total",
  "admin_poster_refresh_processed",
  "admin_poster_refresh_refreshed",
  "admin_poster_refresh_unchanged",
  "admin_poster_refresh_not_found",
  "admin_poster_refresh_not_refreshable",
  "admin_poster_refresh_state",
  "admin_poster_refresh_last_error",
  "admin_poster_refresh_last_updated_titles",
] as const;

export type CatalogAdminStatus = {
  schemaVersion: 1;
  revision: number;
  updatedAt: string;
  itemCount: number;
  metadata: Record<string, string>;
  screenshotFailures: number;
  screenshotRetries: number;
};

export async function readCatalogAdminCachePointer(kv: KVNamespace): Promise<CatalogCachePointer | null> {
  const raw = await kv.get(ADMIN_CURRENT_KEY);
  if (!raw) return null;
  try {
    const pointer = JSON.parse(raw) as CatalogCachePointer;
    return pointer.schemaVersion === 1 && Number.isSafeInteger(pointer.revision) && pointer.revision >= 0
      ? pointer
      : null;
  } catch {
    return null;
  }
}

/**
 * The private admin checkpoint follows every committed import page while the
 * public pointer remains pinned to the last fully published catalogue.
 */
export async function readCatalogAdminStatusCache(kv: KVNamespace): Promise<CatalogAdminStatus | null> {
  const raw = await kv.get(ADMIN_CURRENT_KEY);
  if (!raw) return null;
  try {
    const status = JSON.parse(raw) as CatalogAdminStatus;
    return status.schemaVersion === 1 &&
      Number.isSafeInteger(status.revision) && status.revision >= 0 &&
      Number.isSafeInteger(status.itemCount) && status.itemCount >= 0 &&
      status.metadata !== null && typeof status.metadata === "object" &&
      Number.isSafeInteger(status.screenshotFailures) && status.screenshotFailures >= 0 &&
      Number.isSafeInteger(status.screenshotRetries) && status.screenshotRetries >= 0
      ? status
      : null;
  } catch {
    return null;
  }
}

export async function writeCatalogAdminSnapshotCache(kv: KVNamespace, state: CatalogState): Promise<void> {
  const previous = await readCatalogAdminCachePointer(kv);
  await writeCatalogSnapshotCache(kv, state, false);
  const metadata = Object.fromEntries(
    ADMIN_STATUS_METADATA_KEYS.flatMap((key) => typeof state.metadata[key] === "string" ? [[key, state.metadata[key]!]] : []),
  );
  const status: CatalogAdminStatus = {
    schemaVersion: 1,
    revision: state.revision,
    updatedAt: state.updatedAt,
    itemCount: state.items.length,
    metadata,
    screenshotFailures: Object.keys(state.metadata).filter((key) => key.startsWith("screenshot_last_error:") && Boolean(state.metadata[key])).length,
    screenshotRetries: Object.keys(state.metadata).filter((key) => key.startsWith("screenshot_attempts:") && Number(state.metadata[key]) > 0 && Number(state.metadata[key]) < 3).length,
  };
  await kv.put(ADMIN_CURRENT_KEY, JSON.stringify(status));

  // Retain the public snapshot and the new admin checkpoint, but do not let
  // every import page leave another full catalogue snapshot behind in KV.
  const published = await readCatalogCachePointer(kv);
  if (previous && previous.revision !== state.revision && previous.revision !== published?.revision) {
    await deleteCatalogSnapshotCacheRevision(kv, previous.revision);
  }
}

export async function readCatalogAdminSnapshotCache(kv: KVNamespace): Promise<CatalogState | null> {
  const pointer = await readCatalogAdminCachePointer(kv);
  return pointer ? readCatalogSnapshotCache(kv, pointer.revision) : null;
}

export async function deleteCatalogSnapshotCacheRevision(kv: KVNamespace, revision: number): Promise<void> {
  const base = `${PREFIX}:revision:${revision}`;
  const manifestRaw = await kv.get(`${base}:manifest`);
  if (!manifestRaw) return;
  try {
    const manifest = JSON.parse(manifestRaw) as CacheManifest;
    if (!Number.isSafeInteger(manifest.chunks) || manifest.chunks < 0 || manifest.chunks > 10000) return;
    await Promise.all([
      ...Array.from({ length: manifest.chunks }, (_, index) => kv.delete(`${base}:chunk:${index}`)),
      kv.delete(`${base}:body`),
      kv.delete(`${base}:manifest`),
    ]);
  } catch {
    await kv.delete(`${base}:manifest`);
  }
}

export async function readCatalogSnapshotCacheText(kv: KVNamespace, revision: number): Promise<string | null> {
  const base = `${PREFIX}:revision:${revision}`;
  const manifestRaw = await kv.get(`${base}:manifest`);
  if (!manifestRaw) return null;
  let manifest: CacheManifest;
  try {
    manifest = JSON.parse(manifestRaw) as CacheManifest;
  } catch {
    return null;
  }
  if (manifest.schemaVersion !== 1 || manifest.revision !== revision ||
      !Number.isSafeInteger(manifest.chunks) || manifest.chunks < 0 || manifest.chunks > 10000 ||
      !Number.isSafeInteger(manifest.byteLength) || manifest.byteLength < 1) return null;
  if (manifest.chunks === 0) return kv.get(`${base}:body`);

  const encoded = await Promise.all(
    Array.from({ length: manifest.chunks }, (_, index) => kv.get(`${base}:chunk:${index}`)),
  );
  if (encoded.some((chunk) => chunk === null)) return null;
  let chunks: Uint8Array[];
  try {
    chunks = encoded.map((chunk) => fromBase64(chunk!));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (bytes.byteLength !== manifest.byteLength || await digest(bytes) !== manifest.checksum) return null;
  return new TextDecoder().decode(bytes);
}

export async function readCatalogSnapshotCacheDirectText(kv: KVNamespace, revision: number): Promise<string | null> {
  const base = `${PREFIX}:revision:${revision}`;
  const manifestRaw = await kv.get(`${base}:manifest`);
  if (!manifestRaw) return null;
  try {
    const manifest = JSON.parse(manifestRaw) as CacheManifest;
    if (manifest.schemaVersion !== 1 || manifest.revision !== revision || manifest.chunks !== 0) return null;
    return await kv.get(`${base}:body`);
  } catch {
    return null;
  }
}

export async function writeCatalogSnapshotCacheText(
  kv: KVNamespace,
  revision: number,
  body: string,
  checksum: string,
): Promise<void> {
  const byteLength = encoder.encode(body).byteLength;
  if (!/^[a-f0-9]{64}$/i.test(checksum) || byteLength > MAX_SINGLE_VALUE_BYTES) return;
  const base = `${PREFIX}:revision:${revision}`;
  await kv.put(`${base}:body`, body);
  await kv.put(`${base}:manifest`, JSON.stringify({
    schemaVersion: 1,
    revision,
    chunks: 0,
    byteLength,
    checksum,
  } satisfies CacheManifest));
}

export async function readCatalogSnapshotCache(kv: KVNamespace, revision: number): Promise<CatalogState | null> {
  const body = await readCatalogSnapshotCacheText(kv, revision);
  if (body === null) return null;
  try {
    const state = JSON.parse(body) as CatalogState;
    if (!state || state.schemaVersion !== 1 || state.revision !== revision || !Array.isArray(state.items)) return null;
    return state;
  } catch {
    return null;
  }
}

export async function readCatalogCachePointer(kv: KVNamespace): Promise<CatalogCachePointer | null> {
  const raw = await kv.get(`${PREFIX}:current`);
  if (!raw) return null;
  try {
    const pointer = JSON.parse(raw) as CatalogCachePointer;
    return pointer.schemaVersion === 1 && Number.isSafeInteger(pointer.revision) && pointer.revision >= 0
      ? pointer
      : null;
  } catch {
    return null;
  }
}

export async function pruneCatalogSnapshotCache(kv: KVNamespace, currentRevision: number): Promise<void> {
  const obsoleteRevision = currentRevision - 10;
  if (obsoleteRevision < 1) return;
  const base = `${PREFIX}:revision:${obsoleteRevision}`;
  const manifestRaw = await kv.get(`${base}:manifest`);
  if (!manifestRaw) return;
  let manifest: CacheManifest;
  try {
    manifest = JSON.parse(manifestRaw) as CacheManifest;
  } catch {
    await kv.delete(`${base}:manifest`);
    return;
  }
  if (!Number.isSafeInteger(manifest.chunks) || manifest.chunks < 0 || manifest.chunks > 10000) return;
  await Promise.all([
    ...Array.from({ length: manifest.chunks }, (_, index) => kv.delete(`${base}:chunk:${index}`)),
    kv.delete(`${base}:body`),
    kv.delete(`${base}:manifest`),
  ]);
}
