import { env as cloudflareEnv } from "cloudflare:workers";
import { readMangaCatalogState } from "@/data/manga-catalog.server";
import { readCatalogState } from "@/data/catalog-r2.server";
import { applyMangaManualMetadata, findAnimeForManga, findRelatedManga, type MangaImportRecord, type MangaProvider, type MangaRelatedRecord } from "@/data/manga-catalog.shared";
import { hasTelegramAdminIdentity } from "@/data/admin-password.server";
import { enforceRateLimit } from "@/lib/rate-limit";

type Environment = Record<string, unknown> & { KODIK_RATE_LIMITER?: unknown; YUME_AUTH_SESSION_SECRET?: string };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
type Chapter = { id: string; label: string; number: string; volume: string | null; branchId?: string; pages?: number; publishedAt?: string | null };

// Provider feeds are shared public metadata. Keep bounded isolate-local caches;
// public chapter/page/image responses expose short-lived browser cache headers.
const CHAPTER_CACHE_TTL_MS = 10 * 60 * 1000;
const CHAPTER_STALE_MAX_MS = 6 * 60 * 60 * 1000;
const PAGE_LIST_CACHE_TTL_MS = 10 * 60 * 1000;
const chapterCache = new Map<string, { value: Chapter[]; fetchedAt: number }>();
const pageListCache = new Map<string, { value: string[]; fetchedAt: number }>();

function cacheKey(item: MangaImportRecord, suffix: string): string {
  return [item.id, item.sourceUpdatedAt ?? item.importedAt ?? "", suffix].join(":");
}
function trimCache<T>(cache: Map<string, T>, maxEntries = 100): void {
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
function cachedChapterCount(item: MangaImportRecord): number {
  const cached = chapterCache.get(cacheKey(item, "chapters"));
  return cached && Date.now() - cached.fetchedAt <= CHAPTER_STALE_MAX_MS
    ? cached.value.length
    : item.chapterCount;
}
async function cachedChaptersFor(item: MangaImportRecord): Promise<Chapter[]> {
  const key = cacheKey(item, "chapters");
  const cached = chapterCache.get(key);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < CHAPTER_CACHE_TTL_MS) return cached.value;
  try {
    const value = await chaptersFor(item);
    chapterCache.set(key, { value, fetchedAt: Date.now() });
    trimCache(chapterCache);
    return value;
  } catch (error) {
    const fallback = chapterCache.get(key);
    if (fallback && Date.now() - fallback.fetchedAt <= CHAPTER_STALE_MAX_MS) return fallback.value;
    throw error;
  }
}

async function cachedPagesFor(item: MangaImportRecord, chapterId: string): Promise<string[]> {
  const key = cacheKey(item, "pages:" + chapterId);
  const cached = pageListCache.get(key);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < PAGE_LIST_CACHE_TTL_MS) return cached.value;
  try {
    const value = await pagesFor(item, chapterId);
    pageListCache.set(key, { value, fetchedAt: Date.now() });
    trimCache(pageListCache);
    return value;
  } catch (error) {
    const fallback = pageListCache.get(key);
    if (fallback && Date.now() - fallback.fetchedAt <= CHAPTER_STALE_MAX_MS) return fallback.value;
    throw error;
  }
}

