import { createFileRoute } from "@tanstack/react-router";
import { readShikimoriSharedCache, writeShikimoriSharedCache } from "@/data/shikimori-kv-cache.server";
import type { YuberaNewsArticle, YuberaNewsArticleDetails } from "@/data/news-types";
import { fetchLinkedAnimeTrailer } from "@/data/shikimori-trailer.shared";

type ShikimoriTopic = {
  id: number;
  topic_title: string;
  body?: string | null;
  html_body?: string | null;
  html_footer?: string | null;
  created_at: string;
  comments_count?: number | null;
  user?: { nickname?: string | null; avatar?: string | null; image?: { x160?: string | null; x80?: string | null; x48?: string | null } | null } | null;
  linked_id?: number | null;
  linked_type?: string | null;
  linked?: {
    id?: number | null;
    name?: string | null;
    russian?: string | null;
    image?: { original?: string | null; preview?: string | null; x96?: string | null; x48?: string | null } | null;
  } | null;
};


type NewsResponse = { articles: YuberaNewsArticle[]; source: "Shikimori"; limited: true; updatedAt: string };

const CACHE_KEY = "news:forum:page-1:limit-30:v2";
const CACHE_TTL_MS = 10 * 60 * 1000;
const ARTICLE_CACHE_TTL_MS = 60 * 60 * 1000;
const ARTICLE_CACHE_VERSION = "v3";
const UPSTREAM_TIMEOUT_MS = 8000;
const SUMMARY_LIMIT = 520;

function plainText(value: string | null | undefined, limit = SUMMARY_LIMIT): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function classify(title: string, summary: string): YuberaNewsArticle["category"] {
  const value = (title + " " + summary).toLocaleLowerCase("ru-RU");
  if (["интервью", "interview"].some((word) => value.includes(word))) return "INTERVIEWS";
  if (["второй сезон", "новый сезон", "продолжение", "season 2", "new season", "sequel", "сезон 2"].some((word) => value.includes(word))) return "NEW_SEASONS";
  if (["анонс", "тизер", "трейлер", "announcement", "announced", "trailer", "teaser"].some((word) => value.includes(word))) return "ANNOUNCEMENTS";
  if (["фестивал", "победител", "выстав", "преми", "наград", "конвент", "festival", "award", "convention", "event"].some((word) => value.includes(word))) return "EVENTS";
  return "INDUSTRY";
}

function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim().startsWith("//") ? "https:" + value.trim() : value.trim(), "https://shikimori.io");
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function youtubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim().startsWith("//") ? "https:" + value.trim() : value.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    else if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      if (url.pathname === "/watch") id = url.searchParams.get("v") ?? "";
      else id = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname)?.[1] ?? "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}



function extractNewsImages(html: string): Array<{ url: string; alt: string }> {
  const images: Array<{ url: string; alt: string }> = [];
  const seen = new Set<string>();
  const add = (rawUrl: string | undefined, alt = "", requireImagePath = false) => {
    const url = safeHttpUrl(rawUrl);
    if (!url || seen.has(url)) return;
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "img.youtube.com" || parsed.hostname === "i.ytimg.com") return;
      if (requireImagePath && !/\.(?:avif|gif|jpe?g|png|webp)$/i.test(parsed.pathname)) return;
    } catch { return; }
    seen.add(url);
    images.push({ url, alt: alt.slice(0, 240) });
  };
  // Shikimori's full-size image is the anchor URL; video preview links are deliberately excluded.
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>[\s\S]{0,1200}?<img\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*>/gi)) add(match[1], "", true);
  for (const match of html.matchAll(/<img\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*>/gi)) add(match[1]);
  return images.slice(0, 20);
}

function trailerFromUrl(raw: string): { url: string; embedUrl: string | null; platform: string } | null {
  const safe = safeHttpUrl(raw);
  if (!safe) return null;
  try {
    const url = new URL(safe);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const youtubeId = youtubeVideoId(safe);
    if (youtubeId) return { url: safe, embedUrl: "https://www.youtube-nocookie.com/embed/" + youtubeId + "?rel=0", platform: "YouTube" };
    if (["rutube.ru", "www.rutube.ru"].includes(host)) {
      const id = /\/(?:video|play\/embed)\/([a-f0-9]{16,})/i.exec(url.pathname)?.[1];
      if (id) return { url: safe, embedUrl: "https://rutube.ru/play/embed/" + id, platform: "Rutube" };
    }
    if (["vk.com", "m.vk.com", "vkvideo.ru"].includes(host)) {
      if (url.pathname === "/video_ext.php") return { url: safe, embedUrl: safe, platform: "VK" };
      const z = url.searchParams.get("z") ?? "";
      const reference = /video(-?\d+_\d+)/.exec(z)?.[1] ?? /\/video(-?\d+_\d+)/.exec(url.pathname)?.[1];
      if (reference) {
        const [ownerId, videoId] = reference.split("_");
        const hash = url.searchParams.get("hash");
        const embedUrl = "https://vk.com/video_ext.php?oid=" + ownerId + "&id=" + videoId + (hash ? "&hash=" + encodeURIComponent(hash) : "");
        return { url: safe, embedUrl, platform: "VK" };
      }
    }
    if (["x.com", "twitter.com", "mobile.twitter.com"].includes(host)) {
      const id = /\/status\/(\d+)/.exec(url.pathname)?.[1];
      if (id) return { url: safe, embedUrl: "https://platform.twitter.com/embed/Tweet.html?id=" + id, platform: "X" };
    }
    return { url: safe, embedUrl: null, platform: host };
  } catch { return null; }
}

