import { env as cloudflareEnv } from "cloudflare:workers";
import { deleteMangaImport, readMangaCatalogState, saveMangaImport } from "@/data/manga-catalog.server";
import { applyMangaManualMetadata, countMangaLibChapters, normalizeMangaCoverUrl, normalizeMangaImportRecord, normalizeMangaStatus, type MangaImportRecord, type MangaKind, type MangaProvider, type MangaSearchItem } from "@/data/manga-catalog.shared";
import { readCatalogState } from "@/data/catalog-r2.server";
import { hasTelegramAdminIdentity } from "@/data/admin-password.server";
import { enforceRateLimit } from "@/lib/rate-limit";

type Environment = Record<string, unknown> & { ADMIN_PASSWORD_RATE_LIMITER?: unknown; KODIK_RATE_LIMITER?: unknown };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
function environment(): Environment {
  try { return cloudflareEnv as unknown as Environment; }
  catch { return ((globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__ ?? {}) as Environment; }
}
function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}
function sameOrigin(request: Request): boolean {
  const expected = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (origin !== null) { try { return new URL(origin).origin === expected; } catch { return false; } }
  const referer = request.headers.get("referer");
  if (referer !== null) { try { return new URL(referer).origin === expected; } catch { return false; } }
  return request.headers.get("sec-fetch-site") === "same-origin";
}
function text(value: unknown, max = 500): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function list(value: unknown, max = 20): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => typeof item === "string" ? text(item, 200) : item && typeof item === "object" ? text((item as Record<string, unknown>).name ?? (item as Record<string, unknown>).title, 200) : "").filter(Boolean))].slice(0, max);
}
function number(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 99999 ? parsed : null;
}
function kind(value: unknown): MangaKind {
  const normalized = String(value ?? "").toLowerCase();
  if (normalized.includes("manhwa") || normalized.includes("манхва") || normalized === "2" || normalized === "korean" || normalized === "kr" || normalized === "ko") return "manhwa";
  if (normalized.includes("manhua") || normalized.includes("маньхуа") || normalized === "3" || normalized === "chinese" || normalized === "cn" || normalized === "zh") return "manhua";
  if (normalized.includes("manga") || normalized.includes("манга") || normalized === "1" || normalized === "japanese" || normalized === "jp" || normalized === "ja") return "manga";
  if (normalized.includes("comic") || normalized.includes("комикс") || normalized === "4" || normalized === "5") return "comic";
  return "unknown";
}
async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  mapper: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workerCount = Math.min(values.length, Math.max(1, Math.floor(concurrency)));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= values.length) return;
      results[index] = await mapper(values[index]!);
    }
  }));
  return results;
}

function pickArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;
  if (Array.isArray(root.data)) return root.data;
  if (root.data && typeof root.data === "object") {
    const data = root.data as Record<string, unknown>;
    for (const key of ["items", "list", "results", "content"]) if (Array.isArray(data[key])) return data[key] as unknown[];
  }
  for (const key of ["items", "results", "content", "manga", "chapters"]) if (Array.isArray(root[key])) return root[key] as unknown[];
  return [];
}
async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (manga catalogue importer)", ...headers },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  // Provider APIs are fixed allowlisted destinations. Do not follow redirects:
  // a compromised provider endpoint must not turn this importer into an SSRF proxy.
  if (!response.ok || response.status >= 300) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("HTTP " + response.status);
  }

  const maxBytes = 2_500_000;
  const contentLength = Number(response.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Ответ источника превышает допустимый размер.");
  }
  if (!response.body) throw new Error("Источник вернул пустой ответ.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error("Ответ источника превышает допустимый размер.");
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }

  try { return JSON.parse(raw) as unknown; } catch { throw new Error("Источник вернул некорректный JSON."); }
}
function resultItem(provider: MangaProvider, externalId: string, input: {
  title: unknown; alternatives?: unknown; description?: unknown; cover?: unknown; year?: unknown; kind?: unknown;
  status?: unknown; genres?: unknown; authors?: unknown; age?: unknown; chapters?: unknown; latest?: unknown; url: string; updated?: unknown; rating?: unknown; ratingCount?: unknown; popularity?: unknown; popularityType?: MangaImportRecord["sourcePopularityType"]; latestAt?: unknown; addedAt?: unknown;
}): MangaSearchItem | null {
  const title = text(input.title, 300);
  const chapterCount = number(input.chapters) ?? 0;
  if (title.length < 2 || !externalId || chapterCount < 1) return null;
  const base: MangaImportRecord = {
    id: provider + ":" + externalId, provider, externalId, title,
    alternativeTitles: Array.isArray(input.alternatives) ? list(input.alternatives, 30) : [],
    description: text(input.description, 12000), coverUrl: normalizeMangaCoverUrl(input.cover, provider), year: number(input.year),
    kind: kind(input.kind), status: normalizeMangaStatus(input.status), genres: list(input.genres, 40),
    authors: list(input.authors, 30), ageRating: text(input.age, 50) || null, language: "ru",
    chapterCount, latestChapter: text(input.latest, 100) || null, sourceUrl: input.url,
    importedAt: "", sourceUpdatedAt: text(input.updated, 80) || null, sourceRating: input.rating == null ? null : Number(input.rating), sourceRatingCount: input.ratingCount == null ? null : number(input.ratingCount), sourcePopularity: input.popularity == null ? null : Number(input.popularity), sourcePopularityType: input.popularityType ?? null, latestChapterAt: text(input.latestAt, 80) || null, sourceAddedAt: text(input.addedAt, 80) || null,
  };
  const validated = normalizeMangaImportRecord(base);
  return validated ? { ...validated, imported: false } : null;
}
function providerError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 180) : "Неизвестная ошибка источника.";
}

async function searchMangaLib(query: string): Promise<MangaSearchItem[]> {
  const payload = await getJson("https://api.cdnlibs.org/api/manga?q=" + encodeURIComponent(query) + "&limit=10", {
    Referer: "https://mangalib.me/", Origin: "https://mangalib.me", "Site-Id": "1",
  });
  const rows = pickArray(payload);
  return (await mapWithConcurrency(rows.slice(0, 12), 4, async value => {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    const id = String(row.id ?? "");
    const slug = text(row.slug_url ?? row.slug ?? row.dir, 180);
    const externalId = /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : slug.split("--")[0] ?? "";
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(externalId)) return null;
    const cover = row.cover && typeof row.cover === "object" ? row.cover as Record<string, unknown> : {};
    const type = row.type && typeof row.type === "object" ? (row.type as Record<string, unknown>).label : row.type;
    const authors = list(row.authors ?? row.people ?? row.creators);
    const sourceSlug = slug || (id + "--" + String(row.slug ?? ""));
    let chapterCount = number(row.chapters_count ?? row.count_chapters ?? row.chapters) ?? 0;
    let latestChapter: string | null = text(row.last_chapter ?? row.last_chapter_number, 100) || null;
    if (sourceSlug) {
      try {
        const chapterPayload = await getJson("https://api.cdnlibs.org/api/manga/" + encodeURIComponent(sourceSlug) + "/chapters", {
          Referer: "https://mangalib.me/", Origin: "https://mangalib.me", "Site-Id": "1",
        });
        const chapterRows = pickArray(chapterPayload);
        // The search index counter can lag behind the reader feed. Count distinct
        // chapter/volume pairs just as the reader does, not translation branches.
        const liveChapterCount = countMangaLibChapters(chapterPayload);
        if (liveChapterCount > 0) chapterCount = liveChapterCount;
        const firstChapter = chapterRows[0] && typeof chapterRows[0] === "object" ? chapterRows[0] as Record<string, unknown> : null;
        latestChapter = latestChapter ?? (firstChapter ? text(firstChapter.chapter ?? firstChapter.number, 100) || null : null);
      } catch { /* Fall back to the search index when the chapter endpoint is temporarily unavailable. */ }
    }
    const mapped = resultItem("mangalib", externalId, {
      title: row.rus_name ?? row.name ?? row.title, alternatives: [row.eng_name, row.name, row.slug],
      description: row.description, cover: cover.default ?? cover.thumbnail ?? cover.medium ?? row.cover_url,
      year: row.issue_year ?? row.year, kind: type, status: row.status,
      genres: row.genres, authors, age: row.age_limit, chapters: chapterCount,
      latest: latestChapter, url: "https://mangalib.me/" + sourceSlug,
      updated: row.updated_at,
    });
    return mapped;
  })).filter((item): item is MangaSearchItem => Boolean(item));
}

