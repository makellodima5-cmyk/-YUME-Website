import { env as cloudflareEnv } from "cloudflare:workers";
import type { Anime } from "@/data/anime";
import { readAdminCatalogState, readAdminCatalogStatus, submitCatalogMutation } from "@/data/catalog-r2.server";
import { retryAfterMilliseconds } from "@/data/retry-after";
import { enforceRateLimit } from "@/lib/rate-limit";
import { hasAdminPasswordSession, isAdminPasswordConfigured } from "@/lib/admin-password.server";
import { isTelegramAdminIdAllowed } from "@/lib/admin-access";
import { buildKitsuMappingUrl, extractKitsuBanner, extractKitsuBannerFromAnime, extractKitsuMappingId, getKitsuBannerQuality, getKitsuShikimoriId, normalizeKitsuBannerCatalogIds, normalizeKitsuMalId, type KitsuAnimePayload, type KitsuMappingPayload } from "@/data/kitsu-banners";

type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
type Environment = Record<string, unknown> & { TELEGRAM_ADMIN_ID?: string; YUME_AUTH_SESSION_SECRET?: string; YUME_ADMIN_PASSWORD?: string; YUME_DB?: D1Database; KODIK_API_TOKEN?: string; KODIK_RATE_LIMITER?: unknown };
type ShikimoriAnime = {
  id: string; malId?: string | number | null; name?: string | null; russian?: string | null; english?: string | string[] | null;
  kind?: string | null; score?: string | number | null; status?: string | null;
  episodes?: number | null; episodesAired?: number | null;
  airedOn?: { date?: string | null; year?: number | null } | null;
  releasedOn?: { date?: string | null; year?: number | null } | null;
  description?: string | null; poster?: { main2xUrl?: string | null; mainAlt2xUrl?: string | null; mainUrl?: string | null; preview2xUrl?: string | null; previewUrl?: string | null; originalUrl?: string | null } | null;
  opengraphImageUrl?: string | null; genres?: { name?: string; russian?: string; kind?: string }[] | null;
  rating?: string | null; studios?: { name?: string }[] | null; nextEpisodeAt?: string | null;
  videos?: { url?: string | null; playerUrl?: string | null; name?: string | null; kind?: string | null }[] | null;
  screenshots?: { originalUrl?: string | null; x332Url?: string | null; x166Url?: string | null }[] | null;
};
type Payload = { data?: { animes?: ShikimoriAnime[] | null }; errors?: { message?: string }[] };
const API_URL = "https://shikimori.io/api/graphql";
const SESSION_COOKIE = "__Host-yume-session";
const PAGE_SIZE = 50;
const REQUEST_DELAY_MS = 1500;
const METADATA_LOOKUP_BATCH_SIZE = 40;
const POSTER_REFRESH_BATCH_SIZE = 50;
const FIELDS = "id malId name english russian kind score status episodes episodesAired airedOn { date year } releasedOn { date year } description poster { main2xUrl mainAlt2xUrl mainUrl preview2xUrl previewUrl originalUrl } opengraphImageUrl genres { id name russian kind } nextEpisodeAt rating studios { name } videos { url playerUrl name kind }";
const IMPORT_FIELDS = FIELDS + " screenshots { originalUrl x332Url x166Url }";
const POSTER_FIELDS = "id poster { main2xUrl mainAlt2xUrl mainUrl preview2xUrl previewUrl originalUrl }";

type KodikMaterialData = {
  year?: number | string | null;
  anime_title?: string | null;
  anime_title_en?: string | null;
  anime_title_jp?: string | null;
  other_titles?: string[] | null;
  other_titles_en?: string[] | null;
  other_titles_jp?: string[] | null;
  anime_description?: string | null;
  anime_poster_url?: string | null;
  poster_url?: string | null;
  description?: string | null;
  anime_genres?: string[] | null;
  anime_kind?: string | null;
  anime_status?: string | null;
  anime_studios?: string[] | null;
  title?: string | null;
  title_en?: string | null;
  title_orig?: string | null;
  genres?: string[] | null;
  kind?: string | null;
  status?: string | null;
  studios?: string[] | null;
  rating?: number | string | null;
  screenshots?: string[] | null;
  episodes_total?: number | string | null;
  episodes_aired?: number | string | null;
  shikimori_rating?: number | string | null;
  kinopoisk_rating?: number | string | null;
  rating_mpaa?: string | null;
  minimal_age?: number | string | null;
  mal_id?: number | string | null;
};
type KodikCatalogResult = {
  id?: string | number;
  title?: string | null;
  title_orig?: string | null;
  other_title?: string | null;
  year?: number | string | null;
  shikimori_id?: string | number | null;
  worldart_animation_id?: string | number | null;
  worldart_cinema_id?: string | number | null;
  worldart_link?: string | null;
  screenshots?: string[] | null;
  material_data?: KodikMaterialData | null;
};
type KodikCatalogPayload = { results?: KodikCatalogResult[]; error?: string };
export type KodikCatalogSearchItem = {
  id: string;
  kodikId: string;
  shikimoriId: string | null;
  malId: string | null;
  worldArtId: string | null;
  worldArtType: "animation" | "cinema" | null;
  title: string;
  englishTitle: string;
  originalTitle: string;
  year: number;
  kind: string | null;
  status: Anime["status"];
  posterUrl: string | null;
  description: string;
  genres: string[];
  ageRating: string | null;
  rating: number | null;
  episodes: number;
  episodesAired: number;
  studios: string[];
  alreadyInCatalog: boolean;
};
function normalizeKodikStatus(value: string | null | undefined): Anime["status"] {
  return value === "ongoing" ? "Онгоинг" : value === "released" ? "Вышел" : value === "anons" ? "Анонс" : "Неизвестно";
}
function normalizeKodikKind(value: string | null | undefined): string | null {
  if (!value) return null;
  return ({tv:"TV",movie:"Фильм",ova:"OVA",ona:"ONA",special:"Спешл",music:"Музыкальное",tv_13:"TV",tv_24:"TV",tv_48:"TV"} as Record<string,string>)[value] ?? value;
}
function normalizeKodikAge(value: string | null | undefined, minimalAge: number | string | null | undefined): string | null {
  const age = Number(minimalAge);
  if (Number.isFinite(age) && age > 0) return String(Math.min(21,Math.floor(age))) + "+";
  const mpaa = (value ?? "").toUpperCase();
  return ({G:"Без ограничений",PG:"Без ограничений","PG-13":"12+",R:"16+","R+":"16+",RX:"18+"} as Record<string,string>)[mpaa] ?? null;
}
function normalizeKodikMaterial(item: KodikCatalogResult, existingIds: Set<string>, existingWorldArtIds: Set<string>): KodikCatalogSearchItem | null {
  const shikimoriId = String(item.shikimori_id ?? "").trim();
  const malId = normalizeKitsuMalId(item.material_data?.mal_id);
  const kodikId = String(item.id ?? "").trim();
  const linkReference = parseWorldArtReference(item.worldart_link);
  const cinemaId = String(item.worldart_cinema_id ?? (linkReference?.type === "cinema" ? linkReference.id : "")).trim();
  const animationId = String(item.worldart_animation_id ?? (linkReference?.type === "animation" ? linkReference.id : "")).trim();
  const worldArtType: "animation" | "cinema" | null = cinemaId ? "cinema" : animationId ? "animation" : null;
  const worldArtId = cinemaId || animationId;
  if ((!/^\d{1,12}$/.test(shikimoriId) || Number(shikimoriId) < 1) && (!/^\d{1,12}$/.test(worldArtId) || Number(worldArtId) < 1)) return null;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(kodikId)) return null;
  const id = /^\d{1,12}$/.test(shikimoriId) && Number(shikimoriId) > 0 ? shikimoriId : worldArtType === "cinema" ? "wa-cinema-" + worldArtId : worldArtId;
  const data = item.material_data ?? {};
  const firstTitle = (value: string | string[] | null | undefined) => clean(Array.isArray(value) ? value[0] : value);
  const originalTitle = clean(item.title_orig) || firstTitle(data.other_titles_jp) || firstTitle(data.anime_title_jp) || clean(data.title_orig) || clean(item.title);
  const title = clean(data.anime_title) || clean(data.title) || clean(item.title) || originalTitle;
  if (title.length < 2) return null;
  const englishTitle = firstTitle(data.other_titles_en) || firstTitle(data.anime_title_en) || clean(data.title_en) || clean(item.other_title);
  const ratingValue = Number(data.shikimori_rating ?? data.kinopoisk_rating ?? data.rating);
  const rating = Number.isFinite(ratingValue) && ratingValue > 0 && ratingValue <= 10 ? ratingValue : null;
  const studios = Array.from(new Set((data.anime_studios ?? data.studios ?? []).map((studio) => clean(studio)).filter(Boolean))).slice(0,20);
  const year = Math.max(0,Math.floor(Number(data.year ?? item.year ?? 0) || 0));
  const genres = Array.from(new Set((data.anime_genres ?? data.genres ?? []).map((genre) => clean(genre)).filter(Boolean))).slice(0,20);
  const worldArtKey = worldArtType ? worldArtType + ":" + worldArtId : "";
  return {
    id,kodikId,shikimoriId:/^\d{1,12}$/.test(shikimoriId) ? shikimoriId : null,malId,
    worldArtId:/^\d{1,12}$/.test(worldArtId) ? worldArtId : null,worldArtType,title,englishTitle,originalTitle:originalTitle || title,year,
    kind:normalizeKodikKind(data.anime_kind ?? data.kind),status:normalizeKodikStatus(data.anime_status ?? data.status),
    posterUrl:safeImage(data.anime_poster_url) ?? safeImage(data.poster_url),
    description:clean(data.anime_description ?? data.description),
    genres,ageRating:normalizeKodikAge(data.rating_mpaa,data.minimal_age),rating,
    episodes:Math.max(0,Math.floor(Number(data.episodes_total ?? 0) || 0)),
    episodesAired:Math.max(0,Math.floor(Number(data.episodes_aired ?? 0) || 0)),studios,
    alreadyInCatalog:existingIds.has(id) || Boolean(worldArtKey && existingWorldArtIds.has(worldArtKey)),
  };
}
type WorldArtReference = { id: string; type: "animation" | "cinema" };
export function parseWorldArtReference(value: string | null | undefined): WorldArtReference | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.hostname.toLowerCase().replace(/^www\./, "") !== "world-art.ru") return null;
    const type = url.pathname === "/animation/animation.php" ? "animation" : url.pathname === "/cinema/cinema.php" ? "cinema" : null;
    if (!type) return null;
    const id = url.searchParams.get("id") ?? "";
    return /^\d{1,12}$/.test(id) && Number(id) > 0 ? { id, type } : null;
  } catch { return null; }
}
export function parseWorldArtAnimationId(value: string | null | undefined): string | null {
  const reference = parseWorldArtReference(value);
  return reference?.type === "animation" ? reference.id : null;
}
export function parseWorldArtCinemaId(value: string | null | undefined): string | null {
  const reference = parseWorldArtReference(value);
  return reference?.type === "cinema" ? reference.id : null;
}
export function normalizeKodikCatalogResults(results: KodikCatalogResult[], existingIds: string[], existingWorldArtIds: string[] = []): KodikCatalogSearchItem[] {
  const existing = new Set(existingIds);
  const existingWorldArt = new Set(existingWorldArtIds);
  const byAnime = new Map<string,KodikCatalogSearchItem>();
  for (const row of results) {
    const mapped = normalizeKodikMaterial(row,existing,existingWorldArt);
    if (!mapped) continue;
    const previous = byAnime.get(mapped.id);
    const score = (value:KodikCatalogSearchItem) => Number(Boolean(value.posterUrl))*4 + Number(Boolean(value.description))*4 + Number(Boolean(value.genres.length))*2 + Number(Boolean(value.year)) + Number(Boolean(value.englishTitle));
    if (!previous || score(mapped) > score(previous)) byAnime.set(mapped.id,mapped);
  }
  return [...byAnime.values()].slice(0,20);
}
function normalizeCatalogTitle(value: string | undefined): string {
  return clean(value).normalize("NFKC").toLocaleLowerCase("ru-RU").replace(/[ё]/g, "е");
}
function isKodikCatalogDuplicate(candidate: KodikCatalogSearchItem, items: Anime[]): boolean {
  const candidateNames = new Set([candidate.title, candidate.englishTitle, candidate.originalTitle].map(normalizeCatalogTitle).filter(Boolean));
  return items.some((item) => {
    if (item.id === candidate.id || (candidate.worldArtId && item.worldArtId === candidate.worldArtId && (item.worldArtType ?? "animation") === (candidate.worldArtType ?? "animation")) ||
        (candidate.shikimoriId && (item.id === candidate.shikimoriId || item.shikimoriId === candidate.shikimoriId))) return true;
    if (!candidate.year || !item.year || candidate.year !== item.year) return false;
    return [item.title, item.englishTitle, item.original].map(normalizeCatalogTitle).some((name) => name && candidateNames.has(name));
  });
}
function mapKodikAnime(item: KodikCatalogSearchItem): Anime {
  const numericId = Number(item.id);
  return {
    id:item.id,title:item.title,englishTitle:item.englishTitle || undefined,original:item.originalTitle || item.title,
    year:item.year,episodes:item.episodes,episodesAired:item.episodesAired,rating:item.rating,genres:item.genres,status:item.status,
    description:item.description,hue:Number.isSafeInteger(numericId)?Math.abs(numericId*37)%360:280,
    glyph:Array.from(item.originalTitle || item.title)[0] || "Y",isNew:item.status==="Онгоинг",popular:false,
    posterUrl:item.posterUrl ?? undefined,bannerUrl:item.posterUrl ?? undefined,malId:item.malId ?? undefined,kind:item.kind ?? undefined,
    ageRating:item.ageRating ?? undefined,studios:item.studios,catalogSource:"kodik",
    shikimoriId:item.shikimoriId ?? undefined,worldArtId:item.worldArtId ?? undefined,worldArtType:item.worldArtType ?? undefined,kodikId:item.kodikId,
  };
}
function mapKodikScreenshots(item: KodikCatalogResult): Array<{original:string;preview:string}> {
  const result:Array<{original:string;preview:string}> = [];
  const seen = new Set<string>();
  for (const value of item.material_data?.screenshots ?? item.screenshots ?? []) {
    const url = safeImage(value);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    result.push({original:url,preview:url});
    if (result.length === 5) break;
  }
  return result;
}
async function fetchKodikByTitle(title: string, worldArtId = "", worldArtLink = "", worldArtType: "animation" | "cinema" | "" = ""): Promise<KodikCatalogResult[]> {
  const normalized = clean(title).slice(0,120);
  if (normalized.length < 2 && !worldArtId && !worldArtLink) return [];
  const env = environment();
  const token = typeof env.KODIK_API_TOKEN === "string" ? env.KODIK_API_TOKEN.trim() : "";
  if (!token) throw new Error("Kodik API не настроен.");
  const request = async (section: "animation" | "cinema" | "" = "", forceId = false): Promise<KodikCatalogResult[]> => {
    const url = new URL("https://kodik-api.com/search");
    url.searchParams.set("token",token);
    if (normalized.length >= 2) url.searchParams.set("title",normalized);
    if (worldArtLink && !forceId) url.searchParams.set("worldart_link",worldArtLink);
    else if (worldArtId) url.searchParams.set(section === "cinema" || worldArtType === "cinema" ? "worldart_cinema_id" : "worldart_animation_id",worldArtId);
    url.searchParams.set("with_material_data","true");
    url.searchParams.set("limit","100");
    let response:Response;
    try { response = await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)}); }
    catch { throw new Error("Kodik API временно недоступен."); }
    if (!response.ok) throw new Error(response.status===401||response.status===403 ? "Kodik API отклонил токен." : "Kodik API вернул HTTP " + response.status + ".");
    const payload = await response.json() as KodikCatalogPayload;
    if (payload.error || !Array.isArray(payload.results)) throw new Error("Kodik API вернул некорректный ответ.");
    return payload.results;
  };
  if (worldArtLink && worldArtType) {
    const byLink = await request();
    if (byLink.length) return byLink;
    return request(worldArtType,true);
  }
  if (worldArtId && !worldArtType && !worldArtLink) {
    const [animation,cinema] = await Promise.all([request("animation",true),request("cinema",true)]);
    return [...animation,...cinema];
  }
  return request(worldArtType,Boolean(worldArtId));
}


