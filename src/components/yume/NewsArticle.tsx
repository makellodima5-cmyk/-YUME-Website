import { createElement, Fragment, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Bookmark, CalendarDays, Newspaper } from "lucide-react";
import type { Anime } from "@/data/anime";
import type { YuberaNewsArticle, YuberaNewsArticleDetails } from "@/data/news-types";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { PosterArt } from "./Poster";

const BOOKMARK_KEY = "yubera-news-bookmarks-v1";

function isBookmarked(id: number): boolean {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(BOOKMARK_KEY) ?? "[]");
    return Array.isArray(value) && value.includes(id);
  } catch { return false; }
}

function youtubeVideoId(value: string): string | null {
  try {
    const url = new URL(value, window.location.origin);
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

function safeExternalUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}


function safeVideoEmbedUrl(value: string): { url: string; platform: string } | null {
  const safe = safeExternalUrl(value);
  if (!safe) return null;
  try {
    const url = new URL(safe);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      const id = youtubeVideoId(safe);
      return id ? { url: "https://www.youtube-nocookie.com/embed/" + id + "?rel=0", platform: "YouTube" } : null;
    }
    if (host === "rutube.ru" && /^\/(?:play\/embed|video)\/[a-f0-9]{16,}/i.test(url.pathname)) {
      const id = /\/(?:play\/embed|video)\/([a-f0-9]{16,})/i.exec(url.pathname)?.[1];
      return id ? { url: "https://rutube.ru/play/embed/" + id, platform: "Rutube" } : null;
    }
    if (host === "vk.com" && url.pathname === "/video_ext.php") return { url: safe, platform: "VK" };
    if (host === "platform.twitter.com" && url.pathname === "/embed/Tweet.html" && /^\d+$/.test(url.searchParams.get("id") ?? "")) return { url: safe, platform: "X" };
    return null;
  } catch { return null; }
}


const DROP_TAGS = new Set(["SCRIPT", "STYLE", "OBJECT", "EMBED", "FORM", "SVG", "MATH", "NOSCRIPT", "TEMPLATE"]);
const ALLOWED_TAGS = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "BLOCKQUOTE", "UL", "OL", "LI", "H2", "H3", "H4", "A", "IMG", "IFRAME", "FIGURE", "FIGCAPTION", "HR", "DIV", "SPAN"]);

function renderSafeNewsNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const tag = element.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) return null;

  if (tag === "IMG") {
    const src = safeExternalUrl(element.getAttribute("src"));
    if (!src) return null;
    return createElement("img", {
      key,
      src,
      alt: element.getAttribute("alt")?.slice(0, 240) ?? "",
      loading: "lazy",
      decoding: "async",
      className: "my-5 h-auto max-h-[560px] w-full rounded-xl object-contain",
    });
  }

  if (tag === "IFRAME") {
    const embed = safeVideoEmbedUrl(element.getAttribute("src") ?? "");
    if (!embed) return null;
    return createElement("div", { key, className: "my-6 relative aspect-video overflow-hidden rounded-2xl border border-border bg-black" },
      createElement("iframe", {
        title: embed.platform + " video",
        src: embed.url,
        className: "absolute inset-0 h-full w-full",
        loading: "lazy",
        allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
        referrerPolicy: "strict-origin-when-cross-origin",
        allowFullScreen: true,
      }),
    );
  }

  const children = Array.from(element.childNodes).map((child, index) => renderSafeNewsNode(child, key + "-" + index));
  if (tag === "A") {
    const href = safeExternalUrl(element.getAttribute("href"));
    if (!href) return createElement(Fragment, { key }, ...children);
    return createElement("a", { key, href, target: "_blank", rel: "noopener noreferrer", className: "font-semibold text-primary underline underline-offset-4" }, ...children);
  }

  if (!ALLOWED_TAGS.has(tag)) return createElement(Fragment, { key }, ...children);
  const styles: Record<string, string> = {
    P: "my-3 leading-relaxed",
    H2: "mb-3 mt-7 text-2xl font-bold",
    H3: "mb-2 mt-6 text-xl font-bold",
    H4: "mb-2 mt-5 text-lg font-semibold",
    BLOCKQUOTE: "my-4 border-l-2 border-primary/60 pl-4 text-muted-foreground",
    UL: "my-3 list-disc space-y-1 pl-6",
    OL: "my-3 list-decimal space-y-1 pl-6",
    LI: "leading-relaxed",
    FIGCAPTION: "mt-2 text-center text-xs text-muted-foreground",
    HR: "my-6 border-border",
  };
  return createElement(tag.toLowerCase(), { key, className: styles[tag] }, ...children);
}

