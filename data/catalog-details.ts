import type { Anime } from "@/data/anime";
import { isSafeKitsuBannerUrl } from "@/data/kitsu-banners";

/**
 * Keep catalogue identity fields stable while treating details as provider-owned
 * data. Anime.rating remains the Shikimori catalogue score used by existing
 * catalogue ranking/sorting and related-title selection; the detail-page user
 * rating is a separate D1-backed value and must never be merged into this field.
 */
export function mergeLiveAnimeDetails(stored: Anime, live: Anime): Anime {
  const storedHasKitsuBanner = isSafeKitsuBannerUrl(stored.bannerUrl);
  const liveHasKitsuBanner = isSafeKitsuBannerUrl(live.bannerUrl);
  const bannerUrl = storedHasKitsuBanner
    ? stored.bannerUrl
    : liveHasKitsuBanner
      ? live.bannerUrl
      : stored.bannerUrl && stored.bannerUrl !== stored.posterUrl
        ? stored.bannerUrl
        : live.bannerUrl || stored.bannerUrl;
  return {
    ...stored,
    ...live,
    id: stored.id,
    title: stored.title,
    englishTitle: stored.englishTitle ?? live.englishTitle,
    original: stored.original || live.original,
    posterUrl: stored.posterUrl || live.posterUrl,
    // A Kitsu wide banner always wins over a poster or generic provider image.
    bannerUrl,
    bannerSource: storedHasKitsuBanner || liveHasKitsuBanner ? "kitsu" : stored.bannerSource ?? live.bannerSource,
    rating: live.rating ?? stored.rating,
  };
}

/** A past episode timestamp is not a useful "next episode" announcement. */
export function isUpcomingEpisodeDate(value: string | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (dateOnly) return dateOnly[1]! >= new Date(now).toISOString().slice(0, 10);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp > now;
}

/**
 * Select the best related titles without sorting a copy of the entire catalogue.
 * The detail page only displays a handful of results, so retaining the top K
 * candidates keeps this O(catalogue size × K) rather than O(N log N).
 * Equal scores keep their original catalogue order, matching stable Array.sort.
 */
export function selectRelatedAnime(anime: Anime, candidates: readonly Anime[], limit = 6): Anime[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 6;
  if (safeLimit === 0 || candidates.length === 0) return [];

  const targetGenres = new Set(anime.genres);
  const best: Array<{ item: Anime; sharedGenres: number; rating: number }> = [];
  const compare = (
    left: { sharedGenres: number; rating: number },
    right: { sharedGenres: number; rating: number },
  ) => right.sharedGenres - left.sharedGenres || right.rating - left.rating;

  for (const candidate of candidates) {
    if (candidate.id === anime.id) continue;
    let sharedGenres = 0;
    for (const genre of candidate.genres) {
      if (targetGenres.has(genre)) sharedGenres += 1;
    }
    const ranked = { item: candidate, sharedGenres, rating: candidate.rating ?? -1 };
    const insertAt = best.findIndex((entry) => compare(ranked, entry) < 0);
    if (insertAt === -1) {
      if (best.length < safeLimit) best.push(ranked);
      continue;
    }
    best.splice(insertAt, 0, ranked);
    if (best.length > safeLimit) best.pop();
  }

  return best.map((entry) => entry.item);
}


export type RelatedAnimeEntry = { anime: Anime; relation: string; relationEnglish: string };
type ShikimoriRelatedPayloadEntry = { relation?: unknown; relation_russian?: unknown; anime?: { id?: unknown } | null; manga?: unknown; ranobe?: unknown };
export function matchShikimoriRelatedAnime(payload: unknown, catalog: readonly Anime[], currentShikimoriId: string): RelatedAnimeEntry[] {
  if (!Array.isArray(payload) || !/^\d+$/.test(currentShikimoriId)) return [];
  const byShikimoriId = new Map<string, Anime>();
  for (const item of catalog) { const id = item.shikimoriId ?? (item.catalogSource === "kodik" ? undefined : item.id); if (id && /^\d+$/.test(id)) byShikimoriId.set(id, item); }
  const seen = new Set<string>(); const result: RelatedAnimeEntry[] = [];
  for (const value of payload) { if (!value || typeof value !== "object") continue; const entry = value as ShikimoriRelatedPayloadEntry;
    const id = typeof entry.anime?.id === "number" || typeof entry.anime?.id === "string" ? String(entry.anime.id) : "";
    if (!/^\d+$/.test(id) || id === currentShikimoriId || seen.has(id)) continue;
    const anime = byShikimoriId.get(id); if (!anime) continue;
    const relation = typeof entry.relation_russian === "string" && entry.relation_russian.trim() ? entry.relation_russian.trim() : typeof entry.relation === "string" ? entry.relation.trim() : "";
    if (!relation) continue; seen.add(id); result.push({ anime, relation, relationEnglish: typeof entry.relation === "string" && entry.relation.trim() ? entry.relation.trim() : relation });
  }
  return result;
}