export function isValidAdminImportTarget(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 100000;
}
export type PosterRefreshSource = "all" | "shikimori" | "worldart";
export type PosterRefreshTarget = { id: string; shikimoriId: string; title: string; year: number; posterUrl: string | null; source: "shikimori" | "worldart" };
export function getAdminPosterRefreshShikimoriId(item: Anime): string | null {
  const id = item.catalogSource === "kodik" ? item.shikimoriId : item.id;
  return typeof id === "string" && /^\d{1,12}$/.test(id) && Number(id) > 0 ? id : null;
}
export function selectAdminPosterRefreshTargets(items: Anime[], source: PosterRefreshSource = "all"): { targets: PosterRefreshTarget[]; notRefreshable: number } {
  const selected = items.filter((item) => source === "all" || (source === "shikimori" ? item.catalogSource !== "kodik" : Boolean(item.worldArtId)));
  const targets = selected.flatMap((item) => {
    const shikimoriId = getAdminPosterRefreshShikimoriId(item);
    if (!shikimoriId) return [];
    return [{ id: item.id, shikimoriId, title: item.title, year: item.year, posterUrl: item.posterUrl ?? null, source: item.worldArtId ? "worldart" as const : "shikimori" as const }];
  });
  return { targets, notRefreshable: selected.length - targets.length };
}
function matchesAdminPosterRefreshSource(item: Anime, source: PosterRefreshSource): boolean {
  return source === "all" || (source === "shikimori" ? item.catalogSource !== "kodik" : Boolean(item.worldArtId));
}
export function countAdminPosterRefreshTargets(items: Anime[], source: PosterRefreshSource): { total: number; notRefreshable: number } {
  let total = 0;
  let notRefreshable = 0;
  for (const item of items) {
    if (!matchesAdminPosterRefreshSource(item, source)) continue;
    if (getAdminPosterRefreshShikimoriId(item)) total += 1;
    else notRefreshable += 1;
  }
  return { total, notRefreshable };
}
export function getAdminPosterRefreshPage(items: Anime[], source: PosterRefreshSource, offset: number, limit = 100): { targets: PosterRefreshTarget[]; total: number; notRefreshable: number } {
  const start = Number.isSafeInteger(offset) ? Math.max(0, offset) : 0;
  const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 100;
  const targets: PosterRefreshTarget[] = [];
  let total = 0;
  let notRefreshable = 0;
  for (const item of items) {
    if (!matchesAdminPosterRefreshSource(item, source)) continue;
    const shikimoriId = getAdminPosterRefreshShikimoriId(item);
    if (!shikimoriId) { notRefreshable += 1; continue; }
    if (total >= start && targets.length < safeLimit) {
      targets.push({ id: item.id, shikimoriId, title: item.title, year: item.year, posterUrl: item.posterUrl ?? null, source: item.worldArtId ? "worldart" : "shikimori" });
    }
    total += 1;
  }
  return { targets, total, notRefreshable };
}
export function getAdminPosterRefreshBatch(items: Anime[], source: PosterRefreshSource, cursor: number, limit = POSTER_REFRESH_BATCH_SIZE): { targets: PosterRefreshTarget[]; indices: number[]; nextCursor: number; done: boolean } {
  const start = Number.isSafeInteger(cursor) ? Math.max(0, Math.min(items.length, cursor)) : 0;
  const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, POSTER_REFRESH_BATCH_SIZE) : POSTER_REFRESH_BATCH_SIZE;
  const targets: PosterRefreshTarget[] = [];
  const indices: number[] = [];
  let nextCursor = start;
  while (nextCursor < items.length && targets.length < safeLimit) {
    const index = nextCursor++;
    const item = items[index]!;
    if (!matchesAdminPosterRefreshSource(item, source)) continue;
    const shikimoriId = getAdminPosterRefreshShikimoriId(item);
    if (!shikimoriId) continue;
    targets.push({ id: item.id, shikimoriId, title: item.title, year: item.year, posterUrl: item.posterUrl ?? null, source: item.worldArtId ? "worldart" : "shikimori" });
    indices.push(index);
  }
  return { targets, indices, nextCursor, done: nextCursor >= items.length };
}
export function normalizeAdminPosterRefreshIds(value: unknown, items: Anime[], source: PosterRefreshSource = "all"): PosterRefreshTarget[] {
  const ids = Array.from(new Set((Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string" && /^(?:\d{1,20}|wa-cinema-\d{1,12})$/.test(id)))).slice(0, 100);
  const wanted = new Set(ids);
  const allowed = new Map<string, PosterRefreshTarget>();
  for (const item of items) {
    if (!wanted.has(item.id) || !matchesAdminPosterRefreshSource(item, source)) continue;
    const shikimoriId = getAdminPosterRefreshShikimoriId(item);
    if (shikimoriId) allowed.set(item.id, { id: item.id, shikimoriId, title: item.title, year: item.year, posterUrl: item.posterUrl ?? null, source: item.worldArtId ? "worldart" : "shikimori" });
  }
  return ids.flatMap((id) => { const target = allowed.get(id); return target ? [target] : []; });
}
export function normalizeAdminCatalogIds(value: unknown): string[] {
  return Array.from(new Set((Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string" && /^\d{1,20}$/.test(id)))).slice(0, 100);
}
export function adminCatalogImportPageOperationId(runId:string,cursor:number):string {
  const safeRunId=runId.replace(/[^A-Za-z0-9]/g,"")||"legacy";
  const safeCursor=Number.isSafeInteger(cursor)&&cursor>0?cursor:1;
  return ("import"+safeRunId+String(safeCursor).padStart(8,"0")).slice(0,80);
}
export function adminCatalogImportNextResumeAt(startedAt:string,cursor:number):number {
  const start=Number(startedAt);
  const safeCursor=Number.isSafeInteger(cursor)&&cursor>0?cursor:1;
  return (Number.isFinite(start)&&start>0?start:0)+(safeCursor+1)*REQUEST_DELAY_MS;
}
export function chunkAdminCatalogIds(value: unknown, size = METADATA_LOOKUP_BATCH_SIZE): string[][] {
  const ids = normalizeAdminCatalogIds(value);
  const limit = Number.isInteger(size) && size > 0 ? Math.min(size, METADATA_LOOKUP_BATCH_SIZE) : METADATA_LOOKUP_BATCH_SIZE;
  const chunks: string[][] = [];
  for (let offset = 0; offset < ids.length; offset += limit) chunks.push(ids.slice(offset, offset + limit));
  return chunks;
}
type Completeness = { title: string | null; english_title: string | null; original_title: string | null; year: number; episodes: number; rating: number | null; genres_json: string | null; status: string | null; description: string | null; poster_url: string | null; banner_url: string | null; kind: string | null; age_rating: string | null; aired_on: string | null; studios_json: string | null; youtube_trailer_id: string | null };
export function isCatalogMetadataIncomplete(row: Completeness): boolean {
  const blank = (value: string | null | undefined) => !value?.trim();
  const announced = row.status === "Анонс";
  return blank(row.title) || row.title === "Без названия" || blank(row.english_title) || blank(row.original_title) || row.original_title === "Без названия" ||
    (!announced && Number(row.year) <= 0) || (!announced && Number(row.episodes) <= 0) || row.rating == null ||
    blank(row.genres_json) || row.genres_json === "[]" || blank(row.status) || row.status === "Неизвестно" ||
    blank(row.description) || blank(row.poster_url) || blank(row.banner_url) || blank(row.kind) || blank(row.age_rating) ||
    (!announced && blank(row.aired_on)) || blank(row.studios_json) || row.studios_json === "[]" || blank(row.youtube_trailer_id);
}
function clean(value: string | null | undefined): string { return (value ?? "").replace(/\s+/g, " ").trim(); }
function safeImage(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value); if (url.protocol !== "https:" && url.protocol !== "http:") return undefined; url.protocol = "https:"; return url.toString(); } catch { return undefined; }
}
function youtubeId(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value); const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const id = host === "youtu.be" ? url.pathname.split("/").filter(Boolean)[0] ?? "" :
      ["youtube.com","m.youtube.com","music.youtube.com","youtube-nocookie.com"].includes(host)
        ? (url.pathname === "/watch" ? url.searchParams.get("v") ?? "" : /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname)?.[1] ?? "") : "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : undefined;
  } catch { return undefined; }
}
function trailerId(item: ShikimoriAnime): string | undefined {
  const videos = (item.videos ?? []).map((video) => {
    const id = youtubeId(video.playerUrl) ?? youtubeId(video.url);
    if (!id) return null;
    const kind = (video.kind ?? "").toLowerCase(), name = (video.name ?? "").toLowerCase();
    return { id, trailer: kind === "pv" || kind === "character_trailer" || /trailer|preview|\bpv\b|промо|трейлер|тизер|予告/i.test(name) };
  }).filter((value): value is { id: string; trailer: boolean } => Boolean(value));
  return videos.find((value) => value.trailer)?.id ?? videos[0]?.id;
}
export function selectAdminShikimoriPosterUrl(poster: ShikimoriAnime["poster"]): string | undefined {
  return safeImage(poster?.main2xUrl) ?? safeImage(poster?.mainAlt2xUrl) ?? safeImage(poster?.mainUrl) ??
    safeImage(poster?.originalUrl) ?? safeImage(poster?.preview2xUrl) ?? safeImage(poster?.previewUrl);
}
function mapAnime(item: ShikimoriAnime): Anime {
  const original = clean(item.name) || "Без названия";
  const english = Array.isArray(item.english) ? clean(item.english[0]) : clean(item.english);
  const title = clean(item.russian) || english || original;
  const status: Anime["status"] = item.status === "ongoing" ? "Онгоинг" : item.status === "released" ? "Вышел" : item.status === "anons" ? "Анонс" : "Неизвестно";
  const genres = Array.from(new Set((item.genres ?? []).filter((g) => g.kind === "genre").map((g) => clean(g.russian) || clean(g.name)).filter(Boolean)));
  const studios = Array.from(new Set((item.studios ?? []).map((s) => clean(s.name)).filter(Boolean)));
  const score = item.score == null || item.score === "" ? null : Number(item.score);
  const idNumber = Number(item.id);
  const rating = score !== null && Number.isFinite(score) && score > 0 && score <= 10 ? score : null;
  const kind = ({ tv:"TV", movie:"Фильм", ova:"OVA", ona:"ONA", special:"Спешл", music:"Музыкальное" } as Record<string,string>)[item.kind ?? ""] ?? item.kind ?? undefined;
  const ageRating = ({ g:"Без ограничений", pg:"Без ограничений", pg_13:"12+", r:"16+", r_plus:"16+", rx:"18+" } as Record<string,string>)[item.rating ?? ""];
  return {
    id: String(item.id), title, englishTitle: english || undefined, original, year: Number(item.airedOn?.year ?? item.releasedOn?.year ?? 0) || 0, malId: normalizeKitsuMalId(item.malId) ?? undefined,
    episodes: Math.max(0, Math.floor(Number(item.episodes ?? 0) || 0)), rating, genres, status,
    description: (item.description ?? "").replace(/\[(?:character|anime|manga|person)=[^\]]+\]/gi,"").replace(/\[\/(?:character|anime|manga|person)\]/gi,"").replace(/<[^>]*>/g,"").trim(),
    hue: Number.isFinite(idNumber) ? Math.abs(idNumber * 37) % 360 : 280, glyph: Array.from(original)[0] || "Y",
    isNew: status === "Онгоинг", popular: rating !== null && rating >= 8.5,
    posterUrl: selectAdminShikimoriPosterUrl(item.poster),
    bannerUrl: safeImage(item.opengraphImageUrl) ?? safeImage(item.poster?.originalUrl) ?? safeImage(item.poster?.mainUrl),
    kind, ageRating, nextEpisodeAt: item.nextEpisodeAt ?? undefined,
    episodesAired: Math.max(0, Math.floor(Number(item.episodesAired ?? 0) || 0)),
    airedOn: item.airedOn?.date || item.releasedOn?.date || undefined, studios, youtubeTrailerId: trailerId(item),
  };
}
export function mapAdminCatalogScreenshots(item: Pick<ShikimoriAnime, "screenshots">): Array<{ original: string; preview: string }> {
  const seen = new Set<string>(); const result: Array<{ original: string; preview: string }> = [];
  for (const shot of item.screenshots ?? []) {
    const original = safeImage(shot.originalUrl); const preview = safeImage(shot.x332Url) ?? safeImage(shot.x166Url) ?? original;
    if (!original || !preview || seen.has(original)) continue;
    seen.add(original); result.push({ original, preview }); if (result.length === 5) break;
  }
  return result;
}