function extractNewsTrailers(html: string): Array<{ url: string; embedUrl: string | null; platform: string }> {
  const candidates: string[] = [];
  for (const match of html.matchAll(/<(?:iframe|a)\b[^>]*(?:src|data-href|href)\s*=\s*["']([^"']+)["'][^>]*>/gi)) candidates.push(match[1]);
  for (const match of html.matchAll(/https?:\/\/[^\s"'<>]+/gi)) candidates.push(match[0]);
  const trailers = new Map<string, { url: string; embedUrl: string | null; platform: string }>();
  for (const candidate of candidates) {
    const trailer = trailerFromUrl(candidate.replace(/&amp;/gi, "&"));
    if (!trailer || trailer.platform === "shikimori.io" || trailer.platform.includes("img.youtube.com")) continue;
    if (!["YouTube", "Rutube", "VK", "X"].includes(trailer.platform)) continue;
    const key = trailer.embedUrl ?? trailer.url;
    if (!trailers.has(key)) trailers.set(key, trailer);
  }
  return Array.from(trailers.values()).slice(0, 8);
}

function extractYoutubeVideo(html: string): { id: string | null; embedded: boolean } {
  const iframeSources = Array.from(html.matchAll(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi), (match) => match[1]);
  const embeddedId = iframeSources.map(youtubeVideoId).find(Boolean) ?? null;
  if (embeddedId) return { id: embeddedId, embedded: true };
  const links = Array.from(html.matchAll(/(?:href|src)\s*=\s*["']([^"']*(?:youtube\.com|youtu\.be)[^"']*)["']/gi), (match) => match[1]);
  const bareLinks = Array.from(html.matchAll(/https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\/[^\s"'<>]+/gi), (match) => match[0]);
  const linkedId = [...links, ...bareLinks].map(youtubeVideoId).find(Boolean) ?? null;
  return { id: linkedId, embedded: false };
}

function mapTopic(topic: ShikimoriTopic): YuberaNewsArticle | null {
  if (!Number.isSafeInteger(topic.id) || topic.id <= 0 || !topic.topic_title?.trim()) return null;
  const title = topic.topic_title.trim().slice(0, 500);
  const summary = plainText(topic.body);
  const linkedId = Number(topic.linked_id ?? topic.linked?.id);
  return {
    id: topic.id,
    title,
    summary,
    createdAt: topic.created_at,
    authorName: (topic.user?.nickname ?? "").slice(0, 120),
    authorAvatarUrl: safeHttpUrl(topic.user?.image?.x80 ?? topic.user?.avatar ?? topic.user?.image?.x160 ?? topic.user?.image?.x48),
    commentsCount: typeof topic.comments_count === "number" && Number.isSafeInteger(topic.comments_count) && topic.comments_count > 0 ? topic.comments_count : 0,
    linkedTitle: (topic.linked?.russian || topic.linked?.name || "").trim() || null,
    linkedId: Number.isSafeInteger(linkedId) && linkedId > 0 ? linkedId : null,
    linkedType: topic.linked_type ?? null,
    linkedPosterUrl: safeHttpUrl(topic.linked?.image?.original ?? topic.linked?.image?.preview ?? topic.linked?.image?.x96 ?? topic.linked?.image?.x48),
    coverImageUrl: extractNewsImages(topic.html_footer ?? "").find((image) => image.url && !image.url.includes("/img.youtube.com/"))?.url ?? null,
    category: classify(title, summary),
    sourceUrl: `https://shikimori.io/forum/news/${topic.id}`,
    sourceName: "Shikimori",
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function fetchShikimoriTopic(id: number): Promise<ShikimoriTopic> {
  const response = await fetch(`https://shikimori.io/api/topics/${id}`, {
    headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (+https://yubera.app)" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Shikimori topic request failed with ${response.status}`);
  const topic = await response.json() as ShikimoriTopic;
  if (!topic || topic.id !== id || !topic.topic_title) throw new Error("Shikimori returned an invalid topic.");
  return topic;
}

async function loadNewsArticle(id: number): Promise<YuberaNewsArticleDetails> {
  const cacheKey = `news:article:${ARTICLE_CACHE_VERSION}:${id}`;
  const cached = await readShikimoriSharedCache<YuberaNewsArticleDetails>(cacheKey);
  if (cached) return cached;
  const topic = await fetchShikimoriTopic(id);
  const bodyHtml = typeof topic.html_body === "string" ? topic.html_body : "";
  const footerHtml = typeof topic.html_footer === "string" ? topic.html_footer : "";
  const bodyText = plainText(topic.body, 100000);
  const mediaHtml = bodyHtml + " " + footerHtml + " " + (topic.body ?? "");
  const video = extractYoutubeVideo(mediaHtml);
  const trailers = extractNewsTrailers(mediaHtml).filter((trailer) => !(video.embedded && trailer.platform === "YouTube" && trailer.embedUrl?.includes(video.id ?? "")));
  const mediaImages = extractNewsImages(bodyHtml + " " + footerHtml);
  const linkedId = Number(topic.linked_id ?? topic.linked?.id);
  const hasLinkedAnime = Number.isSafeInteger(linkedId) && linkedId > 0 && (topic.linked_type ?? "").toLowerCase() === "anime";
  const linkedAnimeTrailer = !trailers.length && !video.embedded && hasLinkedAnime ? await fetchLinkedAnimeTrailer(linkedId) : null;
  if (linkedAnimeTrailer) {
    const trailer = trailerFromUrl(linkedAnimeTrailer);
    if (trailer) trailers.push(trailer);
  }
  const trailerUrl = trailers.find((trailer) => trailer.embedUrl)?.embedUrl ?? (video.id && !video.embedded ? "https://www.youtube-nocookie.com/embed/" + video.id + "?rel=0" : null);
  const detail: YuberaNewsArticleDetails = {
    id,
    bodyHtml,
    bodyText,
    footerHtml,
    youtubeVideoId: video.id,
    youtubeEmbedInBody: video.embedded,
    trailerEmbedUrl: trailerUrl,
    trailers,
    mediaImages,
  };
  await writeShikimoriSharedCache(cacheKey, detail, ARTICLE_CACHE_TTL_MS);
  return detail;
}

async function loadNews(): Promise<NewsResponse> {
  const cached = await readShikimoriSharedCache<NewsResponse>(CACHE_KEY);
  if (cached?.articles?.length) return cached;

  const endpoint = new URL("https://shikimori.io/api/topics");
  endpoint.searchParams.set("forum", "news");
  endpoint.searchParams.set("type", "Topics::NewsTopic");
  endpoint.searchParams.set("page", "1");
  endpoint.searchParams.set("limit", "30");

  const response = await fetch(endpoint, {
    headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (+https://yubera.app)" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Shikimori news request failed with ${response.status}`);
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new Error("Shikimori returned an invalid news response.");

  const articles = payload
    .map((topic) => mapTopic(topic as ShikimoriTopic))
    .filter((article): article is YuberaNewsArticle => article !== null)
    .filter((article, index, list) => list.findIndex((item) => item.id === article.id) === index);
  const result: NewsResponse = {
    articles,
    source: "Shikimori",
    limited: true,
    updatedAt: new Date().toISOString(),
  };
  if (articles.length) await writeShikimoriSharedCache(CACHE_KEY, result, CACHE_TTL_MS);
  return result;
}

async function handleNews(request: Request): Promise<Response> {
  const idValue = new URL(request.url).searchParams.get("id");
  if (idValue !== null) {
    if (!/^\d{1,12}$/.test(idValue)) return json({ error: "invalid_news_id" }, 400);
    const id = Number(idValue);
    try {
      return json(await loadNewsArticle(id));
    } catch {
      const stale = await readShikimoriSharedCache<YuberaNewsArticleDetails>(`news:article:${ARTICLE_CACHE_VERSION}:${id}`);
      if (stale) return json(stale);
      return json({ error: "news_article_temporarily_unavailable" }, 503);
    }
  }

  try {
    return json(await loadNews());
  } catch {
    // A public news-feed outage should not leak upstream details or affect other
    // site routes. The short shared cache is preferred; no database writes occur.
    const stale = await readShikimoriSharedCache<NewsResponse>(CACHE_KEY);
    if (stale?.articles?.length) return json({ ...stale, stale: true });
    return json({
      articles: [],
      source: "Shikimori",
      limited: true,
      updatedAt: new Date().toISOString(),
      error: "news_temporarily_unavailable",
    }, 503);
  }
}

export const Route = createFileRoute("/api/news")({
  server: { handlers: { GET: ({ request }) => handleNews(request) } },
});
