export type KitsuMappingPayload = {
  data?: Array<{
    attributes?: { externalSite?: string; externalId?: string };
    relationships?: { item?: { data?: { type?: string; id?: string } | null } };
  }>;
  included?: Array<{
    id?: string;
    type?: string;
    attributes?: { coverImage?: { original?: string | null; large?: string | null } | null };
  }>;
};
export type KitsuAnimePayload = {
  data?: {
    id?: string;
    type?: string;
    attributes?: { coverImage?: { original?: string | null; large?: string | null } | null };
  } | null;
};
export function normalizeKitsuMalId(value: unknown): string | null {
  const candidate = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  return /^[1-9]\d{0,11}$/.test(candidate) ? candidate : null;
}
export function buildKitsuMappingUrl(malId: string): string {
  const externalId = normalizeKitsuMalId(malId);
  if (!externalId) throw new Error("Invalid MyAnimeList anime ID.");
  const params = new URLSearchParams({
    "filter[externalSite]": "myanimelist/anime",
    "filter[externalId]": externalId,
    include: "item",
  });
  return "https://kitsu.io/api/edge/mappings?" + params.toString();
}
export function isSafeKitsuBannerUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "media.kitsu.app" || url.hostname === "media.kitsu.io" || url.hostname === "static.hummingbird.me") &&
      !url.username && !url.password &&
      /\/cover_images\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(url.pathname) &&
      !/%(?:2f|5c)/i.test(url.pathname) &&
      !url.pathname.split("/").some(segment => segment === "." || segment === "..");
  } catch {
    return false;
  }
}
/** Resolve only a unique exact MAL mapping; never guess between multiple Kitsu records. */
export function extractKitsuMappingId(payload: KitsuMappingPayload, shikimoriId: string): string | null {
  const matches = (payload.data ?? [])
    .filter(entry =>
      entry.attributes?.externalSite === "myanimelist/anime" &&
      entry.attributes?.externalId === shikimoriId &&
      entry.relationships?.item?.data?.type === "anime" &&
      typeof entry.relationships.item.data.id === "string",
    )
    .map(entry => entry.relationships!.item!.data!.id!);
  const uniqueIds = Array.from(new Set(matches));
  return uniqueIds.length === 1 ? uniqueIds[0]! : null;
}
export function extractKitsuBannerFromIncluded(payload: KitsuMappingPayload, kitsuId: string): { kitsuId: string; bannerUrl: string } | null {
  const anime = (payload.included ?? []).find(entry => entry.type === "anime" && entry.id === kitsuId);
  const bannerUrl = [anime?.attributes?.coverImage?.large, anime?.attributes?.coverImage?.original].find(isSafeKitsuBannerUrl);
  return bannerUrl ? { kitsuId, bannerUrl } : null;
}
export function extractKitsuBanner(payload: KitsuMappingPayload, shikimoriId: string): { kitsuId: string; bannerUrl: string } | null {
  const kitsuId = extractKitsuMappingId(payload, shikimoriId);
  return kitsuId ? extractKitsuBannerFromIncluded(payload, kitsuId) : null;
}
export function extractKitsuBannerFromAnime(payload: KitsuAnimePayload, expectedKitsuId: string): { kitsuId: string; bannerUrl: string } | null {
  if (payload.data?.type !== "anime" || payload.data.id !== expectedKitsuId) return null;
  const bannerUrl = [payload.data.attributes?.coverImage?.large, payload.data.attributes?.coverImage?.original].find(isSafeKitsuBannerUrl);
  return bannerUrl ? { kitsuId: expectedKitsuId, bannerUrl } : null;
}
export function getKitsuShikimoriId(item: { id: string; shikimoriId?: string; catalogSource?: string; worldArtId?: string }): string | null {
  // Kodik records must carry an explicit Shikimori ID. Their numeric catalogue
  // IDs may belong to World Art and must never be guessed as MAL/Shikimori IDs.
  const candidate = item.shikimoriId || (item.catalogSource === "kodik" || (item.worldArtId && item.id === item.worldArtId) ? "" : item.id);
  return typeof candidate === "string" && /^[1-9]\d{0,11}$/.test(candidate) ? candidate : null;
}
export function getKitsuBannerQuality(item: {
  id: string; shikimoriId?: string; catalogSource?: string; worldArtId?: string;
  posterUrl?: string | null; bannerUrl?: string | null;
}): { requiresShikimoriArtwork: boolean; missingPoster: boolean; missingBanner: boolean } {
  const requiresShikimoriArtwork = Boolean(getKitsuShikimoriId(item));
  return {
    requiresShikimoriArtwork,
    missingPoster: requiresShikimoriArtwork && !item.posterUrl?.trim(),
    missingBanner: requiresShikimoriArtwork && !isSafeKitsuBannerUrl(item.bannerUrl),
  };
}
export function normalizeKitsuBannerCatalogIds(value: unknown): string[] {
  return Array.from(new Set(
    (Array.isArray(value) ? value : []).filter(
      (id): id is string => typeof id === "string" && /^(?:\d{1,20}|wa-cinema-\d{1,12})$/.test(id),
    ),
  )).slice(0, 100);
}
