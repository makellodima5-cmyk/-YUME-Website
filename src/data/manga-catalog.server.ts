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

export async function readMangaCatalogState(): Promise<MangaCatalogState> {\n  if (cachedMangaState && cachedMangaState.expiresAt > Date.now()) return cachedMangaState.state;\n  const generation = mangaStateGeneration;\n  const env = environment();\n  let state: MangaCatalogState | null = null;\n  const reader = env.YUME_CATALOG_READER;\n  if (reader) {\n    try {\n      const response = await reader.fetch("https://catalog-reader.internal/v1/manga-state", {\n        method: "GET",\n        headers: { "X-Yume-Reader-Token": env.YUME_CATALOG_READER_TOKEN ?? "" },\n        signal: AbortSignal.timeout(10000),\n      });\n      if (response.ok) state = await response.json() as MangaCatalogState;\n    } catch {\n      // The coordinator remains the authoritative fallback when the private Reader is unavailable.\n    }\n  }\n  if (!state) {\n    const coordinator = env.YUME_CATALOG_COORDINATOR;\n    if (!coordinator) throw new Error("YUME_CATALOG_COORDINATOR binding is unavailable.");\n    const response = await coordinator.fetch("https://catalog-coordinator.internal/internal/v1/manga-state", {\n      method: "GET", signal: AbortSignal.timeout(10000),\n    });\n    if (!response.ok) throw new Error("Manga catalogue read failed (HTTP " + response.status + ").");\n    state = await response.json() as MangaCatalogState;\n  }\n  if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.items)) {\n    throw new Error("Manga catalogue has an unsupported schema.");\n  }\n  if (mangaStateGeneration === generation && (!cachedMangaState || state.revision >= cachedMangaState.state.revision)) {\n    cachedMangaState = { state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };\n  }\n  return state;\n}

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
  cachedMangaState = { state: result.state, expiresAt: Date.now() + MANGA_CATALOG_READ_TTL_MS };
  return result.state;
}