async function searchReManga(query: string): Promise<MangaSearchItem[]> {
  const payload = await getJson("https://api.remanga.org/api/search/?query=" + encodeURIComponent(query) + "&count=12&page=1&field=titles", {
    Origin: "https://remanga.org", Referer: "https://remanga.org/", "Accept-Language": "ru,en;q=0.8",
  });
  const rows = pickArray(payload);
  const candidates = rows.slice(0, 10);
  return (await mapWithConcurrency(candidates, 4, async value => {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    const id = String(row.id ?? "");
    const dir = text(row.dir, 180);
    if (!/^\d{1,20}$/.test(id) || !/^[A-Za-z0-9_-]{1,180}$/.test(dir)) return null;
    let detail: Record<string, unknown> = row;
    try {
      const response = await getJson("https://api.remanga.org/api/titles/" + encodeURIComponent(dir) + "/", { Origin: "https://remanga.org", Referer: "https://remanga.org/" });
      if (response && typeof response === "object") {
        const content = (response as Record<string, unknown>).content;
        if (content && typeof content === "object") detail = content as Record<string, unknown>;
      }
    } catch { /* Search result still provides a useful count and title. */ }
    const branches = Array.isArray(detail.branches) ? detail.branches as Record<string, unknown>[] : [];
    const chapterCount = branches.reduce((sum, branch) => sum + (number(branch.count_chapters) ?? 0), 0) || number(detail.count_chapters) || 0;
    const cover = detail.cover && typeof detail.cover === "object" ? detail.cover as Record<string, unknown> : {};
    const type = detail.type && typeof detail.type === "object" ? (detail.type as Record<string, unknown>).id : detail.type;
    return resultItem("remanga", id, {
      title: detail.rus_name ?? detail.main_name ?? row.rus_name ?? row.main_name,
      alternatives: [detail.en_name, detail.secondary_name, detail.main_name],
      description: detail.description, cover: cover.high ?? cover.mid ?? cover.low,
      year: detail.issue_year, kind: type, status: detail.status && typeof detail.status === "object" ? (detail.status as Record<string, unknown>).name : detail.status,
      genres: detail.genres, authors: detail.creators && typeof detail.creators === "object" ? Object.values(detail.creators as Record<string, unknown>).flatMap(value => list(value)) : [],
      age: detail.age_limit, chapters: chapterCount, latest: null,
      url: "https://remanga.org/manga/" + dir, updated: detail.uploaded,
    });
  })).filter((item): item is MangaSearchItem => Boolean(item));
}

