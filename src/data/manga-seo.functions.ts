import { createServerFn } from "@tanstack/react-start";
import { getPublicMangaDetail } from "@/data/admin-manga-reader.server";

export type MangaSeoRecord = Awaited<ReturnType<typeof getPublicMangaDetail>>;

export const getMangaSeoData = createServerFn({ method: "GET" })
  .validator((data: { mangaId: string; includeRelated?: boolean }) => data)
  .handler(async ({ data }): Promise<MangaSeoRecord> => {
    const mangaId = typeof data.mangaId === "string" ? data.mangaId : "";
    if (!/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(mangaId)) return null;
    return getPublicMangaDetail(mangaId, data.includeRelated !== false);
  });
