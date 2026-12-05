import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { getMangaSeoData } from "@/data/manga-seo.functions";
import { absoluteImageUrl, canonicalUrl, sanitizeMetaDescription } from "@/data/seo";
import { Header } from "@/components/yume/Header";
import { UserAnimeRating } from "@/components/yume/UserAnimeRating";
import { MangaCatalogCard } from "@/components/yume/MangaCatalog";
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, Play, Settings2, Check } from "lucide-react";
import type { Anime } from "@/data/anime";
import { useYumePreferences } from "@/data/preferences";
import { getTelegramWebApp } from "@/lib/telegram-mini-app";
import { getMangaReaderNavigation } from "@/data/manga-reader-navigation";

type Chapter = { id: string; label: string; number: string; volume: string | null; pages?: number; publishedAt?: string | null };
type Manga = { id: string; title: string; coverUrl: string | null; provider: string; sourceUrl: string };
type Progress = { chapter_id?: string; chapter_index?: number; page_index?: number; scroll_y?: number; updated_at?: string } | null;
type MangaRecord = Record<string, unknown> & { id: string; title: string; genres?: string[]; alternativeTitles?: string[]; coverUrl?: string | null; sourceRating?: number | null };

export const Route = createFileRoute("/manga/$mangaId")({
  staleTime: 60_000,
  loader: ({ params }) => getMangaSeoData({ data: { mangaId: params.mangaId } }),
  head: ({ loaderData }) => {
    const manga = loaderData ?? null;
    const title = manga ? manga.title + " — читать мангу онлайн | Yubera" : "Манга не найдена | Yubera";
    const description = sanitizeMetaDescription(manga?.description, manga ? "Читай мангу " + manga.title + " на Yubera." : "Манга не найдена в каталоге Yubera.");
    const image = absoluteImageUrl(manga?.coverUrl);
    const canonical = manga ? canonicalUrl("/manga/" + encodeURIComponent(manga.id)) : canonicalUrl("/");
    return { meta: [{ title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description }, { property: "og:type", content: "article" }, { property: "og:url", content: canonical }, ...(image ? [{ property: "og:image", content: image }, { name: "twitter:image", content: image }] : []), { name: "twitter:card", content: image ? "summary_large_image" : "summary" }, { name: "robots", content: manga ? "index,follow" : "noindex,follow" }], links: [{ rel: "canonical", href: canonical }] };
  },
  component: MangaPage,
});

function MangaPage() {
  const search = Route.useSearch() as { read?: string };
  return search.read === "1" ? <MangaReaderPage /> : <MangaDetailPage />;
}

function useMangaBack(onBack: () => void) {
  useEffect(() => {
    const back = getTelegramWebApp()?.BackButton;
    if (!back) return;
    back.onClick?.(onBack);
    back.show();
    return () => { back.offClick?.(onBack); back.hide(); };
  }, [onBack]);
}