async function searchMangaDex(query: string): Promise<MangaSearchItem[]> {
  const url = new URL("https://api.mangadex.org/manga");
  url.searchParams.set("title", query);
  url.searchParams.set("limit", "10");
  url.searchParams.set("order[relevance]", "desc");
  url.searchParams.append("includes[]", "cover_art");
  url.searchParams.append("contentRating[]", "safe");
  url.searchParams.append("contentRating[]", "suggestive");
  const payload = await getJson(url.toString());
  const rows = pickArray(payload);
  return (await mapWithConcurrency(rows.slice(0, 10), 4, async value => {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    const id = text(row.id, 100);
    const attributes = row.attributes && typeof row.attributes === "object" ? row.attributes as Record<string, unknown> : {};
    const relationships = Array.isArray(row.relationships) ? row.relationships as Record<string, unknown>[] : [];
    const coverRel = relationships.find(rel => rel.type === "cover_art");
    const coverAttr = coverRel?.attributes && typeof coverRel.attributes === "object" ? coverRel.attributes as Record<string, unknown> : {};
    const fileName = text(coverAttr.fileName, 200);
    const titles = attributes.title && typeof attributes.title === "object" ? Object.values(attributes.title as Record<string, unknown>) : [];
    const alt = Array.isArray(attributes.altTitles) ? (attributes.altTitles as Record<string, unknown>[]).flatMap(obj => Object.values(obj)) : [];
    const feedUrl = new URL("https://api.mangadex.org/manga/" + encodeURIComponent(id) + "/feed");
    feedUrl.searchParams.append("translatedLanguage[]", "ru");
    feedUrl.searchParams.set("limit", "1");
    feedUrl.searchParams.set("order[chapter]", "desc");
    let chapters = 0;
    let latestChapterAt: string | null = null;
    try {
      const feed = await getJson(feedUrl.toString());
      if (feed && typeof feed === "object") {
        const feedRoot = feed as Record<string, unknown>;
        chapters = number(feedRoot.total) ?? 0;
        const latestRow = Array.isArray(feedRoot.data) ? feedRoot.data[0] as Record<string, unknown> | undefined : undefined;
        const latestAttributes = latestRow?.attributes && typeof latestRow.attributes === "object" ? latestRow.attributes as Record<string, unknown> : {};
        latestChapterAt = text(latestAttributes.publishAt ?? latestAttributes.readableAt ?? latestAttributes.createdAt, 80) || null;
      }
    } catch { return null; }
    let sourceRating: number | null = null, sourcePopularity: number | null = null;
    try {
      const stats = await getJson("https://api.mangadex.org/statistics/manga/" + encodeURIComponent(id));
      const statsRoot = stats && typeof stats === "object" ? stats as Record<string, unknown> : {};
      const statistics = statsRoot.statistics && typeof statsRoot.statistics === "object" ? (statsRoot.statistics as Record<string, unknown>)[id] as Record<string, unknown> | undefined : undefined;
      const rating = statistics?.rating && typeof statistics.rating === "object" ? statistics.rating as Record<string, unknown> : {};
      sourceRating = Number.isFinite(Number(rating.bayesian)) ? Number(rating.bayesian) : Number.isFinite(Number(rating.average)) ? Number(rating.average) : null;
      sourcePopularity = number(statistics?.follows);
    } catch { /* MangaDex metadata remains usable if statistics are rate-limited. */ }
    if (!chapters) return null;
    const cover = fileName ? "https://uploads.mangadex.org/covers/" + encodeURIComponent(id) + "/" + encodeURIComponent(fileName) + ".256.jpg" : null;
    const attributesStatus = attributes.status;
    return resultItem("mangadex", id, {
      title: attributes.title && typeof attributes.title === "object" ? (attributes.title as Record<string, unknown>).ru ?? titles[0] : titles[0],
      alternatives: alt, description: attributes.description && typeof attributes.description === "object" ? (attributes.description as Record<string, unknown>).ru : "",
      cover, year: attributes.year, kind: attributes.originalLanguage ?? "manga", status: attributesStatus,
      genres: Array.isArray(attributes.tags) ? (attributes.tags as Record<string, unknown>[]).flatMap(tag => {
        const tagAttributes = tag.attributes && typeof tag.attributes === "object" ? tag.attributes as Record<string, unknown> : {};
        return tagAttributes.name && typeof tagAttributes.name === "object" ? Object.values(tagAttributes.name as Record<string, unknown>).slice(0, 1) : [];
      }) : [],
      authors: relationships.filter(rel => rel.type === "author" || rel.type === "artist").flatMap(rel => {
        const a = rel.attributes && typeof rel.attributes === "object" ? rel.attributes as Record<string, unknown> : {};
        return [a.name];
      }),
      age: attributes.contentRating, chapters, latest: null, url: "https://mangadex.org/title/" + id,
      updated: attributes.updatedAt,
    });
  })).filter((item): item is MangaSearchItem => Boolean(item));
}

