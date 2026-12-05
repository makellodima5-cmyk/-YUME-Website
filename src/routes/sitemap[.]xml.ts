import { createFileRoute } from "@tanstack/react-router";
import { getShikimoriCatalog } from "@/data/shikimori";
import { buildSitemapXml } from "@/data/sitemap";
import { readMangaCatalogState } from "@/data/manga-catalog.server";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const [animeResult, mangaResult] = await Promise.allSettled([
          getShikimoriCatalog({ data: {} }),
          readMangaCatalogState(),
        ]);
        const animeIds = animeResult.status === "fulfilled"
          ? animeResult.value.items.map((anime) => anime.id)
          : [];
        const mangaIds = mangaResult.status === "fulfilled"
          ? mangaResult.value.items.map((manga) => manga.id)
          : [];

        return new Response(buildSitemapXml(animeIds, mangaIds), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
          },
        });
      },
    },
  },
});
