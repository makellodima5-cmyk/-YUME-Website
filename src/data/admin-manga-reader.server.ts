import { env as cloudflareEnv } from "cloudflare:workers";
import { readMangaCatalogState } from "@/data/manga-catalog.server";
import type { MangaImportRecord, MangaProvider } from "@/data/manga-catalog.shared";
import { hasAdminPasswordSession, isAdminPasswordConfigured } from "@/lib/admin-password.server";
import { hasTelegramAdminIdentity } from "@/data/admin-password.server";
import { enforceRateLimit } from "@/lib/rate-limit";

type Environment = Record<string, unknown> & { KODIK_RATE_LIMITER?: unknown; YUME_ADMIN_PASSWORD?: string; YUME_AUTH_SESSION_SECRET?: string };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
type Chapter = { id: string; label: string; number: string; volume: string | null; branchId?: string; pages?: number; publishedAt?: string | null };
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
  const env = environment();
  return await hasTelegramAdminIdentity(request) && isAdminPasswordConfigured(env) && await hasAdminPasswordSession(request, env);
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
  return items.find(item => item.id === id) ?? null;
}
function imageUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (!(host === "uploads.mangadex.org" || host.endsWith(".mangadex.network") || host === "mangadex.network" ||
      host === "mangalib.me" || host.endsWith(".mangalib.me") || host === "lib.social" || host.endsWith(".lib.social") ||
      host === "imglib.info" || host.endsWith(".imglib.info") || host === "img3.cdnlibs.org" || host === "img3.mixlib.me" || host === "img3.cdnrulib.link")) return null;
    return url.toString();
  } catch { return null; }
}
function parseMangaLibChapters(payload: unknown): Chapter[] {
  return rows(payload).flatMap(value => {
    const row = object(value);
    const number = clean(row.number ?? row.chapter ?? row.chapter_number);
    if (!number || !/^[0-9]+(?:[.,][0-9]+)?$/.test(number)) return [];
    const volume = clean(row.volume ?? row.volume_number, 30) || null;
    const branches = Array.isArray(row.branches) ? row.branches : [row];
    return branches.flatMap(branchValue => {
      const branch = object(branchValue);
      const branchId = clean(branch.branch_id ?? branch.id ?? row.branch_id, 30);
      if (!/^\d{1,20}$/.test(branchId)) return [];
      const teams = Array.isArray(branch.teams) ? branch.teams.map(team => clean(object(team).name, 100)).filter(Boolean) : [];
      const title = [clean(row.name ?? row.title ?? row.chapter_name), ...teams].filter(Boolean).join(" · ");
      const id = [branchId, number, volume ?? ""].join(":");
      return [{ id, label: ["Глава " + number, title].filter(Boolean).join(" · "), number, volume, branchId, publishedAt: clean(branch.created_at ?? row.created_at) || null }];
    });
  }).sort((a, b) => Number(a.number.replace(",", ".")) - Number(b.number.replace(",", ".")) || a.label.localeCompare(b.label, "ru"));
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
  if (item.provider === "mangadex") {
    if (!/^[0-9a-f-]{36}$/i.test(chapterId)) throw new Error("Некорректная глава MangaDex.");
    const payload = object(await providerJson("https://api.mangadex.org/at-home/server/" + encodeURIComponent(chapterId)));
    const chapter = object(payload.chapter);
    const base = clean(payload.baseUrl, 300);
    const hash = clean(chapter.hash, 200);
    const files = Array.isArray(chapter.data) ? chapter.data : [];
    if (!/^https:\/\/[a-z0-9.-]+\.mangadex\.network$/i.test(base) && base !== "https://uploads.mangadex.org") throw new Error("Источник вернул недопустимый адрес изображений.");
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(hash)) throw new Error("Источник вернул некорректные данные главы.");
    return files.slice(0, 1000).flatMap(file => {
      const name = clean(file, 300);
      return /^[A-Za-z0-9._-]{1,300}$/.test(name) ? [base + "/data/" + encodeURIComponent(hash) + "/" + encodeURIComponent(name)] : [];
    });
  }
  return [];
}

export async function handleAdminMangaReader(request: Request): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
  const limiter = await enforceRateLimit(environment().KODIK_RATE_LIMITER, request, "admin-manga-reader");
  if (limiter === "limited") return json({ error: "Слишком много запросов. Повтори через минуту." }, 429);
  if (limiter !== "allowed") return json({ error: "Ограничитель запросов временно недоступен." }, 503);
  if (!sameOrigin(request)) return json({ error: "cross_origin_request" }, 403);
  if (!await authorized(request)) return json({ isAdmin: false, error: "admin_password_required" }, 403);
  try {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const id = url.searchParams.get("id") ?? "";
    const state = await readMangaCatalogState();
    const item = itemFromState(id, state.items);
    if (!item) return json({ error: "manga_not_found" }, 404);
    if (action === "chapters") {
      const chapters = await chaptersFor(item);
      return json({ isAdmin: true, manga: { id: item.id, title: item.title, coverUrl: item.coverUrl, provider: item.provider, sourceUrl: item.sourceUrl }, chapters });
    }
    if (action === "pages") {
      const chapterId = url.searchParams.get("chapterId") ?? "";
      if (chapterId.length < 1 || chapterId.length > 120) return json({ error: "invalid_chapter" }, 400);
      const pages = await pagesFor(item, chapterId);
      if (!pages.length) return json({ error: "chapter_pages_unavailable" }, 502);
      return json({ isAdmin: true, pages });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    console.error("[YUBERA][ADMIN_MANGA_READER] Request failed.", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    return json({ error: error instanceof Error ? error.message.slice(0, 240) : "manga_reader_failed" }, 502);
  }
}
