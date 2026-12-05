import { createServerFn } from "@tanstack/react-start";
import { readMangaCatalogState } from "@/data/manga-catalog.server";
import { applyMangaManualMetadata } from "@/data/manga-catalog.shared";

export type MangaSeoRecord = {
  id: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
};

export const getMangaSeoData = createServerFn({ method: "GET" })
  .validator((data: { mangaId: string }) => data)
  .handler(async ({ data }): Promise<MangaSeoRecord | null> => {
    const mangaId = typeof data.mangaId === "string" ? data.mangaId : "";
    if (!/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(mangaId)) return null;
    const state = await readMangaCatalogState();
    const item = state.items.find((candidate) => candidate.id === mangaId);
    if (!item) return null;
    const manga = applyMangaManualMetadata(item);
    return {
      id: manga.id,
      title: manga.title,
      description: manga.description ?? null,
      coverUrl: manga.coverUrl ?? null,
    };
  });
