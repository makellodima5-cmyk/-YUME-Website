import { createFileRoute } from "@tanstack/react-router";
import { readCatalogState } from "@/data/catalog-r2.server";
import { applyPublicAnimeRatings } from "@/data/anime-ratings.server";
import {
  filterMobileCatalog,
  getMobileCatalogPageCount,
  paginateMobileCatalog,
  parseMobileCatalogQuery,
  attachMobileCatalogScreenshots,
} from "@/data/mobile-catalog.shared";

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=60, stale-while-revalidate=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function handleMobileCatalog(request: Request): Promise<Response> {
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { "Allow": "GET", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const query = parseMobileCatalogQuery(new URL(request.url).searchParams);
  let catalogState: Awaited<ReturnType<typeof readCatalogState>>;
  try {
    catalogState = await readCatalogState();
  } catch {
    return json({ error: "catalog_unavailable" }, 503);
  }

  // Screenshots belong to the same published R2 revision as the anime items.
  // Keep the map server-side and expose only URLs for items on the requested page.
  const itemsWithScreenshots = attachMobileCatalogScreenshots(catalogState.items, catalogState.screenshots);
  const ratedItems = await applyPublicAnimeRatings(itemsWithScreenshots);
  const filtered = filterMobileCatalog(ratedItems, query);
  const total = filtered.length;
  return json({
    schemaVersion: 1,
    revision: catalogState.revision,
    updatedAt: catalogState.updatedAt,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: getMobileCatalogPageCount(total, query.pageSize),
    items: paginateMobileCatalog(filtered, query.page, query.pageSize),
  });
}

export const Route = createFileRoute("/api/mobile/catalog")({
  server: {
    handlers: {
      GET: ({ request }) => handleMobileCatalog(request),
    },
  },
});