function environment(): Environment {
  try { return cloudflareEnv as unknown as Environment; }
  catch { return ((globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__ ?? {}) as Environment; }
}
function json(value: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...extraHeaders } });
}
function sameOrigin(request: Request): boolean {
  const expected = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (origin !== null) { try { return new URL(origin).origin === expected; } catch { return false; } }
  const referer = request.headers.get("referer");
  if (referer !== null) { try { return new URL(referer).origin === expected; } catch { return false; } }
  return request.headers.get("sec-fetch-site") === "same-origin";
}
async function authorized(request: Request): Promise<boolean> {
  return hasTelegramAdminIdentity(request);
}
async function providerJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (admin manga reader)", ...headers }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(12000) });
  if (!response.ok || response.status >= 300 || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Источник временно не отвечает (HTTP " + response.status + ").");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 3_000_000) { await reader.cancel().catch(() => undefined); throw new Error("Ответ источника слишком большой."); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  return JSON.parse(raw) as unknown;
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function rows(value: unknown): unknown[] {
  const root = object(value);
  if (Array.isArray(value)) return value;
  if (Array.isArray(root.data)) return root.data;
  const data = object(root.data);
  for (const key of ["items", "list", "results", "content"]) if (Array.isArray(data[key])) return data[key] as unknown[];
  for (const key of ["items", "list", "results", "content", "chapters"]) if (Array.isArray(root[key])) return root[key] as unknown[];
  return [];
}
function clean(value: unknown, max = 180): string {
  return typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "";
}
function slugFromSource(item: MangaImportRecord): string | null {
  try {
    const url = new URL(item.sourceUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    const mangaIndex = segments.lastIndexOf("manga");
    const slug = item.provider === "mangalib" ? segments[mangaIndex >= 0 ? mangaIndex + 1 : segments.length - 1] ?? "" : "";
    return /^[A-Za-z0-9_-]{1,180}$/.test(slug) ? slug : null;
  } catch { return null; }
}
function itemFromState(id: string, items: MangaImportRecord[]): MangaImportRecord | null {
  if (!/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
  const item = items.find(item => item.id === id) ?? null;
  return item ? applyMangaManualMetadata(item) : null;
}
function imageUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (!(host === "uploads.mangadex.org" || host.endsWith(".mangadex.network") || host === "mangadex.network" ||
      host === "mangalib.me" || host.endsWith(".mangalib.me") || host === "lib.social" || host.endsWith(".lib.social") ||
      host === "imglib.info" || host.endsWith(".imglib.info") || host === "img3.cdnlibs.org" || host === "img3.mixlib.me" || host === "img3.cdnrulib.link" || host.endsWith(".remanga.org") || host === "remanga.org" || host.endsWith(".comick.pictures"))) return null;
    return url.toString();
  } catch { return null; }
}

function remangaDir(item: MangaImportRecord): string | null {
  try {
    const segments = new URL(item.sourceUrl).pathname.split("/").filter(Boolean);
    const index = segments.lastIndexOf("manga");
    const dir = segments[index >= 0 ? index + 1 : segments.length - 1] ?? "";
    return /^[A-Za-z0-9_-]{1,180}$/.test(dir) ? dir : null;
  } catch { return null; }
}
function parseComickChapters(payload: unknown): Chapter[] {
  return rows(payload).flatMap(value => {
    const row = object(value), id = clean(row.hid ?? row.id, 100);
    const number = clean(row.chap ?? row.chapter ?? row.number, 40);
    const language = clean(row.lang ?? row.language, 12).toLowerCase();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || !number || (language && language !== "ru")) return [];
    const volume = clean(row.vol ?? row.volume, 30) || null;
    const group = Array.isArray(row.group_name) ? row.group_name.map(value => clean(value, 80)).filter(Boolean).join(", ") : "";
    const title = [clean(row.title, 160), group].filter(Boolean).join(" · ");
    return [{ id, label: ["Глава " + number, title].filter(Boolean).join(" · "), number, volume, publishedAt: clean(row.created_at ?? row.updated_at) || null }];
  }).sort((a,b) => {
    const an=Number(a.number.replace(",", ".")), bn=Number(b.number.replace(",", "."));
    return (Number.isFinite(an)?an:0)-(Number.isFinite(bn)?bn:0) || a.label.localeCompare(b.label,"ru");
  });
}
function parseReMangaChapters(payload: unknown): Chapter[] {
  return rows(payload).flatMap(value => {
    const row = object(value), id = clean(row.id ?? row.chapter_id, 30);
    const number = clean(row.chapter ?? row.number ?? row.index, 40);
    if (!/^\d{1,20}$/.test(id) || !number) return [];
    const volume = clean(row.tome ?? row.volume, 30) || null;
    const title = clean(row.name ?? row.title, 140);
    return [{ id, label: ["Глава " + number, title].filter(Boolean).join(" · "), number, volume, publishedAt: clean(row.uploaded ?? row.created_at) || null }];
  }).sort((a,b) => {
    const an=Number(a.number.replace(",", ".")), bn=Number(b.number.replace(",", "."));
    return (Number.isFinite(an)?an:0)-(Number.isFinite(bn)?bn:0) || a.label.localeCompare(b.label,"ru");
  });
}
async function reMangaChapters(item: MangaImportRecord): Promise<Chapter[]> {
  const dir = remangaDir(item);
  if (!dir) throw new Error("Не удалось определить адрес тайтла ReManga.");
  const titlePayload = object(await providerJson("https://api.remanga.org/api/titles/" + encodeURIComponent(dir) + "/", { Origin:"https://remanga.org", Referer:"https://remanga.org/" }));
  const detail = object(titlePayload.content ?? titlePayload.data ?? titlePayload);
  const branches = Array.isArray(detail.branches) ? detail.branches.map(object) : [];
  if (!branches.length) throw new Error("ReManga не вернул ветки перевода.");
  const all: Chapter[] = [];
  for (const branch of branches.slice(0, 20)) {
    const branchId = clean(branch.id ?? branch.branch_id, 30);
    if (!/^\d{1,20}$/.test(branchId)) continue;
    const lang = clean(branch.language ?? branch.lang ?? branch.language_code, 12).toLowerCase();
    if (lang && lang !== "ru" && lang !== "rus") continue;
    for (let page=1; page<=20; page++) {
      const url = new URL("https://api.remanga.org/api/titles/chapters/");
      url.searchParams.set("branch_id", branchId);
      url.searchParams.set("ordering", "chapter");
      url.searchParams.set("count", "100");
      url.searchParams.set("page", String(page));
      url.searchParams.set("user_data", "1");
      const payload = await providerJson(url.toString(), { Origin:"https://remanga.org", Referer:"https://remanga.org/" });
      const chunk = parseReMangaChapters(payload);
      all.push(...chunk);
      if (chunk.length < 100) break;
    }
  }
  const unique = new Map(all.map(chapter => [chapter.id, chapter]));
  return [...unique.values()].sort((a,b) => {
    const an=Number(a.number.replace(",", ".")), bn=Number(b.number.replace(",", "."));
    return (Number.isFinite(an)?an:0)-(Number.isFinite(bn)?bn:0) || a.label.localeCompare(b.label,"ru");
  });
}
async function reMangaPages(chapterId: string): Promise<string[]> {
  if (!/^\d{1,20}$/.test(chapterId)) throw new Error("Некорректная глава ReManga.");
  const endpoints = [
    "https://api.remanga.org/api/v2/titles/chapters/" + encodeURIComponent(chapterId) + "/",
    "https://api.remanga.org/api/titles/chapters/" + encodeURIComponent(chapterId) + "/",
  ];
  let lastError: unknown = null;
  for (const endpoint of endpoints) {
    try {
      const payload = object(await providerJson(endpoint, { Origin:"https://remanga.org", Referer:"https://remanga.org/" }));
      const data = object(payload.content ?? payload.data ?? payload);
      const values = Array.isArray(data.pages) ? data.pages : Array.isArray(data.images) ? data.images :
        Array.isArray(payload.pages) ? payload.pages : Array.isArray(payload.images) ? payload.images : [];
      const urls = values.flatMap(value => {
        if (typeof value === "string") {
          const candidate = value.startsWith("//") ? "https:" + value : value.startsWith("/") ? new URL(value, "https://remanga.org").toString() : value;
          return imageUrl(candidate) ? [candidate] : [];
        }
        const row = object(value), raw = clean(row.link ?? row.url ?? row.image_url ?? row.image ?? row.src, 2048);
        const candidate = raw.startsWith("//") ? "https:" + raw : raw.startsWith("/") ? new URL(raw, "https://remanga.org").toString() : raw;
        return candidate && imageUrl(candidate) ? [candidate] : [];
      }).slice(0,1000);
      if (urls.length) return urls;
    } catch (error) { lastError = error; }
  }
  throw lastError instanceof Error ? lastError : new Error("ReManga не вернул страницы главы.");
}
async function mangaDexPages(chapterId: string): Promise<string[]> {
  if (!/^[0-9a-f-]{36}$/i.test(chapterId)) throw new Error("Некорректная глава MangaDex.");
  const payload = object(await providerJson("https://api.mangadex.org/at-home/server/" + encodeURIComponent(chapterId)));
  const chapter = object(payload.chapter);
  const base = clean(payload.baseUrl, 300);
  const hash = clean(chapter.hash, 200);
  const files = Array.isArray(chapter.dataSaver) && chapter.dataSaver.length ? chapter.dataSaver : Array.isArray(chapter.data) ? chapter.data : [];
  if (!/^https:\/\/[a-z0-9.-]+\.mangadex\.network$/i.test(base) && base !== "https://uploads.mangadex.org") throw new Error("Источник вернул недопустимый адрес изображений.");
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(hash)) throw new Error("Источник вернул некорректные данные главы.");
  return files.slice(0, 1000).flatMap(file => {
    const name = clean(file, 300);
    return /^[A-Za-z0-9._-]{1,300}$/.test(name) ? [base + "/data-saver/" + encodeURIComponent(hash) + "/" + encodeURIComponent(name)] : [];
  });
}
async function comickPages(chapterId: string): Promise<string[]> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(chapterId)) throw new Error("Некорректная глава Comick.");
  const payload = object(await providerJson("https://api.comick.dev/chapter/" + encodeURIComponent(chapterId), { Referer:"https://comick.dev/" }));
  const chapter = object(payload.chapter);
  const values = Array.isArray(chapter.md_images) ? chapter.md_images : [];
  const urls = values.flatMap(value => {
    if (typeof value === "string") return imageUrl(value) ? [value] : [];
    const row = object(value), direct = clean(row.url ?? row.link, 2048);
    if (direct && imageUrl(direct)) return [direct];
    const key = clean(row.b2key ?? row.path, 500);
    const candidate = key ? "https://meo.comick.pictures/" + key.replace(/^\/+/, "") : "";
    return candidate && imageUrl(candidate) ? [candidate] : [];
  }).slice(0,1000);
  if (urls.length) return urls;
  const mangaDexChapterId = clean(chapter.mdid ?? object(payload.data).mdid, 80);
  if (/^[0-9a-f-]{36}$/i.test(mangaDexChapterId)) return mangaDexPages(mangaDexChapterId);
  throw new Error("Comick не вернул страницы главы или связанный MangaDex ID.");
}
async function signImageSource(source: string): Promise<string> {
  const secret = environment().YUME_AUTH_SESSION_SECRET ?? "";
  if (secret.length < 32) throw new Error("Секрет сервера не настроен.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("yubera-manga-image:v1:" + source)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function verifyImageSource(source: string, signature: string): Promise<boolean> {
  if (!imageUrl(source) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = await signImageSource(source);
  let difference = expected.length ^ signature.length;
  for (let index=0; index<Math.max(expected.length,signature.length); index++) difference |= (expected.charCodeAt(index) || 0) ^ (signature.charCodeAt(index) || 0);
  return difference === 0;
}

function parseMangaLibChapters(payload: unknown): Chapter[] {
  const chapters = rows(payload).flatMap(value => {
    const row = object(value);
    const number = clean(row.number ?? row.chapter ?? row.chapter_number);
    if (!number || !/^[0-9]+(?:[.,][0-9]+)?$/.test(number)) return [];
    const volume = clean(row.volume ?? row.volume_number, 30) || null;
    // MangaLib exposes translation branches as separate rows. They are editions
    // of the same chapter, not additional chapters; keep one stable default branch
    // so the reader's progress denominator matches the catalogue chapter count.
    const branchValue = Array.isArray(row.branches) ? row.branches[0] : row;
    const branch = object(branchValue);
    const branchId = clean(branch.branch_id ?? branch.id ?? row.branch_id, 30);
    if (!/^\d{1,20}$/.test(branchId)) return [];
    const teams = Array.isArray(branch.teams) ? branch.teams.map(team => clean(object(team).name, 100)).filter(Boolean) : [];
    const title = [clean(row.name ?? row.title ?? row.chapter_name), ...teams].filter(Boolean).join(" · ");
    const id = [branchId, number, volume ?? ""].join(":");
    return [{ id, label: ["Глава " + number, title].filter(Boolean).join(" · "), number, volume, branchId, publishedAt: clean(branch.created_at ?? row.created_at) || null }];
  });
  const unique = new Map<string, typeof chapters[number]>();
  for (const chapter of chapters) {
    const key = chapter.number.replace(",", ".") + ":" + (chapter.volume ?? "");
    if (!unique.has(key)) unique.set(key, chapter);
  }
  return [...unique.values()].sort((a, b) => Number(a.number.replace(",", ".")) - Number(b.number.replace(",", ".")) || a.label.localeCompare(b.label, "ru"));
}
async function mangaLibPages(item: MangaImportRecord, chapterId: string): Promise<string[]> {
  const slug = slugFromSource(item);
  if (!slug) throw new Error("Не удалось определить адрес тайтла MangaLib.");
  const [branchId, number, volume] = chapterId.split(":");
  if (!/^\d{1,20}$/.test(branchId ?? "") || !/^[0-9]+(?:[.,][0-9]+)?$/.test(number ?? "")) throw new Error("Некорректная глава.");
  const headers = { Referer: "https://mangalib.me/", Origin: "https://mangalib.me", "Site-Id": "1" };
  const url = new URL("https://api.cdnlibs.org/api/manga/" + encodeURIComponent(slug) + "/chapter");
  url.searchParams.set("branch_id", branchId!);
  url.searchParams.set("number", number!);
  if (volume) url.searchParams.set("volume", volume);
  const payload = object(await providerJson(url.toString(), headers));
  const data = object(payload.data);
  const pageValues = Array.isArray(data.pages) ? data.pages : Array.isArray(payload.pages) ? payload.pages : [];
  const constants = object(await providerJson("https://api.cdnlibs.org/api/constants?fields[]=imageServers", headers));
  const constantsData = object(constants.data);
  const servers = Array.isArray(constantsData.imageServers) ? constantsData.imageServers : [];
  const selectedServer = servers.map(object).find(server => {
    const ids = Array.isArray(server.site_ids) ? server.site_ids : [];
    return (server.id === "compress" || server.id === "download") && ids.includes(1) && typeof server.url === "string";
  });
  const serverUrl = clean(selectedServer?.url, 300);
  if (!serverUrl.startsWith("https://") || !["img3.cdnlibs.org", "img3.mixlib.me", "img3.cdnrulib.link"].includes(new URL(serverUrl).hostname.toLowerCase())) {
    throw new Error("Сервер изображений MangaLib временно недоступен.");
  }
  return pageValues.flatMap(value => {
    const row = object(value);
    const relative = clean(row.url ?? row.path, 2048);
    if (!relative) return [];
    try {
      const path = relative.startsWith("//") ? "/" + relative.slice(2) : relative;
      const candidate = new URL(path, serverUrl).toString();
      const valid = imageUrl(candidate);
      return valid ? [valid] : [];
    } catch { return []; }
  }).slice(0, 1000);
}
async function chaptersFor(item: MangaImportRecord): Promise<Chapter[]> {
  if (item.provider === "mangalib") {
    const slug = slugFromSource(item);
    if (!slug) throw new Error("Не удалось определить адрес тайтла MangaLib.");
    const payload = await providerJson("https://api.cdnlibs.org/api/manga/" + encodeURIComponent(slug) + "/chapters", { Referer: "https://mangalib.me/", Origin: "https://mangalib.me", "Site-Id": "1" });
    return parseMangaLibChapters(payload);
  }
  if (item.provider === "remanga") return reMangaChapters(item);
  if (item.provider === "comick") {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(item.externalId)) throw new Error("Некорректный ID тайтла Comick.");
    const all: Chapter[] = [];
    for (let page=1; page<=20; page++) {
      const url = new URL("https://api.comick.dev/comic/" + encodeURIComponent(item.externalId) + "/chapters");
      url.searchParams.set("lang", "ru");
      url.searchParams.set("chap-order", "1");
      url.searchParams.set("limit", "300");
      url.searchParams.set("page", String(page));
      const chunk = parseComickChapters(await providerJson(url.toString(), { Referer:"https://comick.dev/" }));
      all.push(...chunk);
      if (chunk.length < 300) break;
    }
    const unique = new Map(all.map(chapter => [chapter.id, chapter]));
    return [...unique.values()].sort((a,b) => {
      const an=Number(a.number.replace(",", ".")), bn=Number(b.number.replace(",", "."));
      return (Number.isFinite(an)?an:0)-(Number.isFinite(bn)?bn:0) || a.label.localeCompare(b.label,"ru");
    });
  }
  if (item.provider === "mangadex") {
    const url = new URL("https://api.mangadex.org/manga/" + encodeURIComponent(item.externalId) + "/feed");
    url.searchParams.append("translatedLanguage[]", "ru");
    url.searchParams.set("limit", "500");
    url.searchParams.set("order[chapter]", "asc");
    url.searchParams.append("contentRating[]", "safe");
    url.searchParams.append("contentRating[]", "suggestive");
    const payload = await providerJson(url.toString());
    return rows(payload).flatMap(value => {
      const row = object(value), attr = object(row.attributes);
      const id = clean(row.id, 80), number = clean(attr.chapter);
      if (!/^[0-9a-f-]{36}$/i.test(id) || !number) return [];
      const volume = clean(attr.volume, 30) || null;
      const title = clean(attr.title);
      return [{ id, label: ["Глава " + number, title].filter(Boolean).join(" · "), number, volume, pages: Number(attr.pages) || undefined, publishedAt: clean(attr.publishAt) || null }];
    });
  }
  throw new Error("Чтение через этот источник пока не поддерживается. Открой оригинал на сайте источника.");
}
async function pagesFor(item: MangaImportRecord, chapterId: string): Promise<string[]> {
  if (item.provider === "mangalib") return mangaLibPages(item, chapterId);
  if (item.provider === "remanga") return reMangaPages(chapterId);
  if (item.provider === "comick") return comickPages(chapterId);
  if (item.provider === "mangadex") return mangaDexPages(chapterId);
  return [];
}

function publicMangaRecord(item: MangaImportRecord) {
  const visible = applyMangaManualMetadata(item);
  delete visible.manualMetadata;
  delete visible.manualAnimeIds;
  return visible;
}

export async function getPublicMangaDetail(id: string, includeRelated = true) {
  const state = await readMangaCatalogState();
  const item = itemFromState(id, state.items);
  if (!item) return null;
  let chapterCount = item.chapterCount;
  if (includeRelated) {
    try {
      const liveChapters = await cachedChaptersFor(item);
      if (liveChapters.length > 0) chapterCount = liveChapters.length;
    } catch {
      // Preserve the last imported count when the provider is temporarily unavailable.
    }
  }
  let animeMatches: ReturnType<typeof findAnimeForManga> = [];
  if (includeRelated) {
    try {
      const animeState = await readCatalogState();
      animeMatches = findAnimeForManga(item, animeState.items);
    } catch {
      // Public manga metadata remains available if the anime catalogue is unavailable.
    }
  }
  const relatedRecord = (record: MangaImportRecord): MangaRelatedRecord => {
    const visible = applyMangaManualMetadata(record);
    return {
      id: visible.id,
      title: visible.title,
      alternativeTitles: visible.alternativeTitles,
      kind: visible.kind,
      genres: visible.genres,
      sourceRating: visible.sourceRating,
      coverUrl: visible.coverUrl,
      status: visible.status,
    };
  };
  const relatedManga = includeRelated ? findRelatedManga(relatedRecord(item), state.items.map(relatedRecord)) : [];
  return { manga: { ...publicMangaRecord(item), chapterCount }, animeMatches, relatedManga };
}
export async function handleAdminMangaReader(request: Request, allowPublicReadOnly = false): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
  const requestedAction = new URL(request.url).searchParams.get("action");
  if (requestedAction !== "image") {
    const limiter = await enforceRateLimit(environment().KODIK_RATE_LIMITER, request, "admin-manga-reader");
    if (limiter === "limited") return json({ error: "Слишком много запросов. Повтори через минуту." }, 429);
    if (limiter !== "allowed") return json({ error: "Ограничитель запросов временно недоступен." }, 503);
  }
  if (!sameOrigin(request)) return json({ error: "cross_origin_request" }, 403);
  if (!allowPublicReadOnly && !await authorized(request)) return json({ isAdmin: false, error: "admin_required" }, 403);
  try {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    if (action === "image") {
      const source = url.searchParams.get("source") ?? "";
      const signature = url.searchParams.get("sig") ?? "";
      if (source.length > 2048 || !await verifyImageSource(source, signature)) return json({ error: "invalid_image_source" }, 403);
      const initialHost = new URL(source).hostname.toLowerCase();
      const referer = initialHost.includes("mangalib") || initialHost.includes("cdnlibs") || initialHost.includes("cdnrulib") ? "https://mangalib.me/"
        : initialHost.endsWith(".remanga.org") || initialHost === "remanga.org" ? "https://remanga.org/"
        : initialHost.endsWith(".comick.pictures") ? "https://comick.dev/" : "https://mangadex.org/";
      let target = source;
      let response: Response | null = null;
      for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
        response = await fetch(target, { headers: { Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8", Referer: referer }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(20000) });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (!location || redirectCount === 3) return json({ error: "image_redirect_unavailable" }, 502);
        target = new URL(location, target).toString();
        if (!imageUrl(target)) return json({ error: "image_redirect_blocked" }, 502);
      }
      if (!response) return json({ error: "image_source_unavailable" }, 502);
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]);
      const maxImageBytes = 15_000_000;
      const contentLength = Number(response.headers.get("content-length"));
      if (!response.ok || !allowedImageTypes.has(contentType) || !response.body ||
          (Number.isFinite(contentLength) && contentLength > maxImageBytes)) {
        await response.body?.cancel().catch(() => undefined);
        return json({ error: contentLength > maxImageBytes ? "image_too_large" : "image_source_unavailable", status: response.status }, 502);
      }

      // Stream image bytes to the browser instead of buffering the complete page
      // in Worker memory. Keep the hard size limit even when the origin omits
      // Content-Length or sends a misleading value.
      let streamedBytes = 0;
      const limitedBody = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          streamedBytes += chunk.byteLength;
          if (streamedBytes > maxImageBytes) {
            controller.error(new Error("Manga image exceeds the size limit."));
            return;
          }
          controller.enqueue(chunk);
        },
      }));
      return new Response(limitedBody, { status: 200, headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      } });
    }
    const id = url.searchParams.get("id") ?? "";
    const state = await readMangaCatalogState();
    const item = itemFromState(id, state.items);
    if (!item) return json({ error: "manga_not_found" }, 404);
    if (action === "info") {
      let chapterCount = item.chapterCount;
      try {
        const liveChapters = await cachedChaptersFor(item);
        if (liveChapters.length > 0) chapterCount = liveChapters.length;
      } catch {
        // Keep the last imported count if the provider chapter feed is temporarily unavailable.
      }
      let animeMatches: ReturnType<typeof findAnimeForManga> = [];
      try {
        const animeState = await readCatalogState();
        animeMatches = findAnimeForManga(item, animeState.items);
      } catch {
        // Manga details remain readable if the anime catalogue is temporarily unavailable.
      }
      const relatedRecord = (record: MangaImportRecord): MangaRelatedRecord => {
        const visible = applyMangaManualMetadata(record);
        return { id: visible.id, title: visible.title, alternativeTitles: visible.alternativeTitles, kind: visible.kind, genres: visible.genres, sourceRating: visible.sourceRating, coverUrl: visible.coverUrl, status: visible.status };
      };
      const relatedManga = findRelatedManga(relatedRecord(item), state.items.map(relatedRecord));
      return json({ manga: { ...publicMangaRecord(item), chapterCount }, animeMatches, relatedManga });
    }
    if (action === "chapters") {
      const chapters = await cachedChaptersFor(item);
      const response = json({ manga: { id: item.id, title: item.title, coverUrl: item.coverUrl, provider: item.provider, sourceUrl: item.sourceUrl }, chapters });
      response.headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      return response;
    }
    if (action === "pages") {
      const chapterId = url.searchParams.get("chapterId") ?? "";
      if (chapterId.length < 1 || chapterId.length > 120) return json({ error: "invalid_chapter" }, 400);
      const pages = await cachedPagesFor(item, chapterId);
      if (!pages.length) return json({ error: "chapter_pages_unavailable" }, 502);
      const signedPages = await Promise.all(pages.map(async source => "/api/manga-reader?action=image&id=" + encodeURIComponent(item.id) + "&source=" + encodeURIComponent(source) + "&sig=" + await signImageSource(source)));
      const response = json({ pages: signedPages });
      response.headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      return response;
    }
    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    console.error("[YUBERA][ADMIN_MANGA_READER] Request failed.", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    return json({ error: error instanceof Error ? error.message.slice(0, 240) : "manga_reader_failed" }, 502);
  }
}