async function searchComick(query: string): Promise<MangaSearchItem[]> {
  const payload = await getJson("https://api.comick.dev/v1.0/search/?q=" + encodeURIComponent(query) + "&limit=10");
  const rows = pickArray(payload);
  return (await mapWithConcurrency(rows.slice(0, 10), 4, async value => {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    const hid = text(row.hid ?? row.id, 100);
    const slug = text(row.slug, 180);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(hid) || !/^[A-Za-z0-9_-]{1,180}$/.test(slug)) return null;
    const chapterPayload = await getJson("https://api.comick.dev/comic/" + encodeURIComponent(hid) + "/chapters?lang=ru&chap-order=1&limit=300&page=1");
    const chapters = chapterPayload && typeof chapterPayload === "object" && Array.isArray((chapterPayload as Record<string, unknown>).chapters)
      ? (chapterPayload as Record<string, unknown>).chapters as unknown[] : [];
    const ruChapters = chapters.filter(chapter => chapter && typeof chapter === "object" &&
      String((chapter as Record<string, unknown>).lang ?? (chapter as Record<string, unknown>).language ?? "").toLowerCase() === "ru");
    if (!ruChapters.length) return null;
    const coverValue = row.md_covers ?? row.cover_url ?? row.thumbnail;
    const cover = Array.isArray(coverValue) ? (() => {
      const first = coverValue[0] as Record<string, unknown> | undefined;
      return first ? "https://meo.comick.pictures/" + text(first.b2key ?? first.url, 300) : null;
    })() : coverValue;
    const latest = text(row.last_chapter ?? row.lastChapter, 100);
    return resultItem("comick", hid, {
      title: row.title ?? row.name, alternatives: row.alt_titles ?? row.altTitles,
      description: row.desc ?? row.description, cover, year: row.year, kind: row.hentai ? "manga" : row.country,
      status: row.status, genres: row.genres, authors: row.authors, age: row.content_rating,
      chapters: ruChapters.length || row.chapter_count, latest, url: "https://comick.dev/comic/" + slug,
      updated: row.updated_at,
    });
  })).filter((item): item is MangaSearchItem => Boolean(item));
}

type SearchResponse = { provider: MangaProvider; items: MangaSearchItem[]; error: string | null };
async function searchProvider(provider: MangaProvider, query: string): Promise<SearchResponse> {
  try {
    const items = provider === "mangalib" ? await searchMangaLib(query)
      : provider === "remanga" ? await searchReManga(query)
      : provider === "comick" ? await searchComick(query)
      : await searchMangaDex(query);
    return { provider, items, error: null };
  } catch (error) {
    return { provider, items: [], error: providerError(error) };
  }
}

function publicMangaRecord(item: MangaImportRecord) {
  const visible = applyMangaManualMetadata(item);
  delete visible.manualMetadata;
  delete visible.manualAnimeIds;
  return visible;
}

