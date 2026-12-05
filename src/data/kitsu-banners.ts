export type KitsuMappingPayload = { data?: Array<{ attributes?: { externalSite?: string; externalId?: string }; relationships?: { item?: { data?: { type?: string; id?: string } | null } } }>; included?: Array<{ id?: string; type?: string; attributes?: { coverImage?: { original?: string | null; large?: string | null } | null } }>; };
export function buildKitsuMappingUrl(shikimoriId: string): string { const params = new URLSearchParams({ "filter[externalSite]": "myanimelist/anime", "filter[externalId]": shikimoriId, include: "item" }); return "https://kitsu.io/api/edge/mappings?" + params.toString(); }
export function isSafeKitsuBannerUrl(value: unknown): value is string { if (typeof value !== "string" || value.length > 2048) return false; try { const url = new URL(value); return url.protocol === "https:" && (url.hostname === "media.kitsu.io" || url.hostname === "static.hummingbird.me") && !url.username && !url.password; } catch { return false; } }
export function extractKitsuBanner(payload: KitsuMappingPayload, shikimoriId: string): { kitsuId: string; bannerUrl: string } | null { const mapping = (payload.data ?? []).find(entry => entry.attributes?.externalSite === "myanimelist/anime" && entry.attributes?.externalId === shikimoriId && entry.relationships?.item?.data?.type === "anime" && typeof entry.relationships.item.data.id === "string"); const kitsuId = mapping?.relationships?.item?.data?.id; if (!kitsuId) return null; const anime = (payload.included ?? []).find(entry => entry.type === "anime" && entry.id === kitsuId); const bannerUrl = anime?.attributes?.coverImage?.original ?? anime?.attributes?.coverImage?.large; return isSafeKitsuBannerUrl(bannerUrl) ? { kitsuId, bannerUrl } : null; }
export function getKitsuShikimoriId(item: { id: string; shikimoriId?: string; catalogSource?: string; worldArtId?: string }): string | null {
  // A numeric World Art animation ID can also be the catalogue ID. Do not
  // mistake it for a Shikimori ID unless a separate Shikimori ID is present.
  const candidate = item.shikimoriId || (item.worldArtId && item.id === item.worldArtId ? "" : item.id);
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
    // Only a validated Kitsu cover counts as the requested wide banner.
    missingBanner: requiresShikimoriArtwork && !isSafeKitsuBannerUrl(item.bannerUrl),
  };
}
export function normalizeKitsuBannerCatalogIds(value: unknown): string[] {
  return Array.from(new Set((Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string" && /^(?:\d{1,20}|wa-cinema-\d{1,12})$/.test(id)))).slice(0, 100);
}