function SafeNewsHtml({ html }: { html: string }) {
  if (typeof window === "undefined" || typeof DOMParser === "undefined") return null;
  const document = new DOMParser().parseFromString(html, "text/html");
  return createElement(Fragment, null, ...Array.from(document.body.childNodes).map((node, index) => renderSafeNewsNode(node, String(index))));
}

function VideoPlayer({ embedUrl, platform }: { embedUrl: string; platform: string }) {
  return (
    <div className="relative mx-auto my-6 aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-[#101116] shadow-xl">
      <iframe
        title={platform + " trailer"}
        src={embedUrl}
        className="absolute inset-0 h-full w-full"
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </div>
  );
}

function findRelatedAnime(article: YuberaNewsArticle, animeList: Anime[]): Anime | undefined {
  if (article.linkedId) {
    const byId = animeList.find((anime) => anime.id === String(article.linkedId));
    if (byId) return byId;
  }
  const needle = article.linkedTitle?.trim().toLocaleLowerCase();
  if (!needle) return undefined;
  return animeList.find((anime) =>
    anime.title.toLocaleLowerCase() === needle
    || anime.englishTitle?.toLocaleLowerCase() === needle
    || anime.original.toLocaleLowerCase() === needle
  );
}

export function NewsArticle({
  article,
  animeList,
  onBack,
  showBackButton = true,
}: {
  article: YuberaNewsArticle;
  animeList: Anime[];
  onBack: () => void;
  showBackButton?: boolean;
}) {
  const { language } = useYumePreferences();
  const date = new Date(article.createdAt);
  const [bookmarked, setBookmarked] = useState(false);
  const [details, setDetails] = useState<YuberaNewsArticleDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const ru = language === "ru";
  const related = findRelatedAnime(article, animeList);

  useEffect(() => setBookmarked(isBookmarked(article.id)), [article.id]);

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setDetailsLoading(true);
    fetch("/api/news?id=" + encodeURIComponent(String(article.id)), { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("news_article_unavailable");
        return await response.json() as YuberaNewsArticleDetails;
      })
      .then((payload) => {
        if (!cancelled && payload.id === article.id) setDetails(payload);
      })
      .catch(() => {
        if (!cancelled) setDetails(null);
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false);
      });
    return () => { cancelled = true; };
  }, [article.id]);

  const toggleBookmark = () => {
    try {
      const current: unknown = JSON.parse(window.localStorage.getItem(BOOKMARK_KEY) ?? "[]");
      const items = Array.isArray(current) ? current.filter((id): id is number => Number.isSafeInteger(id) && id > 0) : [];
      const next = items.includes(article.id) ? items.filter((id) => id !== article.id) : [...items, article.id].slice(-300);
      window.localStorage.setItem(BOOKMARK_KEY, JSON.stringify(next));
      setBookmarked(next.includes(article.id));
    } catch { setBookmarked(false); }
  };

  const hasFullHtml = Boolean(details?.bodyHtml.trim() || details?.footerHtml?.trim());
  const hasFullText = Boolean(details?.bodyText.trim());
  const fallbackText = article.summary || (ru ? "Текст публикации пока недоступен." : "The publication text is not available yet.");

  return (
    <main id="main-content" className="px-3 pb-10 pt-[78px] sm:px-4 md:px-6">
      <article className="mx-auto max-w-3xl">
        {showBackButton && (
          <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary">
            <ArrowLeft className="h-4 w-4" />{ru ? "К новостям" : "Back to news"}
          </button>
        )}

        <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.14em] text-primary">
          <Newspaper className="h-4 w-4" /> Shikimori
        </p>
        <h1 className="text-3xl font-bold leading-tight md:text-4xl">{article.title}</h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {Number.isFinite(date.getTime()) && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" />
              {new Intl.DateTimeFormat(ru ? "ru-RU" : "en-GB", { dateStyle: "long" }).format(date)}
            </span>
          )}
          {article.authorName && (
            <span className="inline-flex items-center gap-2">
              {article.authorAvatarUrl && <img src={article.authorAvatarUrl} alt="" loading="lazy" className="h-5 w-5 rounded-full object-cover" />}
              {article.authorName}
            </span>
          )}
          {article.commentsCount > 0 && <span>{ru ? "Комментарии" : "Comments"}: {article.commentsCount}</span>}
        </div>

        {article.linkedTitle && (
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
            {related ? (
              <PosterArt anime={related} className="h-[112px] w-[76px] shrink-0 rounded-xl" />
            ) : article.coverImageUrl || article.linkedPosterUrl ? (
              <img src={article.coverImageUrl ?? article.linkedPosterUrl ?? ""} alt="" loading="lazy" className="h-[112px] w-[76px] shrink-0 rounded-xl object-cover" />
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted-foreground">{ru ? "Связанное аниме" : "Related anime"}</span>
              <span className="mt-1 block font-semibold">{related ? displayAnimeTitle(related, language) : article.linkedTitle}</span>
              {article.linkedId && (
                <a href={"/anime/" + encodeURIComponent(related?.id ?? String(article.linkedId))} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                  {ru ? "Открыть страницу аниме" : "Open anime page"} <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
            </span>
          </div>
        )}

        {article.coverImageUrl && (
          <img src={article.coverImageUrl} alt="" loading="lazy" decoding="async" className="mt-6 max-h-[460px] w-full rounded-2xl object-cover" />
        )}

        {(details?.trailers?.length ? details.trailers : details?.trailerEmbedUrl ? [{ url: details.trailerEmbedUrl, embedUrl: details.trailerEmbedUrl, platform: details.trailerEmbedUrl.includes("rutube.ru") ? "Rutube" : details.trailerEmbedUrl.includes("vk.com") ? "VK" : details.trailerEmbedUrl.includes("twitter.com") ? "X" : "YouTube" }] : details?.youtubeVideoId && !details.youtubeEmbedInBody ? [{ url: details.youtubeVideoId, embedUrl: "https://www.youtube-nocookie.com/embed/" + details.youtubeVideoId + "?rel=0", platform: "YouTube" }] : []).map((trailer, index) => (
          trailer.embedUrl ? (
            <div key={trailer.embedUrl + index}>
              <VideoPlayer embedUrl={trailer.embedUrl} platform={trailer.platform} />
              <a href={trailer.url} target="_blank" rel="noopener noreferrer" className="-mt-3 mb-5 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                {ru ? "Открыть на оригинальной платформе" : "Open on original platform"} <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <a key={trailer.url + index} href={trailer.url} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-primary">
              {ru ? "Открыть трейлер" : "Open trailer"} · {trailer.platform} <ArrowUpRight className="h-4 w-4" />
            </a>
          )
        ))}

        <section className="mt-6 rounded-2xl border border-border bg-card p-5 md:p-7">
          {hasFullHtml ? (
            <div className="news-article-content text-base leading-relaxed">
              <SafeNewsHtml html={details!.bodyHtml} />
              {details?.footerHtml && <SafeNewsHtml html={details.footerHtml} />}
            </div>
          ) : hasFullText ? (
            <p className="whitespace-pre-line text-base leading-relaxed">{details!.bodyText}</p>
          ) : (
            <p className="whitespace-pre-line text-base leading-relaxed">{fallbackText}</p>
          )}
          {detailsLoading && !hasFullHtml && !hasFullText && (
            <p className="mt-4 text-xs text-muted-foreground">{ru ? "Загружаем полную публикацию…" : "Loading the full publication…"}</p>
          )}
        </section>

        <div className="mt-5 flex flex-wrap items-center gap-4">
          <a href={article.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground">
            {ru ? "Оригинальная публикация Shikimori" : "Original Shikimori publication"}
            <ArrowUpRight className="h-4 w-4" />
          </a>
          <button type="button" onClick={toggleBookmark} aria-pressed={bookmarked} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-3 text-sm font-semibold">
            <Bookmark className={`h-4 w-4 ${bookmarked ? "fill-current text-primary" : ""}`} />
            {bookmarked ? (ru ? "В закладках" : "Saved") : (ru ? "В закладки" : "Bookmark")}
          </button>
        </div>
      </article>
    </main>
  );
}