function MangaDetailPage() {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const { mangaId } = Route.useParams();
  const navigate = useNavigate();
  const id = useMemo(() => { try { return decodeURIComponent(mangaId); } catch { return ""; } }, [mangaId]);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [progress, setProgress] = useState<Progress>(null);
  const [item, setItem] = useState<MangaRecord | null>(null);
  const [related, setRelated] = useState<MangaRecord[]>([]);
  const [animeMatches, setAnimeMatches] = useState<Anime[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const backToPreviousPage = useMemo(() => () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    try { window.sessionStorage.setItem("yubera-catalog-content-mode", "manga"); } catch { /* Optional navigation hint. */ }
    void navigate({ to: "/", search: { section: "catalog" } });
  }, [navigate]);
  useMangaBack(backToPreviousPage);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/manga-progress?mangaId=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!controller.signal.aborted) setProgress(data?.progress ?? null); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    fetch("/api/manga-reader?action=info&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json() as { manga?: MangaRecord; animeMatches?: Anime[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "manga_unavailable");
        if (!controller.signal.aborted) { setItem(data.manga ?? null); setAnimeMatches(Array.isArray(data.animeMatches) ? data.animeMatches : []); }
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "manga_unavailable"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/manga-catalog", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (controller.signal.aborted || !item || !Array.isArray(data?.items)) return;
        const all = (data.items as MangaRecord[]).filter(row => row && typeof row.id === "string");
        const relatedCandidates: MangaRelatedRecord[] = all.flatMap(candidate => {
          if (typeof candidate.kind !== "string" || !Array.isArray(candidate.genres) || !Array.isArray(candidate.alternativeTitles)) return [];
          return [{
            id: candidate.id,
            title: candidate.title,
            alternativeTitles: candidate.alternativeTitles.filter((value): value is string => typeof value === "string"),
            kind: candidate.kind as MangaRelatedRecord["kind"],
            genres: candidate.genres.filter((value): value is string => typeof value === "string"),
            sourceRating: typeof candidate.sourceRating === "number" ? candidate.sourceRating : null,
            coverUrl: typeof candidate.coverUrl === "string" ? candidate.coverUrl : null,
            status: typeof candidate.status === "string" ? candidate.status : null,
          }];
        });
        const currentRelated: MangaRelatedRecord = {
          id: item.id,
          title: item.title,
          alternativeTitles: Array.isArray(item.alternativeTitles) ? item.alternativeTitles.filter((value): value is string => typeof value === "string") : [],
          kind: typeof item.kind === "string" ? item.kind as MangaRelatedRecord["kind"] : "unknown",
          genres: Array.isArray(item.genres) ? item.genres.filter((value): value is string => typeof value === "string") : [],
          sourceRating: typeof item.sourceRating === "number" ? item.sourceRating : null,
          coverUrl: typeof item.coverUrl === "string" ? item.coverUrl : null,
          status: typeof item.status === "string" ? item.status : null,
        };
        setRelated(findRelatedManga(currentRelated, relatedCandidates));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, item]);

  const title = typeof item?.title === "string" ? item.title : "";
  const genres = Array.isArray(item?.genres) ? item.genres.filter((value): value is string => typeof value === "string" && Boolean(value.trim())) : [];
  const authors = Array.isArray(item?.authors) ? item.authors.filter((value): value is string => typeof value === "string") : [];
  const sourceRating = typeof item?.sourceRating === "number" && Number.isFinite(item.sourceRating) ? item.sourceRating : null;
  const description = typeof item?.description === "string" ? item.description.trim() : "";
  const savedMangaLibChapterNumber = id.startsWith("mangalib:") && typeof progress?.chapter_id === "string" ? progress.chapter_id.split(":")[1]?.replace(",", ".") : undefined;
  const readCount = savedMangaLibChapterNumber && Number.isFinite(Number(savedMangaLibChapterNumber))
    ? savedMangaLibChapterNumber
    : typeof progress?.chapter_index === "number" ? String(Math.max(0, progress.chapter_index)) : "0";
  const chapterCount = typeof item?.chapterCount === "number" ? item.chapterCount : 0;

  return <div className="min-h-screen bg-background pb-10 text-foreground">
    <Header setView={() => navigate({ to: "/", search: { section: "catalog" } })} variant="detail" />
    <main id="main-content" className="mx-auto max-w-4xl space-y-5 px-4 pb-12 pt-[78px]">
      {loading ? <div className="py-16 text-center text-sm text-muted-foreground">{ru ? "Загружаем информацию…" : "Loading details…"}</div>
        : error ? <div role="alert" className="rounded-xl border border-amber-400/30 p-4 text-sm">{error}</div>
        : item ? <>
          <div className="flex justify-center"><div className="w-[min(58vw,240px)] overflow-hidden rounded-xl bg-card shadow-lg">
            {typeof item.coverUrl === "string" && <img src={item.coverUrl} alt={title} loading="eager" decoding="async" className="block h-auto w-full object-contain" referrerPolicy="no-referrer" />}
          </div></div>
          <div className={animeMatches.length>0 ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 gap-2"}>
            <Link to="/manga/$mangaId" params={{ mangaId }} search={{ read: "1" }} className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground shadow-sm transition hover:brightness-110 active:scale-[.98]">
              <BookOpen className="h-4 w-4 shrink-0" />{ru ? "Читать" : "Read"}
              <span className="rounded-md bg-black/15 px-2 py-1 text-xs tabular-nums">{readCount} / {chapterCount}</span>
            </Link>
            {animeMatches.length>0 ? <button type="button" onClick={()=>document.getElementById("manga-anime")?.scrollIntoView({behavior:"smooth",block:"start"})} className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl border border-blue-500/40 bg-blue-500/10 px-3 text-sm font-semibold text-blue-300 transition hover:bg-blue-500/15 active:scale-[.98]">
              <Play className="h-4 w-4 shrink-0" />{ru?"Смотреть аниме":"Watch anime"}
            </button> : null}
          </div>
          <h2 className="break-words text-xl font-bold sm:text-2xl">{title}</h2>
          <p className="text-xs text-muted-foreground">{[item.publisher, authors[0], item.artist ?? authors[1]].filter(value => typeof value === "string" && value.trim()).join(" · ")}</p>
          {genres.length > 0 && <p className="text-sm text-muted-foreground">{genres.join(" · ")}</p>}
          <div className="space-y-1 text-xs text-muted-foreground">
            {typeof item.status === "string" && <p>{ru ? "Статус: " : "Status: "}{item.status}</p>}
            {typeof item.year === "number" && <p>{ru ? "Год: " : "Year: "}{item.year}</p>}
            {typeof item.kind === "string" && item.kind !== "unknown" && <p>{ru ? "Тип: " : "Type: "}{item.kind}</p>}
            {typeof item.ageRating === "string" && <p>{ru ? "Возрастной рейтинг: " : "Age rating: "}{item.ageRating}</p>}
            {typeof item.latestChapter === "string" && <p>{ru ? "Последняя глава: " : "Latest chapter: "}{item.latestChapter}</p>}
          </div>
          {description && <section className="space-y-2"><h3 className="font-semibold">{ru ? "Описание" : "Description"}</h3>
            <p className={`whitespace-pre-line text-sm leading-relaxed text-muted-foreground ${descriptionExpanded ? "" : "line-clamp-5"}`}>{description}</p>
            {description.length > 260 && <button type="button" onClick={() => setDescriptionExpanded(value => !value)} className="text-sm font-medium text-primary">{descriptionExpanded ? (ru ? "Свернуть" : "Collapse") : (ru ? "Развернуть" : "Expand")}</button>}
          </section>}
          <section className="space-y-2 rounded-2xl border border-border bg-card/60 p-4"><h3 className="font-semibold">{ru ? "Информация" : "Information"}</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">{[[ru ? "Тип" : "Type", item.kind], [ru ? "Статус" : "Status", item.status], [ru ? "Количество глав" : "Chapter count", item.chapterCount], [ru ? "Год" : "Year", item.year], [ru ? "Возрастной рейтинг" : "Age rating", item.ageRating], [ru ? "Издательство" : "Publisher", item.publisher], [ru ? "Дополнительно" : "Additional information", item.extraInfo]].filter(([, value]) => value !== null && value !== undefined && value !== "").map(([label, value]) => <div key={String(label)} className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-0.5 break-words">{String(value)}</p></div>)}</div>
          </section>
          {sourceRating !== null && sourceRating > 0 && <section className="space-y-1 rounded-2xl border border-border bg-card/60 p-4"><h3 className="font-semibold">{ru ? "Оценка источника" : "Source rating"}</h3><p className="text-sm text-muted-foreground">{sourceRating.toFixed(1)}{typeof item.sourceRatingCount === "number" ? " · " + String(item.sourceRatingCount) : ""}</p></section>}
          <UserAnimeRating mangaId={id} language={ru ? "ru" : "en"} />
          {animeMatches.length > 0 && <section id="manga-anime" className="mt-7 scroll-mt-24 space-y-3">
            <h2 className="text-xl font-bold">{ru ? "Смотреть аниме" : "Watch anime"}</h2>
            <div className="yubera-detail-related-row">
              {animeMatches.map(anime => <Link key={anime.id} to="/anime/$animeId" params={{animeId:anime.id}} className="group w-[124px] shrink-0 overflow-hidden rounded-xl border border-border/70 bg-card/70 transition hover:border-primary/60 sm:w-[144px]">
                <div className="aspect-[2/3] overflow-hidden bg-black/20">{anime.posterUrl ? <img src={anime.posterUrl} alt={anime.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"/> : <div className="grid h-full place-items-center text-xs text-muted-foreground">{ru?"Нет постера":"No poster"}</div>}</div>
                <div className="p-2"><p className="line-clamp-3 break-words text-xs font-semibold">{anime.title}</p></div>
              </Link>)}
            </div>
          </section>}
          {related.length > 0 && <section id="manga-related" className="mt-7 space-y-3">
            <h2 className="text-xl font-bold">{ru ? "Похожие" : "Similar"}</h2>
            <div className="yubera-detail-related-row">
              {related.map(candidate => <MangaCatalogCard key={candidate.id} item={{
                id: candidate.id,
                title: candidate.title,
                coverUrl: typeof candidate.coverUrl === "string" ? candidate.coverUrl : null,
                genres: Array.isArray(candidate.genres) ? candidate.genres.filter((value): value is string => typeof value === "string") : [],
                status: typeof candidate.status === "string" ? candidate.status : null,
                sourceRating: typeof candidate.sourceRating === "number" ? candidate.sourceRating : null,
              }} ru={ru} rating={null} />)}
            </div>
          </section>}
        </> : null}
    </main>
  </div>;
}