function environment(): Environment {
  try { return cloudflareEnv as unknown as Environment; } catch {
    const injected = (globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__;
    return injected && typeof injected === "object" ? injected as Environment : {};
  }
}
function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0,index).trim() === SESSION_COOKIE) return part.slice(index+1).trim() || null;
  }
  return null;
}
async function tokenHash(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name:"HMAC", hash:"SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2,"0")).join("");
}
function sameOrigin(request: Request): boolean {
  const expected = new URL(request.url).origin; const origin = request.headers.get("origin");
  if (origin) { try { return new URL(origin).origin === expected; } catch { return false; } }
  const referer = request.headers.get("referer");
  if (referer) { try { return new URL(referer).origin === expected; } catch { return false; } }
  return request.headers.get("sec-fetch-site") === "same-origin";
}
async function authorize(request: Request, env: Environment): Promise<{ db: D1Database; actor: string } | null> {
  const db = env.YUME_DB;
  const adminIds = env.TELEGRAM_ADMIN_ID;
  const secret = typeof env.YUME_AUTH_SESSION_SECRET === "string" ? env.YUME_AUTH_SESSION_SECRET : "";
  const token = cookieValue(request);
  if (!db || typeof adminIds !== "string" || !adminIds.split(",").some((id) => /^\d{1,20}$/.test(id.trim())) || secret.length < 32 || !token) return null;
  const row = await db.prepare("SELECT u.telegram_user_id, s.expires_at FROM yume_sessions s JOIN yume_users u ON u.id=s.user_id WHERE s.token_hash=? AND u.provider='telegram'")
    .bind(await tokenHash(token, secret)).first<{ telegram_user_id: string; expires_at: number }>();
  if (!row || row.expires_at <= Date.now() || !isTelegramAdminIdAllowed(adminIds, row.telegram_user_id)) return null;
  return { db, actor: row.telegram_user_id };
}
function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: { "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer" } });
}
export function isRetryableShikimoriStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}
export function shouldRetryAdminCatalogImport(retryable: boolean, consecutiveErrors: number): boolean {
  return retryable && Number.isSafeInteger(consecutiveErrors) && consecutiveErrors >= 0 && consecutiveErrors < 3;
}
export function nextAdminCatalogImportConsecutiveErrors(current: number, succeeded: boolean): number {
  return succeeded ? 0 : Number.isSafeInteger(current) && current >= 0 ? current + 1 : 1;
}
async function fetchGraphQL(query: string): Promise<ShikimoriAnime[]> {
  let response: Response;
  try {
    response = await fetch(API_URL, { method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json","User-Agent":"YUME/1.0"}, body:JSON.stringify({query}), signal:AbortSignal.timeout(12000) });
  } catch {
    const error = new Error("Shikimori временно недоступен: ошибка соединения.") as Error & { retryAfterMs?: number; retryable?: boolean };
    error.retryAfterMs = 5000;
    error.retryable = true;
    throw error;
  }
  if (isRetryableShikimoriStatus(response.status)) {
    const retryableError = response.status === 429
      ? new Error("Shikimori ограничил частоту запросов.")
      : new Error("Shikimori временно недоступен (HTTP " + response.status + ").");
    const error = retryableError as Error & { retryAfterMs?: number; retryable?: boolean };
    error.retryAfterMs = retryAfterMilliseconds(response.headers.get("Retry-After")) ?? (response.status === 429 ? 60000 : 5000);
    error.retryable = true;
    throw error;
  }
  if (!response.ok) throw new Error("Shikimori вернул HTTP " + response.status);
  const payload = await response.json() as Payload;
  if (payload.errors?.length) {
    const message = payload.errors.map((item) => item.message).filter(Boolean).join("; ") || "GraphQL error";
    if (/\b429\b|rate.?limit|too many requests|throttl|slow down/i.test(message)) {
      const error = new Error(message) as Error & { retryAfterMs?: number; retryable?: boolean };
      error.retryAfterMs = 60000;
      error.retryable = true;
      throw error;
    }
    throw new Error(message);
  }
  return payload.data?.animes ?? [];
}
async function fetchPage(page: number, statusFilter = ""): Promise<ShikimoriAnime[]> {
  const status = statusFilter ? ', status: "' + statusFilter + '"' : "";
  return fetchGraphQL("query { animes(page: " + page + ", limit: " + PAGE_SIZE + ", order: popularity" + status + ") { " + IMPORT_FIELDS + " } }");
}
async function fetchByIds(ids: string[], screenshots = false): Promise<ShikimoriAnime[]> {
  const result: ShikimoriAnime[] = [];
  const chunks = chunkAdminCatalogIds(ids);
  for (let i=0;i<chunks.length;i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
    result.push(...await fetchGraphQL("query { animes(ids: " + JSON.stringify(chunks[i]!.join(",")) + ", limit: 50) { " + (screenshots ? IMPORT_FIELDS : FIELDS) + " } }"));
  }
  return result;
}
async function fetchPosterByIds(ids: string[]): Promise<ShikimoriAnime[]> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => /^\d{1,12}$/.test(id))));
  const result: ShikimoriAnime[] = [];
  for (let offset = 0; offset < uniqueIds.length; offset += POSTER_REFRESH_BATCH_SIZE) {
    if (offset) await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
    const chunk = uniqueIds.slice(offset, offset + POSTER_REFRESH_BATCH_SIZE);
    result.push(...await fetchGraphQL("query { animes(ids: " + JSON.stringify(chunk.join(",")) + ", limit: 50) { " + POSTER_FIELDS + " } }"));
  }
  return result;
}
async function fetchByTitle(title: string): Promise<ShikimoriAnime[]> {
  const normalized = clean(title).slice(0,120);
  if (normalized.length < 2) return [];
  return fetchGraphQL("query { animes(search: " + JSON.stringify(normalized) + ", page: 1, limit: 10, order: popularity) { " + IMPORT_FIELDS + " } }");
}
function blocked(item: ShikimoriAnime, block18: boolean): boolean {
  const excluded = new Set(["hentai","хентай","yaoi","яой","яои","yuri","юри"]);
  return (item.genres ?? []).some((g) => [g.name,g.russian].some((name) => excluded.has(clean(name).normalize("NFKC").toLowerCase()))) ||
    (block18 && clean(item.rating).toLowerCase() === "rx");
}
async function audit(db: D1Database, action: string, status: string, details: Record<string,unknown>, actor: string): Promise<void> {
  await db.prepare("INSERT INTO yume_admin_audit_log (action,status,details,actor_telegram_id) VALUES (?,?,?,?)")
    .bind(action,status,JSON.stringify(details).slice(0,4000),actor).run();
}
async function recentAudit(db:D1Database):Promise<Array<{id:number;action:string;status:string;details:Record<string,unknown>;created_at:string}>>{
  const result=await db.prepare("SELECT id,action,status,details,created_at FROM yume_admin_audit_log ORDER BY id DESC LIMIT 20").all<{id:number;action:string;status:string;details:string;created_at:string}>();
  return (result.results??[]).map(row=>({id:row.id,action:row.action,status:row.status,details:(()=>{try{return JSON.parse(row.details) as Record<string,unknown>;}catch{return {};}})(),created_at:row.created_at}));
}
function metadataValues(values: Record<string,string>) {
  return {
    target:Number(values.admin_import_target ?? 0), cursor:Number(values.admin_import_cursor ?? 1),
    added:Number(values.admin_import_added ?? 0), skipped:Number(values.admin_import_skipped ?? 0),
    incomplete:Number(values.admin_import_incomplete ?? 0), errors:Number(values.admin_import_errors ?? 0),
    state:values.admin_import_state ?? "idle", runId:values.admin_import_run_id ?? "", bulkImportBlock18Plus:values.admin_import_block_18_plus !== "0",
    statusFilter:values.admin_import_status_filter ?? "", delayMs:REQUEST_DELAY_MS,
  };
}
function posterRefreshJobValues(values: Record<string, string>) {
  const status = values.admin_poster_refresh_state ?? "idle";
  return {
    status,
    runId: values.admin_poster_refresh_run_id ?? "",
    source: (["all", "shikimori", "worldart"].includes(values.admin_poster_refresh_source ?? "") ? values.admin_poster_refresh_source : "all") as PosterRefreshSource,
    cursor: Math.max(0, Number(values.admin_poster_refresh_cursor ?? 0) || 0),
    total: Math.max(0, Number(values.admin_poster_refresh_total ?? 0) || 0),
    processed: Math.max(0, Number(values.admin_poster_refresh_processed ?? 0) || 0),
    refreshed: Math.max(0, Number(values.admin_poster_refresh_refreshed ?? 0) || 0),
    unchanged: Math.max(0, Number(values.admin_poster_refresh_unchanged ?? 0) || 0),
    notFound: Math.max(0, Number(values.admin_poster_refresh_not_found ?? 0) || 0),
    notRefreshable: Math.max(0, Number(values.admin_poster_refresh_not_refreshable ?? 0) || 0),
    lastError: values.admin_poster_refresh_last_error ?? "",
  };
}
export function adminPosterRefreshCheckpointCovers(values: Record<string, string>, runId: string, nextCursor: number): boolean {
  const savedCursor = Number(values.admin_poster_refresh_cursor ?? 0);
  return values.admin_poster_refresh_run_id === runId &&
    Number.isSafeInteger(savedCursor) && savedCursor >= nextCursor;
}
function metadata(state: Awaited<ReturnType<typeof readAdminCatalogState>>) {
  return metadataValues(state.metadata);
}
function stats(items: Anime[]) {
  const incomplete = items.filter((item) => !item.posterUrl || !item.description || !item.year || item.rating == null).length;
  const withTrailer = items.filter((item) => Boolean(item.youtubeTrailerId)).length;
  return { total:items.length, incomplete, complete:items.length-incomplete, missingTrailer:items.length-withTrailer, hasTrailer:withTrailer };
}
async function saveMetadata(values: Record<string,string>, deleteKeys: string[] = []) { return submitCatalogMutation({ type:"metadata", values, deleteKeys }); }
export function adminCatalogImportResumeCursor(values:Record<string,string>,statusFilter:string):number{
  const previousFilter=values.admin_import_status_filter??"";
  const savedCursor=Number(values.admin_import_cursor??1);
  return previousFilter===statusFilter&&Number.isSafeInteger(savedCursor)&&savedCursor>0?savedCursor:1;
}
export function adminCatalogImportShouldResumeCounters(values:Record<string,string>,statusFilter:string):boolean{
  return values.admin_import_status_filter===statusFilter&&["paused","partial"].includes(values.admin_import_state??"")&&adminCatalogImportResumeCursor(values,statusFilter)>1;
}