export async function handleAdminMangaImport(request: Request, allowPublicRead = false): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (request.method === "POST" || allowPublicRead) {
    // Public catalogue reads are rate-limited and same-origin; writes remain
    // protected by the administrator identity check below.
    const scope = allowPublicRead && request.method === "GET" ? "manga-catalog-read" : "admin-manga-import";
    const limiter = await enforceRateLimit(environment().KODIK_RATE_LIMITER, request, scope);
    if (limiter === "limited") return json({ error: "Слишком много запросов. Повтори через минуту." }, 429);
    if (limiter !== "allowed") return json({ error: "Ограничитель запросов временно недоступен." }, 503);
    if (!sameOrigin(request)) return json({ error: "cross_origin_request" }, 403);
  }
  if ((!allowPublicRead || request.method !== "GET") && !await hasTelegramAdminIdentity(request)) return json({ isAdmin: false, error: "admin_required" }, 403);
  try {
    if (request.method === "GET") {
      const includeAnime = new URL(request.url).searchParams.get("includeAnime") === "1";
      if (allowPublicRead && includeAnime && !await hasTelegramAdminIdentity(request)) return json({ isAdmin: false, error: "admin_required" }, 403);
      const state = await readMangaCatalogState();
      const response: Record<string, unknown> = { ...(allowPublicRead ? {} : { isAdmin: true }), revision: state.revision, updatedAt: state.updatedAt, items: state.items.map(allowPublicRead ? publicMangaRecord : applyMangaManualMetadata) };
      if (includeAnime) {
        response.isAdmin = true;
        try {
          const animeState = await readCatalogState();
          response.animeOptions = animeState.items.map(({ id, title, englishTitle, original }) => ({ id, title, englishTitle, original }));
        } catch {
          response.animeOptions = [];
        }
      }
      const result = json(response);
      if (allowPublicRead && !includeAnime) result.headers.set("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
      return result;
    }
    const raw = await request.text();
    if (raw.length > 48_000) return json({ error: "request_too_large" }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return json({ error: "invalid_json" }, 400); }
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "search") {
      const query = text(body.query, 120);
      if (query.length < 2) return json({ error: "query_too_short" }, 400);
      const state = await readMangaCatalogState();
      const providers: MangaProvider[] = ["mangalib", "remanga", "comick", "mangadex"];
      const results = await mapWithConcurrency(providers, 2, provider => searchProvider(provider, query));
      const importedIds = new Set(state.items.map(item => item.id));
      return json({ isAdmin: true, query, providers: results.map(result => ({
        ...result, items: result.items.map(item => ({ ...item, imported: importedIds.has(item.id) })),
      })) });
    }
    if (action === "import") {
      const candidate = normalizeMangaImportRecord({ ...(body.item as Record<string, unknown>), importedAt: new Date().toISOString() });
      if (!candidate || candidate.language !== "ru" || candidate.chapterCount < 1) return json({ error: "invalid_manga_candidate" }, 400);
      const previous = (await readMangaCatalogState()).items.find(item => item.id === candidate.id);
      const state = await saveMangaImport({ ...candidate, manualMetadata: previous?.manualMetadata, manualAnimeIds: previous?.manualAnimeIds });
      return json({ isAdmin: true, imported: true, item: applyMangaManualMetadata({ ...candidate, manualMetadata: previous?.manualMetadata }), revision: state.revision, items: state.items.map(applyMangaManualMetadata) });
    }
    if (action === "update-metadata") {
      const mangaId = typeof body.id === "string" ? body.id : "";
      if (!/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(mangaId)) return json({ error: "invalid_manga_id" }, 400);
      const state = await readMangaCatalogState(), existing = state.items.find(item => item.id === mangaId);
      if (!existing) return json({ error: "manga_not_found" }, 404);
      const input = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata as Record<string, unknown> : {};
      const raw = (key:string,max:number) => typeof input[key] === "string" ? (input[key] as string).replace(/<[^>]*>/g," ").trim().slice(0,max) : "";
      const genres = list(typeof input.genres === "string" ? (input.genres as string).split(/[\n,;]+/) : input.genres,40);
      const year = input.year === "" || input.year == null ? null : number(input.year);
      const manualMetadata = { ...(raw("title",300)?{title:raw("title",300)}:{}), ...(raw("description",12000)?{description:raw("description",12000)}:{}), ...(genres.length?{genres}:{}), ...(raw("publisher",200)?{publisher:raw("publisher",200)}:{}), ...(raw("author",200)?{author:raw("author",200)}:{}), ...(raw("artist",200)?{artist:raw("artist",200)}:{}), ...(year!==null?{year}:{}), ...(raw("ageRating",50)?{ageRating:raw("ageRating",50)}:{}), ...(raw("extraInfo",4000)?{extraInfo:raw("extraInfo",4000)}:{}) };
      const animeIdsInput = Array.isArray(input.animeIds) ? input.animeIds.filter((value): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && value.trim() === value) : [];
      let manualAnimeIds: string[] = [];
      if (animeIdsInput.length) {
        const animeState = await readCatalogState();
        const availableAnimeIds = new Set(animeState.items.map(anime => anime.id));
        manualAnimeIds = [...new Set(animeIdsInput)].filter(animeId => availableAnimeIds.has(animeId)).slice(0,50);
      }
      const updated = normalizeMangaImportRecord({ ...existing, manualMetadata, manualAnimeIds: manualAnimeIds.length ? manualAnimeIds : undefined, importedAt: existing.importedAt });
      if (!updated) return json({ error: "invalid_manga_metadata" }, 400);
      const saved = await saveMangaImport(updated);
      return json({ isAdmin: true, updated: true, item: updated, revision: saved.revision, items: saved.items.map(applyMangaManualMetadata) });
    }
    if (action === "delete") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(id)) return json({ error: "invalid_manga_id" }, 400);
      const state = await deleteMangaImport(id);
      return json({ isAdmin: true, deleted: true, id, revision: state.revision, items: state.items.map(applyMangaManualMetadata) });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    console.error("[YUME][ADMIN_MANGA_IMPORT] Request failed.", error);
    return json({ error: error instanceof Error ? error.message.slice(0, 300) : "manga_import_failed" }, 502);
  }
}
