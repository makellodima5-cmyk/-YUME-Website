import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RotateCcw } from "lucide-react";
import { useYumePreferences } from "@/data/preferences";

type Chapter = { id: string; label: string; number: string; volume: string | null; pages?: number; publishedAt?: string | null };
type Manga = { id: string; title: string; coverUrl: string | null; provider: string; sourceUrl: string };
export const Route = createFileRoute("/manga/$mangaId")({
  head: () => ({ meta: [{ title: "Чтение манги — Yubera" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: MangaReaderPage,
});
function MangaReaderPage() {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const { mangaId } = Route.useParams();
  const navigate = useNavigate();
  const id = useMemo(() => { try { return decodeURIComponent(mangaId); } catch { return ""; } }, [mangaId]);
  const [manga, setManga] = useState<Manga | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [fitWidth, setFitWidth] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch("/api/admin/manga-reader?action=chapters&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as { isAdmin?: boolean; manga?: Manga; chapters?: Chapter[]; error?: string };
        if (!response.ok || payload.isAdmin !== true) throw new Error(payload.error === "admin_password_required" ? (ru ? "Нужно подтвердить права администратора." : "Administrator confirmation is required.") : payload.error || (ru ? "Не удалось открыть список глав." : "Could not load chapters."));
        if (cancelled) return;
        setManga(payload.manga ?? null); setChapters(Array.isArray(payload.chapters) ? payload.chapters : []);
        let savedChapter = "";
        try {
          const saved = window.localStorage.getItem("yubera:manga-progress:" + id);
          savedChapter = saved ? (JSON.parse(saved) as { chapterId?: string }).chapterId ?? "" : "";
        } catch { /* Ignore malformed local progress and start from the latest chapter. */ }
        const initial = payload.chapters?.find(chapter => chapter.id === savedChapter)?.id ?? payload.chapters?.[payload.chapters.length - 1]?.id ?? "";
        setChapterId(initial);
      } catch (reason) { if (!cancelled) setError(reason instanceof Error ? reason.message : "Reader error"); }
      finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [id, ru]);

  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;
    setPages([]); setPageError(""); setPagesLoading(true);
    fetch("/api/admin/manga-reader?action=pages&id=" + encodeURIComponent(id) + "&chapterId=" + encodeURIComponent(chapterId), { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as { pages?: string[]; error?: string };
        if (!response.ok) throw new Error(payload.error || (ru ? "Не удалось загрузить страницы." : "Could not load chapter pages."));
        if (!cancelled) setPages(Array.isArray(payload.pages) ? payload.pages : []);
      })
      .catch(reason => { if (!cancelled) setPageError(reason instanceof Error ? reason.message : "Reader error"); })
      .finally(() => { if (!cancelled) setPagesLoading(false); });
    return () => { cancelled = true; };
  }, [id, chapterId, ru]);

  useEffect(() => {
    if (!chapterId || !manga) return;
    try { window.localStorage.setItem("yubera:manga-progress:" + id, JSON.stringify({ chapterId, updatedAt: new Date().toISOString() })); } catch { /* Local progress is optional. */ }
  }, [chapterId, manga, id]);

  const chapterIndex = chapters.findIndex(chapter => chapter.id === chapterId);
  const currentChapter = chapters[chapterIndex];
  const changeChapter = (next: number) => {
    const target = chapters[next];
    if (!target) return;
    setChapterId(target.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <main className="min-h-screen bg-background pb-10 text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/95 px-3 py-3 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <button type="button" onClick={() => navigate({ to: "/", search: { section: "catalog" } })} aria-label={ru ? "Назад в каталог" : "Back to catalogue"} className="rounded-full border border-border p-2"><ArrowLeft className="h-4 w-4" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold sm:text-base">{manga?.title ?? (ru ? "Чтение манги" : "Manga reader")}</h1>
            <p className="text-[11px] text-muted-foreground">{currentChapter?.label ?? (ru ? "Загрузка…" : "Loading…")}</p>
          </div>
          <label className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
            <input type="checkbox" checked={fitWidth} onChange={event => setFitWidth(event.target.checked)} />
            {ru ? "По ширине" : "Fit width"}
          </label>
          {manga?.sourceUrl && <a href={manga.sourceUrl} target="_blank" rel="noreferrer" aria-label={ru ? "Открыть источник" : "Open source"} className="rounded-full border border-border p-2"><ExternalLink className="h-4 w-4" /></a>}
        </div>
      </header>

      <section className="mx-auto max-w-5xl space-y-4 px-3 py-5 sm:px-6">
        {loading ? <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><LoaderCircle className="h-5 w-5 animate-spin" />{ru ? "Загружаем главы…" : "Loading chapters…"}</div> : null}
        {error && <div role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm">{error}</div>}
        {!loading && !error && chapters.length === 0 && <div className="rounded-xl border border-border p-5 text-sm text-muted-foreground">{ru ? "В источнике не найдено глав на русском языке." : "No Russian chapters were found at this source."}</div>}
        {!loading && chapters.length > 0 && (
          <>
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card/60 p-3 sm:flex-row sm:items-center">
              <label className="min-w-0 flex-1 text-xs text-muted-foreground">{ru ? "Выбрать главу" : "Select chapter"}
                <select value={chapterId} onChange={event => setChapterId(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground">
                  {chapters.map(chapter => <option key={chapter.id} value={chapter.id}>{chapter.label}</option>)}
                </select>
              </label>
              <div className="flex items-center gap-2">
                <button type="button" disabled={chapterIndex <= 0} onClick={() => changeChapter(chapterIndex - 1)} className="flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 text-sm disabled:opacity-40"><ChevronLeft className="h-4 w-4" />{ru ? "Предыдущая" : "Previous"}</button>
                <button type="button" disabled={chapterIndex < 0 || chapterIndex >= chapters.length - 1} onClick={() => changeChapter(chapterIndex + 1)} className="flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 text-sm disabled:opacity-40">{ru ? "Следующая" : "Next"}<ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{pages.length ? (ru ? "Страниц: " : "Pages: ") + pages.length : ""}</span>
              <button type="button" onClick={() => setFitWidth(value => !value)} className="inline-flex items-center gap-1 sm:hidden"><RotateCcw className="h-3.5 w-3.5" />{fitWidth ? (ru ? "Оригинальный размер" : "Original size") : (ru ? "По ширине" : "Fit width")}</button>
            </div>
            {pagesLoading && <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><LoaderCircle className="h-5 w-5 animate-spin" />{ru ? "Загружаем страницы…" : "Loading pages…"}</div>}
            {pageError && <div role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm">{pageError}</div>}
            {pages.length > 0 && <div className="mx-auto flex flex-col items-center gap-0 bg-black">
              {pages.map((page, index) => <img key={page} src={page} alt={(ru ? "Страница " : "Page ") + (index + 1)} loading={index < 3 ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" className={fitWidth ? "block h-auto w-full max-w-4xl" : "block h-auto max-w-none"} />)}
            </div>}
            <div className="flex items-center justify-between gap-3">
              <button type="button" disabled={chapterIndex <= 0} onClick={() => changeChapter(chapterIndex - 1)} className="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-40">{ru ? "Предыдущая глава" : "Previous chapter"}</button>
              <button type="button" disabled={chapterIndex < 0 || chapterIndex >= chapters.length - 1} onClick={() => changeChapter(chapterIndex + 1)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40">{ru ? "Следующая глава" : "Next chapter"}</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
