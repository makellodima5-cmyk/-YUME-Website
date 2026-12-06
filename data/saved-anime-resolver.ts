import type { Anime } from "@/data/anime";
import { getShikimoriAnimes } from "@/data/shikimori";

const CATALOG_LOOKUP_BATCH_SIZE = 48;
const SHIKIMORI_LOOKUP_BATCH_SIZE = 35;

/** Resolve saved titles from the published catalogue first, then use Shikimori as a legacy fallback. */
export async function resolveSavedAnimeByIds(ids: string[]): Promise<{ items: Anime[]; error: boolean }> {
  const uniqueIds = Array.from(new Set(ids));
  const byId = new Map<string, Anime>();
  let error = false;

  for (let offset = 0; offset < uniqueIds.length; offset += CATALOG_LOOKUP_BATCH_SIZE) {
    const chunk = uniqueIds.slice(offset, offset + CATALOG_LOOKUP_BATCH_SIZE);
    const params = new URLSearchParams({ ids: chunk.join(","), pageSize: String(chunk.length) });
    try {
      const response = await fetch("/api/mobile/catalog?" + params.toString(), {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("saved_catalog_lookup_failed");
      const payload = await response.json() as { items?: unknown };
      if (!Array.isArray(payload.items)) throw new Error("saved_catalog_lookup_invalid");
      for (const item of payload.items) {
        if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") {
          byId.set((item as Anime).id, item as Anime);
        }
      }
    } catch {
      error = true;
    }
  }

  const legacyIds = uniqueIds.filter((id) => /^\d{1,12}$/.test(id) && !byId.has(id));
  for (let offset = 0; offset < legacyIds.length; offset += SHIKIMORI_LOOKUP_BATCH_SIZE) {
    const chunk = legacyIds.slice(offset, offset + SHIKIMORI_LOOKUP_BATCH_SIZE);
    try {
      const result = await getShikimoriAnimes({ data: { ids: chunk.join(","), limit: chunk.length, order: "ranked" } });
      if (result.error) error = true;
      for (const anime of result.items) byId.set(anime.id, anime);
    } catch {
      error = true;
    }
  }

  return { items: Array.from(byId.values()), error };
}
