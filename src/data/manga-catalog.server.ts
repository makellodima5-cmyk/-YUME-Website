import { env as cloudflareEnv } from "cloudflare:workers";
import type { MangaCatalogState, MangaImportRecord } from "@/data/manga-catalog.shared";

type CoordinatorBinding = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
type RuntimeEnv = { YUME_CATALOG_COORDINATOR?: CoordinatorBinding };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const MANGA_CATALOG_READ_TTL_MS = 30_000;
let cachedMangaState: { state: MangaCatalogState; expiresAt: number } | null = null;
let mangaStateRead: Promise<MangaCatalogState> | null = null;

function environment(): RuntimeEnv {
  try { return cloudflareEnv as unknown as RuntimeEnv; }
  catch { return ((globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__ ?? {}) as RuntimeEnv; }
}

export async function readMangaCatalogState(): Promise<MangaCatalogState> {
  if (cachedMangaState && cachedMangaState.expiresAt > Date.now()) return cachedMangaState.state;
  if (mangaStateRead) return mangaStateRead;
  const coordinator = environment().YUME_CATALOG_COORDINATOR;
  if (!coordinator) throw new Error("YUME_CATALOG_COORDINATOR binding is unavailable.");
  const pending = (async () => {
    const response = await coordinator.fetch("https://catalog-coordinator.internal/internal/v1/manga-state", {
      method: "GET", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Manga catalogue read failed (HTTP " + response.status + ").");
    const state = await response.json() as MangaCatalogState;
    if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || !Array.isArray(state.items)) {
      throw new Error("Manga catalogue has an unsupported schema.");
    }
    cachedMangaState = { state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
    return state;
  })();
  mangaStateRead = pending;
  try { return await pending; }
  finally { if (mangaStateRead === pending) mangaStateRead = null; }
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
  cachedMangaState = { state: result.state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
  return result.state;
}

