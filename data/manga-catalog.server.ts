import { env as cloudflareEnv } from "cloudflare:workers";
import type { MangaCatalogState, MangaImportRecord } from "@/data/manga-catalog.shared";

type ServiceBinding = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
type RuntimeEnv = { YUME_CATALOG_COORDINATOR?: ServiceBinding; YUME_CATALOG_READER?: ServiceBinding; YUME_CATALOG_READER_TOKEN?: string };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const MANGA_CATALOG_READ_TTL_MS = 30_000;
let cachedMangaState: { state: MangaCatalogState; expiresAt: number } | null = null;
let mangaStateGeneration = 0;

function environment(): RuntimeEnv {
  try { return cloudflareEnv as unknown as RuntimeEnv; }
  catch { return ((globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__ ?? {}) as RuntimeEnv; }
}

export async function readMangaCatalogState(): Promise<MangaCatalogState> {
  if (cachedMangaState && cachedMangaState.expiresAt > Date.now()) return cachedMangaState.state;
  const generation = mangaStateGeneration;
  const env = environment();
  let state: MangaCatalogState | null = null;
  const reader = env.YUME_CATALOG_READER;
  if (reader) {
    try {
      const response = await reader.fetch("https://catalog-reader.internal/v1/manga-state", {
        method: "GET",
        headers: { "X-Yume-Reader-Token": env.YUME_CATALOG_READER_TOKEN ?? "" },
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) state = await response.json() as MangaCatalogState;
    } catch {
      // The coordinator remains the authoritative fallback when the private Reader is unavailable.
    }
  }
  if (!state) {
    const coordinator = env.YUME_CATALOG_COORDINATOR;
    if (!coordinator) throw new Error("YUME_CATALOG_COORDINATOR binding is unavailable.");
    const response = await coordinator.fetch("https://catalog-coordinator.internal/internal/v1/manga-state", {
      method: "GET", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Manga catalogue read failed (HTTP " + response.status + ").");
    state = await response.json() as MangaCatalogState;
  }
  if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.items)) {
    throw new Error("Manga catalogue has an unsupported schema.");
  }
  if (mangaStateGeneration === generation && (!cachedMangaState || state.revision >= cachedMangaState.state.revision)) {
    cachedMangaState = { state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
  }
  return state;
}

export async function saveMangaImport(item: MangaImportRecord): Promise<MangaCatalogState> {
  const coordinator = environment().YUME_CATALOG_COORDINATOR;
  if (!coordinator) throw new Error("YUME_CATALOG_COORDINATOR binding is unavailable.");
  const operationId = crypto.randomUUID().replace(/-/g, "");
  const response = await coordinator.fetch("https://catalog-coordinator.internal/internal/v1/manga-mutate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId, mutation: { type: "upsert", item } }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({})) as { error?: string; state?: MangaCatalogState };
  if (!response.ok || !result.state) throw new Error(result.error ?? "Manga import was not committed.");
  mangaStateGeneration += 1;
  cachedMangaState = { state: result.state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
  return result.state;
}

export async function deleteMangaImport(id: string): Promise<MangaCatalogState> {
  const coordinator = environment().YUME_CATALOG_COORDINATOR;
  if (!coordinator) throw new Error("YUME_CATALOG_COORDINATOR binding is unavailable.");
  const operationId = crypto.randomUUID().replace(/-/g, "");
  const response = await coordinator.fetch("https://catalog-coordinator.internal/internal/v1/manga-mutate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId, mutation: { type: "delete", id } }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({})) as { error?: string; state?: MangaCatalogState };
  if (!response.ok || !result.state) throw new Error(result.error ?? "Manga source deletion was not committed.");
  mangaStateGeneration += 1;
  cachedMangaState = { state: result.state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
  return result.state;
}