export async function handleAdminCatalogImport(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return json({ error:"method_not_allowed" },405);
  if (request.method === "POST" && !sameOrigin(request)) return json({ error:"cross_origin_request" },403);
  const env = environment();
  const auth = await authorize(request,env);
  if (!auth) return json({ isAdmin:false,error:"admin_required" },403);
  if (!isAdminPasswordConfigured(env)) return json({ isAdmin:false,error:"admin_password_not_configured" },503);
  if (!await hasAdminPasswordSession(request,env)) return json({ isAdmin:false,error:"admin_password_required" },428);
  const { db, actor } = auth;
  try {
    const query = new URL(request.url).searchParams;
    // Status polling must not download and parse the multi-megabyte catalogue.
    if (request.method === "GET" && query.has("status")) {
      const status = await readAdminCatalogStatus();
      const current = metadataValues(status.metadata);
      const metadataCursor = Math.max(0,Number(status.metadata.metadata_refresh_cursor ?? 0) || 0);
      const metadataRefresh = {
        autoEnabled:false,
        phase:status.metadata.metadata_refresh_state ?? "metadata",
        metadataOffset:metadataCursor,
        screenshotOffset:metadataCursor,
        total:status.itemCount,
        screenshotFailures:status.screenshotFailures,
        screenshotRetries:status.screenshotRetries,
        done:metadataCursor >= status.itemCount,
      };
      return json({isAdmin:true,...current,metadataRefresh,posterRefreshJob:posterRefreshJobValues(status.metadata)});
    }
    // Quality GETs and mutations still need the full snapshot. Mutating requests
    // force a fresh checkpoint before applying changes.
    const state = await readAdminCatalogState(request.method !== "GET");
    const current = metadata(state);
    if (request.method === "GET") {
      const posterRefreshData = query.has("posterSource") || query.has("posterOffset") ? (() => {
        const posterSourceRaw = query.get("posterSource");
        const posterSource: PosterRefreshSource = posterSourceRaw === "shikimori" || posterSourceRaw === "worldart" ? posterSourceRaw : "all";
        const posterOffset = Math.max(0, Number(query.get("posterOffset") ?? 0) || 0);
        const posterPage = getAdminPosterRefreshPage(state.items, posterSource, posterOffset);
        const posterCandidates = posterPage.targets;
        const posterRefresh = { source: posterSource, total: posterPage.total, notRefreshable: posterPage.notRefreshable, offset: posterOffset, hasMore: posterOffset + posterCandidates.length < posterPage.total };
        return { posterCandidates, posterRefresh };
      })() : {};
      const quality = stats(state.items);
      const qualityFilterRaw=query.get("qualityFilter");
      const qualityFilter=["year","poster","description","banner"].includes(qualityFilterRaw??"")?qualityFilterRaw!:"all";
      const qualityItems=state.items.map(item=>{const artwork=getKitsuBannerQuality(item);return {id:item.id,title:item.title,year:item.year,missingYear:!item.year,missingPoster:artwork.missingPoster,missingDescription:!item.description,missingBanner:artwork.missingBanner};});
      const missingYear=qualityItems.filter(item=>item.missingYear).length,missingPoster=qualityItems.filter(item=>item.missingPoster).length,missingDescription=qualityItems.filter(item=>item.missingDescription).length,missingBanner=qualityItems.filter(item=>item.missingBanner).length;
      const incompleteItems=qualityItems.filter(item=>item.missingYear||item.missingPoster||item.missingDescription||item.missingBanner);
      const filteredQuality=qualityFilter==="banner"?qualityItems.filter(item=>item.missingBanner):qualityFilter==="year"?qualityItems.filter(item=>item.missingYear):qualityFilter==="poster"?qualityItems.filter(item=>item.missingPoster):qualityFilter==="description"?qualityItems.filter(item=>item.missingDescription):incompleteItems;
      const qualitySummary={total:state.items.length,incomplete:incompleteItems.length,missingYear,missingPoster,missingDescription,missingBanner};
      const qualityOffset=Math.max(0,Math.min(filteredQuality.length,Number(query.get("qualityOffset")??0)||0));
      const qualityPageSize=100;
      const screenshotFailures=Object.keys(state.metadata).filter((key)=>key.startsWith("screenshot_last_error:")&&Boolean(state.metadata[key])).length;
      const screenshotRetries=Object.keys(state.metadata).filter((key)=>key.startsWith("screenshot_attempts:")&&Number(state.metadata[key])>0&&Number(state.metadata[key])<3).length;
      const metadataCursor=Math.max(0,Number(state.metadata.metadata_refresh_cursor??0)||0);
      const metadataRefresh={autoEnabled:false,phase:state.metadata.metadata_refresh_state??"metadata",metadataOffset:metadataCursor,screenshotOffset:metadataCursor,total:state.items.length,screenshotFailures,screenshotRetries,done:metadataCursor>=state.items.length,stats:{total:state.items.length,screenshotFailed:screenshotFailures,screenshotRetry:screenshotRetries}};
      let auditLog:Array<{id:number;action:string;status:string;details:Record<string,unknown>;created_at:string}>=[];
      try{const parsed=JSON.parse(state.metadata.admin_audit_log??"[]");if(Array.isArray(parsed))auditLog=parsed;}catch{/* Ignore malformed optional audit projection. */}
      return json({isAdmin:true,...current,...quality,catalogTotal:state.items.length,catalogWithTrailer:quality.hasTrailer,revision:state.revision,quality:filteredQuality.slice(qualityOffset,qualityOffset+qualityPageSize),qualitySummary,qualityFilter,qualityOffset,qualityHasMore:qualityOffset+qualityPageSize<filteredQuality.length,...posterRefreshData,auditLog,metadataRefresh,maintenance:{ok:true,catalogRecords:state.items.length,checkedAt:new Date().toISOString()}});
    }

    let body: Record<string,unknown>;
    try { body = await request.json() as Record<string,unknown>; } catch { return json({error:"invalid_json"},400); }
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "set_bulk_import_filter") {
      const enabled = body.block18Plus !== false;
      await saveMetadata({ admin_import_block_18_plus:enabled ? "1" : "0" });
      return json({isAdmin:true,bulkImportBlock18Plus:enabled});
    }
    if (action === "start") {
      const target = Number(body.target);
      const statusFilter = typeof body.statusFilter === "string" ? body.statusFilter : "";
      if (!isValidAdminImportTarget(target)) return json({error:"invalid_target"},400);
      if (!["","ongoing","anons","released"].includes(statusFilter)) return json({error:"invalid_status_filter"},400);
      if (current.state === "running") return json({isAdmin:true,...current,message:"Импорт уже выполняется."},409);
      const runId = crypto.randomUUID();
      const resumeCursor = adminCatalogImportResumeCursor(state.metadata,statusFilter);
      const resumeCounters = adminCatalogImportShouldResumeCounters(state.metadata,statusFilter);
      const nextAdded = resumeCounters ? current.added : 0;
      const alreadyComplete = resumeCounters && nextAdded >= target;
      await saveMetadata({admin_import_run_id:runId,admin_import_started_at:String(Date.now()),admin_import_target:String(target),admin_import_cursor:String(resumeCursor),admin_import_added:String(nextAdded),admin_import_skipped:String(resumeCounters?current.skipped:0),admin_import_incomplete:String(resumeCounters?current.incomplete:0),admin_import_errors:String(resumeCounters?current.errors:0),admin_import_consecutive_errors:"0",admin_import_state:alreadyComplete?"completed":"running",admin_import_cache_pending:alreadyComplete?"0":"1",admin_import_status_filter:statusFilter,admin_import_run_block_18_plus:current.bulkImportBlock18Plus?"1":"0",admin_import_resume_at:current.state==="paused"&&state.metadata.admin_import_status_filter===statusFilter?String(Number(state.metadata.admin_import_resume_at??"0")||0):"0"});
      await audit(db,"catalog.import.start","success",{target,statusFilter},actor);
      return json({isAdmin:true,...metadata(await readAdminCatalogState(true)),message:"Импорт подготовлен."});
    }
    if (action === "stop") {
      await saveMetadata({admin_import_state:"paused"});
      await audit(db,"catalog.import.pause","success",{},actor);
      return json({isAdmin:true,...metadata(await readAdminCatalogState(true))});
    }
    if (action === "step") {
      const fresh = state; const progress = metadata(fresh);
      if (progress.state !== "running") return json({isAdmin:true,...progress,message:"Нет активного импорта."},409);
      const resumeAt = Number(fresh.metadata.admin_import_resume_at ?? "0");
      if (resumeAt > Date.now()) return json({isAdmin:true,...progress,retryAfterMs:resumeAt-Date.now()},202);
      let page: ShikimoriAnime[];
      try { page = await fetchPage(progress.cursor,progress.statusFilter); }
      catch (error) {
        const retryable = (error as { retryable?: boolean }).retryable === true;
        const nextErrors = progress.errors + 1;
        const consecutiveErrors = nextAdminCatalogImportConsecutiveErrors(Number(fresh.metadata.admin_import_consecutive_errors ?? 0), false);
        const shouldRetry = shouldRetryAdminCatalogImport(retryable, consecutiveErrors);
        const retryAfterMs = shouldRetry ? Math.max(1500, Number((error as {retryAfterMs?:number}).retryAfterMs ?? 5000)) : 0;
        await saveMetadata({
          admin_import_errors:String(nextErrors),
          admin_import_consecutive_errors:String(consecutiveErrors),
          admin_import_resume_at:String(retryAfterMs ? Date.now()+retryAfterMs : 0),
          admin_import_state:shouldRetry ? "running" : "paused",
        });
        const updated = metadata(await readAdminCatalogState(true));
        return json({isAdmin:true,...updated,retryAfterMs,error:error instanceof Error?error.message:"Ошибка Shikimori"},503);
      }
      if (!page.length) {
        await saveMetadata({admin_import_state:"partial",admin_import_cache_pending:"0"});
        return json({isAdmin:true,...metadata(await readAdminCatalogState(true)),message:"Источник не вернул записи; импорт остановлен."});
      }
      const existing = new Set(fresh.items.map((item) => item.id));
      const exclusions = new Set(Object.keys(fresh.exclusions));
      const pageSeen=new Set<string>();
      const filtered = page.filter((item) => {
        const id=String(item.id);
        if(pageSeen.has(id)||blocked(item,fresh.metadata.admin_import_run_block_18_plus!=="0")||exclusions.has(id))return false;
        pageSeen.add(id);
        return true;
      });
      const added = filtered.filter((item) => !existing.has(String(item.id))).slice(0,Math.max(0,progress.target-progress.added));
      const mapped = added.map(mapAnime);
      const incompleteCount = mapped.filter((item) => !item.posterUrl || !item.description || !item.year || item.rating == null).length;
      const skipped = filtered.length - added.length;
      const nextAdded = progress.added + mapped.length;
      const nextState = nextAdded >= progress.target ? "completed" : "running";
      const mutations: import("@/data/catalog-r2.shared").CatalogMutation[] = [];
      if (mapped.length) mutations.push({type:"upsert",items:mapped});
      for (const item of added) {
        const shots=mapAdminCatalogScreenshots(item);
        if(shots.length)mutations.push({type:"screenshots",animeId:String(item.id),items:shots.map((shot,position)=>({originalUrl:shot.original,previewUrl:shot.preview,position}))});
      }
      mutations.push({type:"metadata",values:{admin_import_cursor:String(progress.cursor+1),admin_import_added:String(nextAdded),admin_import_skipped:String(progress.skipped+skipped),admin_import_incomplete:String(progress.incomplete+incompleteCount),admin_import_consecutive_errors:String(nextAdminCatalogImportConsecutiveErrors(Number(fresh.metadata.admin_import_consecutive_errors ?? 0), true)),admin_import_resume_at:String(adminCatalogImportNextResumeAt(fresh.metadata.admin_import_started_at,progress.cursor)),admin_import_state:nextState,admin_import_cache_pending:nextState==="completed"?"0":"1"}});
      const operationId=adminCatalogImportPageOperationId(progress.runId,progress.cursor);
      await submitCatalogMutation({type:"batch",mutations},operationId);
      await audit(db,"catalog.import.page","success",{page:progress.cursor,added:mapped.length,skipped,state:nextState},actor);
      return json({isAdmin:true,...metadata(await readAdminCatalogState(true))});
    }
    if (action === "delete" || action === "delete_title") {
      const ids = normalizeAdminCatalogIds(action === "delete" ? body.ids : [body.animeId]);
      if (!ids.length) return json({error:"no_valid_ids"},400);
      const titles = Object.fromEntries(freshTitlePairs(state.items,ids));
      await submitCatalogMutation({type:"delete",animeIds:ids,titles});
      await audit(db,"catalog.delete","success",{requested:ids.length,deleted:ids.length},actor);
      const after = await readAdminCatalogState(true); const qualityAfter = stats(after.items);
      return json({isAdmin:true,deleted:ids.length,quality:[],qualitySummary:qualityAfter,catalogTotal:after.items.length});
    }
    if (action === "search_kodik_title") {
      const queryText = typeof body.query === "string" ? body.query : typeof body.title === "string" ? body.title : "";
      const normalized = clean(queryText);
      const rawWorldArt = typeof body.worldArt === "string" ? body.worldArt.trim() : "";
      const worldArtLink = /^https?:\/\//i.test(rawWorldArt) ? rawWorldArt : "";
      const worldArtReference = parseWorldArtReference(worldArtLink);
      const worldArtId = worldArtReference?.id ?? (/^\d{1,12}$/.test(rawWorldArt) ? rawWorldArt : "");
      const worldArtType = worldArtReference?.type ?? "";
      if ((normalized.length < 2 && !worldArtId && !worldArtLink) || normalized.length > 120 || (rawWorldArt && !worldArtId && !worldArtLink)) return json({error:"invalid_query"},400);
      const rateLimit = await enforceRateLimit(env.KODIK_RATE_LIMITER,request,"kodik");
      if (rateLimit === "limited") return json({error:"Слишком много запросов к Kodik. Повтори через минуту."},429);
      if (rateLimit !== "allowed") return json({error:"Ограничитель запросов Kodik временно недоступен."},503);
      const rows = await fetchKodikByTitle(normalized,worldArtId,worldArtLink,worldArtType);
      const results = normalizeKodikCatalogResults(rows,state.items.map((item)=>item.id),state.items.filter((item)=>item.worldArtId).map((item)=>(item.worldArtType ?? "animation")+":"+item.worldArtId)).map((item)=>({...item,alreadyInCatalog:item.alreadyInCatalog || isKodikCatalogDuplicate(item,state.items)}));
      return json({isAdmin:true,source:"kodik",query:normalized,results});
    }
    if (action === "import_kodik_title") {
      const animeId = typeof body.animeId === "string" ? body.animeId.trim() : "";
      const kodikId = typeof body.kodikId === "string" ? body.kodikId.trim() : "";
      const shikimoriId = typeof body.shikimoriId === "string" ? body.shikimoriId.trim() : "";
      const worldArtId = typeof body.worldArtId === "string" ? body.worldArtId.trim() : "";
      const worldArtType = body.worldArtType === "cinema" ? "cinema" : "animation";
      const queryText = typeof body.query === "string" ? clean(body.query) : "";
      if (!/^(?:\d{1,12}|wa-cinema-\d{1,12})$/.test(animeId) || !/^[A-Za-z0-9_-]{1,40}$/.test(kodikId) ||
          (!/^\d{1,12}$/.test(shikimoriId) && !/^\d{1,12}$/.test(worldArtId)) || queryText.length > 120) return json({error:"invalid_kodik_import_target"},400);
      const existing = state.items.find((item)=>item.id===animeId);
      if (existing) return json({isAdmin:true,alreadyInCatalog:true,anime:{id:existing.id,title:existing.title},message:"Этот тайтл уже находится в каталоге."},409);
      const rateLimit = await enforceRateLimit(env.KODIK_RATE_LIMITER,request,"kodik");
      if (rateLimit === "limited") return json({error:"Слишком много запросов к Kodik. Повтори через минуту."},429);
      if (rateLimit !== "allowed") return json({error:"Ограничитель запросов Kodik временно недоступен."},503);
      const rawWorldArt = typeof body.worldArt === "string" ? body.worldArt.trim() : "";
      const worldArtLink = /^https?:\/\//i.test(rawWorldArt) ? rawWorldArt : "";
      const rows = await fetchKodikByTitle(queryText,worldArtId,worldArtLink,worldArtType);
      const selected = rows.find((item)=>{
        if (String(item.id??"")!==kodikId) return false;
        if (shikimoriId) return String(item.shikimori_id??"")===shikimoriId;
        const reference = parseWorldArtReference(item.worldart_link);
        const returnedId = worldArtType === "cinema"
          ? String(item.worldart_cinema_id ?? (reference?.type === "cinema" ? reference.id : ""))
          : String(item.worldart_animation_id ?? (reference?.type === "animation" ? reference.id : ""));
        return returnedId === worldArtId;
      });
      if (!selected) return json({error:"kodik_title_not_found"},404);
      const mapped = normalizeKodikCatalogResults([selected],state.items.map((item)=>item.id),state.items.filter((item)=>item.worldArtId).map((item)=>(item.worldArtType ?? "animation")+":"+item.worldArtId))[0];
      if (!mapped) return json({error:"kodik_title_metadata_unavailable"},422);
      if (mapped.alreadyInCatalog || isKodikCatalogDuplicate(mapped,state.items)) return json({isAdmin:true,alreadyInCatalog:true,anime:{id:animeId,title:mapped.title},message:"Этот тайтл уже находится в каталоге."},409);
      const anime = mapKodikAnime(mapped);
      const shots = mapKodikScreenshots(selected);
      const mutations:import("@/data/catalog-r2.shared").CatalogMutation[]=[{type:"upsert",items:[anime]}];
      if(shots.length)mutations.push({type:"screenshots",animeId,items:shots.map((shot,position)=>({originalUrl:shot.original,previewUrl:shot.preview,position}))});
      await submitCatalogMutation({type:"batch",mutations});
      const after = await readAdminCatalogState(true);
      const resultStats = stats(after.items);
      await audit(db,"catalog.import.kodik","success",{animeId,kodikId,title:anime.title},actor);
      return json({isAdmin:true,imported:true,anime:{id:anime.id,title:anime.title,year:anime.year,englishTitle:anime.englishTitle,originalTitle:anime.original},screenshots:shots.length,catalogTotal:after.items.length,catalogWithTrailer:resultStats.hasTrailer,missingTrailers:resultStats.missingTrailer,message:"Тайтл из Kodik добавлен в основной каталог."});
    }
    if (action === "import_title") {
      const id = typeof body.animeId === "string" ? body.animeId.trim() : "";
      if (!/^\d{1,20}$/.test(id)) return json({error:"invalid_anime_id"},400);
      if (state.items.some((item)=>item.id===id)) return json({isAdmin:true,alreadyInCatalog:true,anime:{id,title:state.items.find((item)=>item.id===id)?.title},message:"Этот тайтл уже находится в каталоге."},409);
      const source = (await fetchByIds([id],true))[0];
      if (!source) return json({error:"anime_not_found"},404);
      const anime = mapAnime(source); const shots = mapAdminCatalogScreenshots(source);
      const mutations:import("@/data/catalog-r2.shared").CatalogMutation[]=[{type:"upsert",items:[anime]}];
      if(shots.length)mutations.push({type:"screenshots",animeId:id,items:shots.map((shot,position)=>({originalUrl:shot.original,previewUrl:shot.preview,position}))});
      await submitCatalogMutation({type:"batch",mutations});
      const after = await readAdminCatalogState(true); const resultStats = stats(after.items);
      await audit(db,"catalog.import.title","success",{animeId:id,title:anime.title},actor);
      return json({isAdmin:true,imported:true,anime:{id:anime.id,title:anime.title,year:anime.year,englishTitle:anime.englishTitle,originalTitle:anime.original},screenshots:shots.length,catalogTotal:after.items.length,catalogWithTrailer:resultStats.hasTrailer,missingTrailers:resultStats.missingTrailer,message:"Тайтл добавлен в каталог вместе с метаданными и доступными скриншотами."});
    }
    if (action === "search_title" || action === "search_delete_title") {
      const query = typeof body.query === "string" ? body.query : typeof body.title === "string" ? body.title : "";
      if (query.trim().length < 2) return json({error:"query_too_short"},400);
      const results = await fetchByTitle(query);
      return json({isAdmin:true,query,results:results.map((item)=>{const anime=mapAnime(item);return {id:anime.id,title:anime.title,englishTitle:anime.englishTitle,originalTitle:anime.original,year:anime.year,status:anime.status,posterUrl:anime.posterUrl,genres:anime.genres,ageRating:anime.ageRating,alreadyInCatalog:state.items.some((entry)=>entry.id===anime.id)};})});
    }
    if (action === "poster_refresh_start") {
      const activeJob = posterRefreshJobValues(state.metadata);
      if (activeJob.status === "running") return json({ isAdmin: true, posterRefreshJob: activeJob, message: "Массовое обновление уже выполняется." }, 409);
      const sourceRaw = body.source;
      const source: PosterRefreshSource = sourceRaw === "shikimori" || sourceRaw === "worldart" ? sourceRaw : "all";
      const selection = countAdminPosterRefreshTargets(state.items, source);
      const runId = crypto.randomUUID().replace(/-/g, "");
      await saveMetadata({
        admin_poster_refresh_run_id: runId,
        admin_poster_refresh_source: source,
        admin_poster_refresh_cursor: "0",
        admin_poster_refresh_total: String(selection.total),
        admin_poster_refresh_processed: "0",
        admin_poster_refresh_refreshed: "0",
        admin_poster_refresh_unchanged: "0",
        admin_poster_refresh_not_found: "0",
        admin_poster_refresh_not_refreshable: String(selection.notRefreshable),
        admin_poster_refresh_state: selection.total ? "running" : "completed",
        admin_poster_refresh_last_error: "",
        admin_poster_refresh_consecutive_errors: "0",
        admin_poster_refresh_next_at: "0",
      });
      const job = posterRefreshJobValues((await readAdminCatalogState(true)).metadata);
      await audit(db, "catalog.poster.refresh.start", "success", { source, total: selection.total, notRefreshable: selection.notRefreshable }, actor);
      return json({ isAdmin: true, posterRefreshJob: job, message: selection.total ? "Массовое обновление запущено." : "Нет тайтлов, доступных для обновления." });
    }
    if (action === "poster_refresh_resume") {
      const job = posterRefreshJobValues(state.metadata);
      if (job.status !== "paused") return json({ isAdmin: true, posterRefreshJob: job, message: "Нет приостановленного обновления." }, 409);
      await saveMetadata({ admin_poster_refresh_state: "running", admin_poster_refresh_last_error: "", admin_poster_refresh_consecutive_errors: "0" });
      return json({ isAdmin: true, posterRefreshJob: posterRefreshJobValues((await readAdminCatalogState(true)).metadata) });
    }
    if (action === "poster_refresh_step") {
      const job = posterRefreshJobValues(state.metadata);
      if (job.status !== "running") return json({ isAdmin: true, posterRefreshJob: job, message: "Нет активного массового обновления." }, 409);
      const nextAt = Number(state.metadata.admin_poster_refresh_next_at ?? "0") || 0;
      if (nextAt > Date.now()) return json({ isAdmin: true, posterRefreshJob: job, retryAfterMs: nextAt - Date.now() }, 429);
      const batch = getAdminPosterRefreshBatch(state.items, job.source, job.cursor);
      if (!batch.targets.length) {
        await saveMetadata({ admin_poster_refresh_cursor: String(batch.nextCursor), admin_poster_refresh_state: "completed", admin_poster_refresh_next_at: "0" });
        return json({ isAdmin: true, posterRefreshJob: posterRefreshJobValues((await readAdminCatalogState(true)).metadata), done: true });
      }
      let remote: ShikimoriAnime[];
      try {
        remote = await fetchPosterByIds(batch.targets.map((target) => target.shikimoriId));
      } catch (error) {
        const retryable = (error as { retryable?: boolean }).retryable === true;
        const consecutiveErrors = nextAdminCatalogImportConsecutiveErrors(
          Number(state.metadata.admin_poster_refresh_consecutive_errors ?? "0") || 0,
          false,
        );
        const shouldRetry = shouldRetryAdminCatalogImport(retryable, consecutiveErrors);
        const retryAfterMs = shouldRetry
          ? Math.max(REQUEST_DELAY_MS, Number((error as { retryAfterMs?: number }).retryAfterMs ?? 5000))
          : 0;
        await saveMetadata({
          admin_poster_refresh_state: shouldRetry ? "running" : "paused",
          admin_poster_refresh_consecutive_errors: String(consecutiveErrors),
          admin_poster_refresh_last_error: error instanceof Error ? error.message.slice(0, 300) : "Ошибка Shikimori",
          admin_poster_refresh_next_at: String(retryAfterMs ? Date.now() + retryAfterMs : 0),
        });
        return json({
          isAdmin: true,
          posterRefreshJob: posterRefreshJobValues((await readAdminCatalogState(true)).metadata),
          jobPaused: !shouldRetry,
          retryAfterMs,
          message: error instanceof Error ? error.message : "Ошибка Shikimori",
        }, shouldRetry ? 202 : 503);
      }
      const remoteById = new Map(remote.map((item) => [String(item.id), item]));
      const updates: Anime[] = [];
      const unchangedIds: string[] = [];
      const notFoundIds: string[] = [];
      for (let index = 0; index < batch.targets.length; index += 1) {
        const target = batch.targets[index]!;
        const old = state.items[batch.indices[index]!]!;
        const fresh = remoteById.get(target.shikimoriId);
        const posterUrl = selectAdminShikimoriPosterUrl(fresh?.poster);
        if (!posterUrl) { notFoundIds.push(target.id); continue; }
        if (posterUrl === old.posterUrl) { unchangedIds.push(target.id); continue; }
        updates.push({ ...old, posterUrl, bannerUrl: !old.bannerUrl || old.bannerUrl === old.posterUrl ? posterUrl : old.bannerUrl });
      }
      const notFound = notFoundIds.length;
      const unchanged = unchangedIds.length;
      const nextStatus = batch.done ? "completed" : "running";
      const values = {
        admin_poster_refresh_cursor: String(batch.nextCursor),
        admin_poster_refresh_processed: String(job.processed + batch.targets.length),
        admin_poster_refresh_refreshed: String(job.refreshed + updates.length),
        admin_poster_refresh_unchanged: String(job.unchanged + unchanged),
        admin_poster_refresh_not_found: String(job.notFound + notFound),
        admin_poster_refresh_state: nextStatus,
        admin_poster_refresh_last_error: "",
        admin_poster_refresh_consecutive_errors: "0",
      };
      const mutations: import("@/data/catalog-r2.shared").CatalogMutation[] = [];
      if (updates.length) mutations.push({ type: "upsert", items: updates });
      mutations.push({ type: "metadata", values });
      const operationId = ("poster" + job.runId + String(job.cursor).padStart(10, "0")).slice(0, 80);
      try {
        // Keep the operation payload deterministic. A concurrent retry for the same
        // run/cursor must submit equivalent mutation data to the coordinator.
        await submitCatalogMutation({ type: "batch", mutations }, operationId);
        // Throttle metadata is a separate uniquely identified write so its timestamp
        // cannot turn a duplicate batch into an operation-ID collision.
        try {
          await saveMetadata({ admin_poster_refresh_next_at: nextStatus === "running" ? String(Date.now() + REQUEST_DELAY_MS) : "0" });
        } catch (throttleError) {
          // The browser also spaces requests; a failed throttle checkpoint must not
          // turn an already committed catalogue batch into a reported failure.
          console.warn("[YUME][POSTER_REFRESH] Could not persist the next-step throttle.", throttleError);
        }
      } catch (error) {
        // A concurrent runner or a retry after a lost response may have committed
        // this exact cursor already. Treat that case as success only when R2 confirms
        // that the same run has advanced past this batch.
        if (error instanceof Error && error.message === "operation_id_reused") {
          // A concurrent request can still be committing the identical batch.
          // Wait briefly for its persisted checkpoint before reporting a failure.
          for (let attempt = 0; attempt < 5; attempt += 1) {
            const latestState = await readAdminCatalogState(true);
            if (adminPosterRefreshCheckpointCovers(latestState.metadata, job.runId, batch.nextCursor)) {
              const latestJob = posterRefreshJobValues(latestState.metadata);
              return json({
                isAdmin: true,
                posterRefreshJob: latestJob,
                done: latestJob.status === "completed",
                batch: batch.targets.length,
                alreadyCommitted: true,
              });
            }
            if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 200));
          }
        }
        throw error;
      }
      try {
        await audit(db, "catalog.poster.refresh.batch", "success", {
          runId: job.runId,
          source: job.source,
          cursor: job.cursor,
          nextCursor: batch.nextCursor,
          updatedTitles: updates.map((item) => ({ id: item.id, title: item.title.slice(0, 32) })),
          unchanged: unchangedIds.length,
          notFound: notFoundIds.length,
        }, actor);
      } catch (error) {
        console.error("[YUME][POSTER_REFRESH] Batch audit write failed.", {
          runId: job.runId,
          cursor: job.cursor,
          error: error instanceof Error ? error.message : "Unknown audit error",
        });
      }
      const updatedJob = posterRefreshJobValues({ ...state.metadata, ...values });
      if (nextStatus === "completed") await audit(db, "catalog.poster.refresh", "success", { source: job.source, requested: updatedJob.total, refreshed: updatedJob.refreshed, unchanged: updatedJob.unchanged, notFound: updatedJob.notFound }, actor);
      return json({ isAdmin: true, posterRefreshJob: updatedJob, done: nextStatus === "completed", batch: batch.targets.length });
    }
    if (action === "refresh_posters") {
      const sourceRaw = body.source;
      const source: PosterRefreshSource = sourceRaw === "shikimori" || sourceRaw === "worldart" ? sourceRaw : "all";
      const targets = normalizeAdminPosterRefreshIds(body.ids, state.items, source);
      if (!targets.length) return json({error:"no_refreshable_ids",message:"Выбери тайтлы, для которых доступна связь с Shikimori."},400);
      const sourceIds = Array.from(new Set(targets.map((target)=>target.shikimoriId)));
      let fresh: ShikimoriAnime[];
      try { fresh = await fetchPosterByIds(sourceIds); }
      catch (error) {
        const retryAfterMs = Number((error as {retryAfterMs?:number}).retryAfterMs ?? 0);
        return json({isAdmin:true,error:"shikimori_poster_refresh_failed",message:error instanceof Error?error.message:"Не удалось получить постеры из Shikimori.",retryAfterMs},retryAfterMs?429:503);
      }
      const freshById = new Map(fresh.map((item)=>[String(item.id),item]));
      const latestState = await readAdminCatalogState(true);
      const currentById = new Map(latestState.items.map((item)=>[item.id,item]));
      const updates: Anime[] = [];
      let notFound = 0;
      let unchanged = 0;
      for (const target of targets) {
        const old = currentById.get(target.id);
        const remote = freshById.get(target.shikimoriId);
        if (!old || !remote) { notFound += 1; continue; }
        const posterUrl = selectAdminShikimoriPosterUrl(remote.poster);
        if (!posterUrl) { notFound += 1; continue; }
        if (posterUrl === old.posterUrl) { unchanged += 1; continue; }
        updates.push({ ...old, posterUrl, bannerUrl: !old.bannerUrl || old.bannerUrl === old.posterUrl ? posterUrl : old.bannerUrl });
      }
      for (let offset=0;offset<updates.length;offset+=100) await submitCatalogMutation({type:"upsert",items:updates.slice(offset,offset+100)});
      await audit(db,"catalog.poster.refresh","success",{source,requested:targets.length,refreshed:updates.length,unchanged,notFound},actor);
      return json({isAdmin:true,requested:targets.length,refreshed:updates.length,unchanged,notFound,message:"Обновление постеров завершено."});
    }
    if (action === "fetch_banners") {
      const ids = normalizeKitsuBannerCatalogIds(body.ids);
      if (!ids.length) return json({ error: "no_valid_ids" }, 400);
      const selected = ids.map(id => state.items.find(item => item.id === id)).filter((item): item is Anime => Boolean(item));
      const targets = selected.flatMap(item => {
        const shikimoriId = getKitsuShikimoriId(item);
        return shikimoriId ? [{ itemId: item.id, shikimoriId, malId: normalizeKitsuMalId(item.malId) }] : [];
      });
      if (!targets.length) return json({
        error: "no_shikimori_targets",
        message: "Для выбранных записей не найден явный Shikimori ID. Импорт баннера пропущен.",
      }, 400);

      const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
      const failedIds: string[] = [];
      const bannersById = new Map<string, string>();
      let notFound = 0;
      let noMalId = 0;
      let unchanged = 0;
      let retryAfterMs = 0;
      let rateLimited = false;
      let paused = false;
      let errorMessage = "";

      // Shikimori IDs and MyAnimeList IDs are different namespaces. Resolve
      // missing MAL IDs through Shikimori's GraphQL field instead of assuming
      // that the catalogue ID can be used as Kitsu's externalId.
      const unresolved = targets.filter(target => !target.malId);
      if (unresolved.length) {
        try {
          const shikimoriIds = Array.from(new Set(unresolved.map(target => target.shikimoriId)));
          const records = await fetchGraphQL(
            "query { animes(ids: " + JSON.stringify(shikimoriIds.join(",")) + ", limit: 50) { id malId } }",
          );
          const resolved = new Map(records.map(record => [String(record.id), normalizeKitsuMalId(record.malId)]));
          for (const target of unresolved) target.malId = resolved.get(target.shikimoriId) ?? null;
        } catch (error) {
          const failure = error as { retryable?: boolean; retryAfterMs?: number };
          if (failure.retryable) {
            retryAfterMs = failure.retryAfterMs ?? 5000;
            paused = true;
            errorMessage = error instanceof Error ? error.message : "Shikimori временно недоступен.";
            failedIds.push(...targets.map(target => target.itemId));
            return json({
              isAdmin: true, requested: ids.length, eligible: targets.length, fetched: 0,
              notFound: 0, noMalId: 0, errors: targets.length, unchanged: 0,
              failedIds, retryAfterMs, rateLimited: retryAfterMs >= 30000, paused, errorMessage,
              message: "Shikimori ID resolution paused.",
            });
          }
          throw error;
        }
      }

      for (const target of targets) {
        if (!target.malId) noMalId += 1;
      }

      // Kitsu is called serially. Mapping and detail requests share one pacing
      // gate; Retry-After is respected and every network call has a hard timeout.
      const MIN_KITSU_INTERVAL_MS = 1100;
      let lastKitsuRequestAt = 0;
      const requestKitsu = async (url: string): Promise<Response> => {
        const wait = MIN_KITSU_INTERVAL_MS - (Date.now() - lastKitsuRequestAt);
        if (lastKitsuRequestAt && wait > 0) await sleep(wait);
        lastKitsuRequestAt = Date.now();
        return fetch(url, {
          headers: { Accept: "application/vnd.api+json", "User-Agent": "Yubera/0.3.132 (anime catalogue banners)" },
          signal: AbortSignal.timeout(7000),
        });
      };
      const requestKitsuWithRetry = async (url: string): Promise<Response> => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          let response: Response;
          try {
            response = await requestKitsu(url);
          } catch {
            if (attempt < 2) {
              await sleep(1000 * (attempt + 1));
              continue;
            }
            const failure = new Error("Kitsu временно недоступен: ошибка соединения.") as Error & { retryable?: boolean; retryAfterMs?: number };
            failure.retryable = true;
            failure.retryAfterMs = 5000;
            throw failure;
          }
          if (response.status === 404) return response;
          if ([408, 425, 429, 500, 502, 503, 504].includes(response.status) || response.status === 403) {
            const delay = retryAfterMilliseconds(response.headers.get("Retry-After")) ?? (response.status === 403 || response.status === 429 ? 60000 : 1000 * (attempt + 1));
            if (attempt < 2 && delay <= 8000) {
              await sleep(delay);
              continue;
            }
            const failure = new Error("Kitsu вернул HTTP " + response.status + ".") as Error & { retryable?: boolean; retryAfterMs?: number; rateLimited?: boolean };
            failure.retryable = true;
            failure.retryAfterMs = delay;
            failure.rateLimited = response.status === 403 || response.status === 429;
            throw failure;
          }
          if (!response.ok) throw new Error("Kitsu вернул HTTP " + response.status + ".");
          return response;
        }
        const failure = new Error("Kitsu временно недоступен.") as Error & { retryable?: boolean; retryAfterMs?: number };
        failure.retryable = true;
        failure.retryAfterMs = 5000;
        throw failure;
      };
      const fetchBanner = async (malId: string) => {
        const mappingResponse = await requestKitsuWithRetry(buildKitsuMappingUrl(malId));
        if (mappingResponse.status === 404) return null;
        let mappingPayload: KitsuMappingPayload;
        try {
          mappingPayload = await mappingResponse.json() as KitsuMappingPayload;
        } catch {
          const failure = new Error("Kitsu вернул некорректный JSON сопоставления.") as Error & { retryable?: boolean; retryAfterMs?: number };
          failure.retryable = true;
          failure.retryAfterMs = 3000;
          throw failure;
        }
        const includedBanner = extractKitsuBanner(mappingPayload, malId);
        if (includedBanner) return includedBanner;
        const kitsuId = extractKitsuMappingId(mappingPayload, malId);
        if (!kitsuId) return null;
        const detailResponse = await requestKitsuWithRetry(
          "https://kitsu.io/api/edge/anime/" + encodeURIComponent(kitsuId) + "?fields[anime]=coverImage",
        );
        if (detailResponse.status === 404) return null;
        let detail: KitsuAnimePayload;
        try {
          detail = await detailResponse.json() as KitsuAnimePayload;
        } catch {
          const failure = new Error("Kitsu вернул некорректный JSON изображения.") as Error & { retryable?: boolean; retryAfterMs?: number };
          failure.retryable = true;
          failure.retryAfterMs = 3000;
          throw failure;
        }
        return extractKitsuBannerFromAnime(detail, kitsuId);
      };

      for (let index = 0; index < targets.length; index += 1) {
        const target = targets[index]!;
        if (!target.malId) continue;
        try {
          const result = await fetchBanner(target.malId);
          if (!result) {
            notFound += 1;
            continue;
          }
          bannersById.set(target.itemId, result.bannerUrl);
        } catch (error) {
          errorMessage = error instanceof Error ? error.message : "Неизвестная ошибка Kitsu.";
          failedIds.push(target.itemId);
          const failure = error as { retryable?: boolean; retryAfterMs?: number; rateLimited?: boolean };
          if (failure.retryAfterMs) retryAfterMs = Math.max(retryAfterMs, failure.retryAfterMs);
          if (failure.retryable) {
            paused = true;
            rateLimited = Boolean(failure.rateLimited);
            failedIds.push(...targets.slice(index + 1).filter(item => item.malId).map(item => item.itemId));
            break;
          }
        }
      }

      // Re-read before writing. Persist resolved MAL IDs independently from
      // banner results, and merge only these fields so concurrent metadata
      // edits and poster refreshes are never overwritten.
      const latest = await readAdminCatalogState(true);
      const latestById = new Map(latest.items.map(item => [item.id, item]));
      const updates: Anime[] = [];
      let fetched = 0;
      for (const target of targets) {
        const currentItem = latestById.get(target.itemId);
        if (!currentItem) {
          notFound += 1;
          continue;
        }
        const malId = target.malId;
        const bannerUrl = bannersById.get(target.itemId);
        const alreadySameBanner = Boolean(bannerUrl && currentItem.bannerUrl === bannerUrl && currentItem.bannerSource === "kitsu");
        if (alreadySameBanner) unchanged += 1;
        if (bannerUrl && !alreadySameBanner) fetched += 1;
        const nextItem = {
          ...currentItem,
          ...(malId && currentItem.malId !== malId ? { malId } : {}),
          ...(bannerUrl && !alreadySameBanner ? { bannerUrl, bannerSource: "kitsu" as const } : {}),
        };
        if ((malId && currentItem.malId !== malId) || (bannerUrl && !alreadySameBanner)) updates.push(nextItem);
      }
      if (updates.length) {
        for (let offset = 0; offset < updates.length; offset += 100) {
          await submitCatalogMutation({ type: "upsert", items: updates.slice(offset, offset + 100) });
        }
      }
      await audit(db, "catalog.banner.kitsu", paused || failedIds.length ? "partial" : "success", {
        requested: ids.length, eligible: targets.length, fetched, notFound, noMalId,
        errors: failedIds.length, unchanged, failedIds: failedIds.slice(0, 100), retryAfterMs, errorMessage,
      }, actor);
      return json({
        isAdmin: true, requested: ids.length, eligible: targets.length, fetched, notFound, noMalId,
        errors: failedIds.length, unchanged, failedIds: Array.from(new Set(failedIds)),
        retryAfterMs, rateLimited, paused, errorMessage, message: "Kitsu banners processed.",
      });
    }
    if (action === "repair") {
      const ids = normalizeAdminCatalogIds(body.ids);
      if (!ids.length) return json({error:"no_valid_ids"},400);
      const source = await fetchByIds(ids);
      const currentById = new Map(state.items.map((item)=>[item.id,item]));
      const updates = source.map(mapAnime).map((fresh)=>{const old=currentById.get(fresh.id);return old?{...old,...fresh,bannerUrl:old.bannerUrl&&old.bannerUrl!==old.posterUrl?old.bannerUrl:fresh.bannerUrl}:fresh;});
      for(let offset=0;offset<updates.length;offset+=100) await submitCatalogMutation({type:"upsert",items:updates.slice(offset,offset+100)});
      const after=await readAdminCatalogState(true); const s=stats(after.items);
      await audit(db,"catalog.repair","success",{requested:ids.length,repaired:updates.length},actor);
      return json({isAdmin:true,repaired:updates.length,notFound:ids.length-source.length,stillIncomplete:updates.filter((item)=>!item.posterUrl||!item.description||!item.year).length,quality:[],qualitySummary:s});
    }
    if (action === "refresh_section_metadata") {
      const section = body.statusFilter === "ongoing" ? "Онгоинг" : body.statusFilter === "announcements" ? "Анонс" : null;
      if (!section) return json({error:"invalid_section"},400);
      const ids = state.items.filter((item)=>item.status===section).map((item)=>item.id);
      let updated=0;
      for(let offset=0;offset<ids.length;offset+=METADATA_LOOKUP_BATCH_SIZE){
        const batch=ids.slice(offset,offset+METADATA_LOOKUP_BATCH_SIZE); const fresh=await fetchByIds(batch);
        const byId=new Map(fresh.map((item)=>[String(item.id),item]));
        const changes=batch.map((id)=>{const old=state.items.find((item)=>item.id===id);const source=byId.get(id);if(!old||!source)return null;const mapped=mapAnime(source);return {...old,status:mapped.status,episodes:mapped.episodes,nextEpisodeAt:mapped.nextEpisodeAt,episodesAired:mapped.episodesAired};}).filter((item):item is Anime=>Boolean(item));
        if(changes.length){await submitCatalogMutation({type:"upsert",items:changes});updated+=changes.length;}
        if(offset+METADATA_LOOKUP_BATCH_SIZE<ids.length) await new Promise((resolve)=>setTimeout(resolve,REQUEST_DELAY_MS));
      }
      return json({isAdmin:true,section:body.statusFilter,total:ids.length,updated,message:"Обновлены статус, дата следующей серии и количество серий."});
    }
    if (action === "reset_metadata_refresh") {
      const reset:Record<string,string>={metadata_refresh_cursor:"0",metadata_refresh_state:"metadata",metadata_refresh_auto_enabled:"0"};
      const clearKeys:string[]=[];
      for(const anime of state.items) if(!state.screenshots[anime.id]?.length){reset["screenshot_attempts:"+anime.id]="0";clearKeys.push("screenshot_checked_at:"+anime.id,"screenshot_last_error:"+anime.id);}
      const entries=Object.entries(reset);
      for(let offset=0;offset<entries.length;offset+=100) await saveMetadata(Object.fromEntries(entries.slice(offset,offset+100)));
      for(let offset=0;offset<clearKeys.length;offset+=100) await saveMetadata({},clearKeys.slice(offset,offset+100));
      return json({isAdmin:true,autoEnabled:false,phase:"metadata",offset:0,total:state.items.length,stats:stats(state.items),message:"Прогресс обновления метаданных и скриншотов сброшен."});
    }
    if (action === "auto_start") return json({isAdmin:true,autoEnabled:false,error:"automatic_metadata_refresh_disabled"},410);
    if (action === "auto_stop") return json({isAdmin:true,autoEnabled:false,phase:"idle"});
    if (action === "refresh_metadata") {
      const cursor=Math.max(0,Number(state.metadata.metadata_refresh_cursor??0)||0);
      const page=state.items.slice(cursor,cursor+40);
      const now=Date.now();
      const candidates=page.filter((item)=>{
        const needsMetadata=!item.posterUrl||!item.description||!item.year||item.rating==null;
        const attempts=Number(state.metadata["screenshot_attempts:"+item.id]??0);
        const checked=Date.parse(state.metadata["screenshot_checked_at:"+item.id]??"");
        const needsScreenshots=!state.screenshots[item.id]?.length&&attempts<3&&(!Number.isFinite(checked)||checked<now-24*60*60*1000);
        return needsMetadata||needsScreenshots;
      });
      const source=candidates.length?await fetchByIds(candidates.map((item)=>item.id),true):[];
      const byId=new Map(source.map((item)=>[String(item.id),item]));
      const mutations:import("@/data/catalog-r2.shared").CatalogMutation[]=[];
      const updates:Anime[]=[];
      const meta:Record<string,string>={metadata_refresh_cursor:String(Math.min(state.items.length,cursor+page.length)),metadata_refresh_state:cursor+page.length>=state.items.length?"done":"metadata"};
      let screenshotsSaved=0;
      for(const old of candidates){
        const fresh=byId.get(old.id);
        if(!fresh){
          meta["screenshot_attempts:"+old.id]=String(Number(state.metadata["screenshot_attempts:"+old.id]??0)+1);
          meta["screenshot_checked_at:"+old.id]=new Date(now).toISOString();
          meta["screenshot_last_error:"+old.id]="Shikimori не вернул запись";
          continue;
        }
        const mapped=mapAnime(fresh);
        if(!old.posterUrl||!old.description||!old.year||old.rating==null)updates.push({...old,...mapped,bannerUrl:old.bannerUrl&&old.bannerUrl!==old.posterUrl?old.bannerUrl:mapped.bannerUrl});
        if(!state.screenshots[old.id]?.length){
          const shots=mapAdminCatalogScreenshots(fresh);
          meta["screenshot_attempts:"+old.id]=String(shots.length?0:Number(state.metadata["screenshot_attempts:"+old.id]??0)+1);
          meta["screenshot_checked_at:"+old.id]=new Date(now).toISOString();
          if(shots.length){
            mutations.push({type:"screenshots",animeId:old.id,items:shots.map((shot,position)=>({originalUrl:shot.original,previewUrl:shot.preview,position}))});
            screenshotsSaved+=shots.length;
            meta["screenshot_last_error:"+old.id]="";
          }else meta["screenshot_last_error:"+old.id]="Источник не вернул кадров";
        }
      }
      if(updates.length)mutations.unshift({type:"upsert",items:updates.slice(0,100)});
      mutations.push({type:"metadata",values:meta});
      await submitCatalogMutation({type:"batch",mutations});
      const after=await readAdminCatalogState(true);
      const screenshotFailures=Object.keys(after.metadata).filter((key)=>key.startsWith("screenshot_last_error:")&&Boolean(after.metadata[key])).length;
      const screenshotRetries=Object.keys(after.metadata).filter((key)=>key.startsWith("screenshot_attempts:")&&Number(after.metadata[key])>0&&Number(after.metadata[key])<3).length;
      const nextOffset=Math.min(state.items.length,cursor+page.length);
      const done=nextOffset>=state.items.length;
      return json({isAdmin:true,phase:done?"done":"metadata",processed:page.length,offset:nextOffset,metadataOffset:nextOffset,screenshotOffset:nextOffset,updated:updates.length,screenshotsSaved,screenshotFailures,screenshotRetries,total:state.items.length,done});
    }
    if (action === "maintenance") return json({isAdmin:true,maintenance:{ok:true,catalogRecords:state.items.length,qualitySummary:stats(state.items),checkedAt:new Date().toISOString()}});
    return json({error:"invalid_action"},400);
  } catch (error) {
    console.error("[YUME][ADMIN_CATALOG_IMPORT] Operation failed.",error);
    return json({error:"admin_operation_failed",message:error instanceof Error?error.message:"Unknown administrative operation error."},503);
  }
}

function freshTitlePairs(items: Anime[], ids: string[]): [string,string][] {
  return ids.map((id)=>[id,items.find((item)=>item.id===id)?.title ?? id]);
}