function MangaReaderPage() {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const { mangaId } = Route.useParams();
  const navigate = useNavigate();
  const id = useMemo(() => { try { return decodeURIComponent(mangaId); } catch { return ""; } }, [mangaId]);
  const telegram = Boolean(getTelegramWebApp()?.initData);
  const [manga, setManga] = useState<Manga | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [pages, setPages] = useState<string[]>([]);
  const [pagesChapterId, setPagesChapterId] = useState("");
  const [loading, setLoading] = useState(true);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const [readerSettingsOpen, setReaderSettingsOpen] = useState(false);
  const [readingMode, setReadingMode] = useState<"paged" | "continuous">("paged");
  const [pageGap, setPageGap] = useState<"none" | "small" | "large">("small");
  const [readerBackground, setReaderBackground] = useState<"black" | "charcoal" | "light">("black");
  const [showPageCounter, setShowPageCounter] = useState(true);
  const [restorePageIndex, setRestorePageIndex] = useState<number | null>(null);
  const [restoreScrollY, setRestoreScrollY] = useState(0);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  const pendingContinuousPositionRef = useRef(false);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressWriteQueueRef = useRef<Promise<void>>(Promise.resolve());

  const backToDetail = useMemo(() => () => { void navigate({ to: "/manga/$mangaId", params: { mangaId: id } }); }, [navigate, id]);
  useMangaBack(backToDetail);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("yubera:manga-reader-settings:v1");
      if (!saved) return;
      const value = JSON.parse(saved) as Record<string, unknown>;
      if (value.mode === "paged" || value.mode === "continuous") { if (value.mode === "continuous") pendingContinuousPositionRef.current = true; setReadingMode(value.mode); }
      if (value.gap === "none" || value.gap === "small" || value.gap === "large") setPageGap(value.gap);
      if (value.background === "black" || value.background === "charcoal" || value.background === "light") setReaderBackground(value.background);
      if (typeof value.counter === "boolean") setShowPageCounter(value.counter);
    } catch { /* Ignore malformed local reader preferences. */ }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("yubera:manga-reader-settings:v1", JSON.stringify({
        mode: readingMode, gap: pageGap, background: readerBackground, counter: showPageCounter,
      }));
    } catch { /* Reader settings remain usable if storage is unavailable. */ }
  }, [readingMode, pageGap, readerBackground, showPageCounter]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch("/api/manga-reader?action=chapters&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as { manga?: Manga; chapters?: Chapter[]; error?: string };
        if (!response.ok || !Array.isArray(payload.chapters)) throw new Error(payload.error || (ru ? "Не удалось загрузить главы." : "Could not load chapters."));
        if (cancelled) return;
        const list = Array.isArray(payload.chapters) ? payload.chapters : [];
        setManga(payload.manga ?? null); setChapters(list);
        let savedChapter = "", savedPage = 0, savedScrollY = 0;
        let serverUpdatedAt = 0;
        let localProgress: { chapterId?: string; pageIndex?: number; scrollY?: number; updatedAt?: string } | null = null;
        try {
          const savedResponse = await fetch("/api/manga-progress?mangaId=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
          const savedPayload = savedResponse.ok ? await savedResponse.json() as { progress?: Progress } : null;
          savedChapter = savedPayload?.progress?.chapter_id ?? "";
          savedPage = Math.max(0, Number(savedPayload?.progress?.page_index) || 0);
          savedScrollY = Math.max(0, Number(savedPayload?.progress?.scroll_y) || 0);
          const updatedAt = savedPayload?.progress?.updated_at ?? "";
          serverUpdatedAt = Date.parse(updatedAt.includes("T") ? updatedAt : updatedAt.replace(" ", "T") + "Z") || 0;
        } catch { /* Use the local progress fallback when the server is unavailable. */ }
        try {
          const saved = window.localStorage.getItem("yubera:manga-progress:v2:" + id);
          localProgress = saved ? JSON.parse(saved) as { chapterId?: string; pageIndex?: number; scrollY?: number; updatedAt?: string } : null;
        } catch { /* Ignore malformed local progress. */ }
        const localUpdatedAt = Date.parse(localProgress?.updatedAt ?? "") || 0;
        if (localProgress?.chapterId && localUpdatedAt > serverUpdatedAt) {
          savedChapter = localProgress.chapterId;
          savedPage = Math.max(0, Number(localProgress.pageIndex) || 0);
          savedScrollY = Math.max(0, Number(localProgress.scrollY) || 0);
        }
        const legacyMangaLibNumber = id.startsWith("mangalib:") ? savedChapter.split(":")[1]?.replace(",", ".") : undefined;
        const legacyMangaLibVolume = id.startsWith("mangalib:") ? savedChapter.split(":")[2] ?? "" : "";
        const initial = list.find(chapter => chapter.id === savedChapter)?.id
          ?? (legacyMangaLibNumber ? list.find(chapter => chapter.number.replace(",", ".") === legacyMangaLibNumber && (chapter.volume ?? "") === legacyMangaLibVolume)?.id : undefined)
          ?? list[0]?.id ?? "";
        setChapterId(initial); setRestorePageIndex(savedPage); setRestoreScrollY(savedScrollY);
      } catch (reason) { if (!cancelled) setError(reason instanceof Error ? reason.message : "Reader error"); }
      finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [id, ru]);

  useEffect(() => {
    if (!chapterId) return;
    const controller = new AbortController();
    setPages([]); setPagesChapterId(""); setPageError(""); setPagesLoading(true);
    fetch("/api/manga-reader?action=pages&id=" + encodeURIComponent(id) + "&chapterId=" + encodeURIComponent(chapterId), {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
    })
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as { pages?: string[]; error?: string };
        if (!response.ok) throw new Error(payload.error || (ru ? "Не удалось загрузить страницы." : "Could not load chapter pages."));
        if (!controller.signal.aborted) {
          setPages(Array.isArray(payload.pages) ? payload.pages : []);
          setPagesChapterId(chapterId);
        }
      })
      .catch(reason => {
        if (!controller.signal.aborted) setPageError(reason instanceof Error ? reason.message : "Reader error");
      })
      .finally(() => { if (!controller.signal.aborted) setPagesLoading(false); });
    return () => controller.abort();
  }, [id, chapterId, ru]);

  const chapterIndex = chapters.findIndex(chapter => chapter.id === chapterId);
  const currentChapter = chapters[chapterIndex];
  useEffect(() => {
    if (!pages.length) return;
    for (const index of [pageIndex + 1, pageIndex + 2, pageIndex - 1]) {
      const source = pages[index];
      if (!source) continue;
      const image = new Image();
      image.decoding = "async";
      image.src = source;
    }
  }, [pages, pageIndex]);
  useEffect(() => {
    if (pagesChapterId === chapterId && pages.length && restorePageIndex !== null) {
      setPageIndex(Math.min(restorePageIndex, pages.length - 1));
      setRestorePageIndex(null);
    }
  }, [pagesChapterId, chapterId, pages.length, restorePageIndex]);

  const saveProgress = (nextPage: number, nextChapterId = chapterId, nextChapterIndex = chapterIndex, scrollY = 0) => {
    if (!nextChapterId || nextChapterIndex < 0) return;
    try { window.localStorage.setItem("yubera:manga-progress:v2:" + id, JSON.stringify({ chapterId: nextChapterId, chapterIndex: nextChapterIndex + 1, pageIndex: nextPage, scrollY, updatedAt: new Date().toISOString() })); } catch { /* Optional local fallback. */ }
    const payload = JSON.stringify({ mangaId: id, chapterId: nextChapterId, chapterIndex: nextChapterIndex + 1, pageIndex: nextPage, scrollY: Math.max(0, Math.round(scrollY)) });
    // Preserve navigation order: parallel writes can finish out of order.
    progressWriteQueueRef.current = progressWriteQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        await fetch("/api/manga-progress", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: payload });
      })
      .catch(() => undefined);
  };
  const changeChapter = (nextIndex: number) => {
    const target = chapters[nextIndex];
    if (!target) return;
    setChapterId(target.id); setPageIndex(0); setChapterMenuOpen(false);
    saveProgress(0, target.id, nextIndex);
  };
  const readerReady = !loading && !pagesLoading && !pageError && pagesChapterId === chapterId && pages.length > 0;
  const navigatePage = (direction: "next" | "previous") => {
    if (!readerReady) return;
    const target = getMangaReaderNavigation({
      direction, pageIndex, pageCount: pages.length, chapterIndex, chapterCount: chapters.length, ready: readerReady,
    });
    if (!target) return;
    if (target.type === "page") {
      setPageIndex(target.pageIndex);
      saveProgress(target.pageIndex);
      return;
    }
    const chapter = chapters[target.chapterIndex];
    if (chapter) {
      setChapterId(chapter.id);
      setPageIndex(0);
      setChapterMenuOpen(false);
      saveProgress(0, chapter.id, target.chapterIndex);
    }
  };
  const nextPage = () => navigatePage("next");
  const previousPage = () => navigatePage("previous");

  useEffect(() => {
    if (readingMode !== "continuous" || pagesChapterId !== chapterId || !pages.length || !mainRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const container = mainRef.current;
      if (!container) return;
      const target = container.querySelector<HTMLElement>(`[data-manga-page="${Math.min(pageIndexRef.current, pages.length - 1)}"]`);
      if (restoreScrollY > 0) {
        container.scrollTop = Math.min(restoreScrollY, Math.max(0, container.scrollHeight - container.clientHeight));
      } else if (pendingContinuousPositionRef.current && target) {
        container.scrollTop = target.offsetTop;
      }
      pendingContinuousPositionRef.current = false;
      setRestoreScrollY(0);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [readingMode, pagesChapterId, chapterId, pages.length, restoreScrollY]);

  const onContinuousScroll = () => {
    const container = mainRef.current;
    if (!container || !pages.length) return;
    const marker = container.getBoundingClientRect().top + container.clientHeight * 0.35;
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    container.querySelectorAll<HTMLElement>("[data-manga-page]").forEach(element => {
      const index = Number(element.dataset.mangaPage);
      const rect = element.getBoundingClientRect();
      const distance = marker < rect.top ? rect.top - marker : marker > rect.bottom ? marker - rect.bottom : 0;
      if (distance < closestDistance) { closestDistance = distance; closestIndex = index; }
    });
    setPageIndex(current => current === closestIndex ? current : closestIndex);
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      const currentContainer = mainRef.current;
      if (currentContainer) saveProgress(closestIndex, chapterId, chapterIndex, currentContainer.scrollTop);
    }, 450);
  };

  useEffect(() => () => {
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (chapterMenuOpen || readerSettingsOpen || !readerReady || readingMode === "continuous") return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        nextPage();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        previousPage();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chapterMenuOpen, readerSettingsOpen, readingMode, readerReady, pageIndex, pages.length, chapterIndex, chapters.length]);

  const backgroundClass = readerBackground === "light" ? "bg-[#e8e8eb] text-[#17171b]" : readerBackground === "charcoal" ? "bg-[#202126] text-white" : "bg-black text-white";
  const pageImageClass = "max-h-full max-w-full object-contain";
  const settingsLabel = ru ? "Настройки чтения" : "Reading settings";
  const modeLabel = ru ? "Режим чтения" : "Reading mode";

  return <div className={`fixed inset-0 z-40 flex flex-col ${backgroundClass}`}>
    {!telegram && <div className="shrink-0"><Header setView={() => navigate({ to: "/manga/$mangaId", params: { mangaId: id } })} variant="detail" /></div>}
    <main
      className={`relative min-h-0 flex-1 touch-manipulation overflow-hidden ${telegram ? "pt-[env(safe-area-inset-top)]" : "pt-[72px]"} ${readingMode === "paged" ? "flex items-center justify-center" : ""}`}

      onPointerUp={event => {
        if (readingMode !== "paged" || !readerReady || readerSettingsOpen || (event.pointerType === "mouse" && event.button !== 0)) return;
        const target = event.target as HTMLElement;
        if (target.closest("button")) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX >= bounds.left + bounds.width / 2) nextPage();
        else previousPage();
      }}
    >
      {loading ? <div className="flex items-center gap-2 text-sm text-white/70"><LoaderCircle className="h-5 w-5 animate-spin" />{ru ? "Загружаем главы…" : "Loading chapters…"}</div>
        : error ? <div role="alert" className="m-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm">{error}</div>
        : chapters.length === 0 ? <p className="p-5 text-sm text-white/70">{ru ? "Главы не найдены." : "No chapters found."}</p>
        : pagesLoading ? <div className="flex min-h-full items-center justify-center gap-2 text-sm text-white/70"><LoaderCircle className="h-5 w-5 animate-spin" />{ru ? "Загружаем страницу…" : "Loading page…"}</div>
        : pageError ? <p role="alert" className="p-5 text-sm text-amber-200">{pageError}</p>
        : pagesChapterId !== chapterId ? <div className="flex min-h-full items-center justify-center gap-2 text-sm text-white/70"><LoaderCircle className="h-5 w-5 animate-spin" />{ru ? "Загружаем страницу…" : "Loading page…"}</div>
        : pages.length === 0 ? <p className="p-5 text-sm text-white/70">{ru ? "В этой главе нет доступных страниц." : "No pages are available in this chapter."}</p>
        : readingMode === "paged" ? pages[pageIndex] ? <img src={pages[pageIndex]} alt={ru ? "Страница " + (pageIndex + 1) : "Page " + (pageIndex + 1)} draggable={false} decoding="async" fetchPriority="high" className={`select-none ${pageImageClass}`} /> : null
        : <div ref={mainRef} onScroll={onContinuousScroll} className="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-y-contain touch-pan-y [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className={`mx-auto flex min-h-full w-full max-w-4xl flex-col items-center ${pageGap === "none" ? "gap-0" : pageGap === "large" ? "gap-5" : "gap-2"}`}>
            {pages.map((source, index) => <div key={index} data-manga-page={index} className="flex w-full shrink-0 justify-center">
              <img src={source} alt={ru ? "Страница " + (index + 1) : "Page " + (index + 1)} draggable={false} decoding="async" loading={Math.abs(index - pageIndex) <= 1 ? "eager" : "lazy"} fetchPriority={index === pageIndex ? "high" : "auto"} className="block h-auto w-full select-none" />
            </div>)}
          </div>
        </div>}
      {readerSettingsOpen && <div className="fixed inset-x-0 top-[max(10px,env(safe-area-inset-top))] bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex justify-end bg-black/35" onClick={() => setReaderSettingsOpen(false)}>
        <aside role="dialog" aria-modal="true" aria-label={settingsLabel} onClick={event => event.stopPropagation()} className="mr-2 h-full w-[min(86vw,340px)] overflow-y-auto rounded-[26px] border border-white/15 bg-[#17171d]/[.985] p-3.5 text-white shadow-2xl backdrop-blur-xl animate-in slide-in-from-right duration-200">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{settingsLabel}</h2>
            <button type="button" onClick={() => setReaderSettingsOpen(false)} aria-label={ru ? "Закрыть настройки" : "Close settings"} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/15 text-white/75"><Settings2 className="h-4 w-4" /></button>
          </div>
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/55">{modeLabel}</h3>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { if (readingMode !== "paged") pendingContinuousPositionRef.current = true; setReadingMode("paged"); }} aria-pressed={readingMode === "paged"} className={`rounded-xl border p-2 text-left transition ${readingMode === "paged" ? "border-primary bg-primary/15" : "border-white/12 bg-white/[.04]"}`}>
                <span className="yubera-reader-mode-demo mb-2 flex h-12 items-center justify-center gap-1 overflow-hidden rounded-lg bg-black/35">
                  <span className="yubera-reader-demo-page yubera-reader-demo-page-back" />
                  <span className="yubera-reader-demo-page yubera-reader-demo-page-front" />
                  <span className="yubera-reader-demo-cursor" aria-hidden="true">➤</span>
                </span>
                <span className="block text-xs font-medium">{ru ? "Постранично" : "Page by page"}</span>
                {readingMode === "paged" && <Check className="mt-1 h-3.5 w-3.5 text-primary" />}
              </button>
              <button type="button" onClick={() => { if (readingMode !== "continuous") pendingContinuousPositionRef.current = true; setReadingMode("continuous"); }} aria-pressed={readingMode === "continuous"} className={`rounded-xl border p-2 text-left transition ${readingMode === "continuous" ? "border-primary bg-primary/15" : "border-white/12 bg-white/[.04]"}`}>
                <span className="yubera-reader-mode-demo mb-2 flex h-12 items-center justify-center overflow-hidden rounded-lg bg-black/35">
                  <span className="yubera-reader-demo-stack flex w-8 flex-col gap-0.5">
                    <span className="h-5 shrink-0 rounded-sm border border-white/65 bg-white/10" />
                    <span className="h-5 shrink-0 rounded-sm border border-white/65 bg-white/10" />
                    <span className="h-5 shrink-0 rounded-sm border border-white/65 bg-white/10" />
                    <span className="h-5 shrink-0 rounded-sm border border-white/65 bg-white/10" />
                  </span>
                </span>
                <span className="block text-xs font-medium">{ru ? "Непрерывно" : "Continuous"}</span>
                {readingMode === "continuous" && <Check className="mt-1 h-3.5 w-3.5 text-primary" />}
              </button>
            </div>
          </section>
          {readingMode === "continuous" && <section className="mt-3 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/55">{ru ? "Расстояние между страницами" : "Page spacing"}</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {([{value:"none",label:ru?"Нет":"None"},{value:"small",label:ru?"Малое":"Small"},{value:"large",label:ru?"Большое":"Large"}] as const).map(option => <button key={option.value} type="button" onClick={() => setPageGap(option.value)} aria-pressed={pageGap === option.value} className={`min-h-9 rounded-lg border px-1 text-[11px] ${pageGap === option.value ? "border-primary bg-primary/15" : "border-white/10 bg-white/[.04]"}`}>{option.label}</button>)}
            </div>
          </section>}
          <section className="mt-3 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/55">{ru ? "Фон" : "Background"}</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {([{value:"black",label:ru?"Чёрный":"Black",swatch:"bg-black"},{value:"charcoal",label:ru?"Тёмный":"Dark",swatch:"bg-[#202126]"},{value:"light",label:ru?"Светлый":"Light",swatch:"bg-[#e8e8eb]"}] as const).map(option => <button key={option.value} type="button" onClick={() => setReaderBackground(option.value)} aria-pressed={readerBackground === option.value} className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border text-[10px] ${readerBackground === option.value ? "border-primary bg-white/10" : "border-white/10"}`}><span className={`h-3.5 w-7 rounded-sm border border-white/30 ${option.swatch}`} />{option.label}</button>)}
            </div>
          </section>
          <button type="button" role="switch" aria-checked={showPageCounter} onClick={() => setShowPageCounter(value => !value)} className="mt-3 flex w-full items-center justify-between gap-3 border-t border-white/10 pt-3 text-left text-xs">
            <span>{ru ? "Показывать номер страницы" : "Show page counter"}</span>
            <span className={`relative h-5 w-9 rounded-full transition ${showPageCounter ? "bg-primary" : "bg-white/20"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${showPageCounter ? "left-[18px]" : "left-0.5"}`} /></span>
          </button>
        </aside>
      </div>}
    </main>
    {!loading && !error && chapters.length > 0 && <footer className="relative z-50 shrink-0 border-t border-white/10 bg-[#101014]/95 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl">
      <div className="mx-auto flex max-w-3xl items-center gap-2">
        <button type="button" disabled={readerSettingsOpen || pagesLoading || pagesChapterId !== chapterId || chapterIndex <= 0} onClick={() => changeChapter(chapterIndex - 1)} aria-label={ru ? "Предыдущая глава" : "Previous chapter"} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/15 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
        <div className="relative min-w-0 flex-1">
          <button type="button" disabled={readerSettingsOpen} onClick={() => setChapterMenuOpen(value => !value)} aria-expanded={chapterMenuOpen} className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/5 px-3 text-sm">
            <span className="truncate">{currentChapter?.label ?? (ru ? "Выбрать главу" : "Select chapter")}</span><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${chapterMenuOpen ? "rotate-180" : ""}`} />
          </button>
          {chapterMenuOpen && <div className="absolute bottom-full left-0 z-[60] mb-2 max-h-[min(55dvh,calc(100dvh-180px))] w-full touch-pan-y overscroll-y-contain [-webkit-overflow-scrolling:touch] overflow-y-auto rounded-xl border border-white/15 bg-[#1c1c22] p-1 shadow-2xl">
            {chapters.map((chapter, index) => <button key={chapter.id} type="button" onClick={() => changeChapter(index)} className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${chapter.id === chapterId ? "bg-primary text-primary-foreground" : "text-white/85 hover:bg-white/10"}`}>{chapter.label}</button>)}
          </div>}
        </div>
        <button type="button" onClick={() => { setChapterMenuOpen(false); setReaderSettingsOpen(value => !value); }} aria-label={settingsLabel} aria-expanded={readerSettingsOpen} className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg border transition ${readerSettingsOpen ? "border-primary bg-primary/15 text-primary" : "border-white/15 text-white/80"}`}><Settings2 className="h-5 w-5" /></button>
        <button type="button" disabled={readerSettingsOpen || pagesLoading || pagesChapterId !== chapterId || chapterIndex < 0 || chapterIndex >= chapters.length - 1} onClick={() => changeChapter(chapterIndex + 1)} aria-label={ru ? "Следующая глава" : "Next chapter"} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/15 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
      </div>
      {showPageCounter && <p className="mx-auto mt-1 max-w-3xl text-center text-[10px] text-white/45">{currentChapter?.label ?? ""} · {pagesChapterId === chapterId && pages.length ? (pageIndex + 1) + " / " + pages.length : ""}</p>}
    </footer>}
  </div>;
}
