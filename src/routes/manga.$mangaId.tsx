import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RotateCcw, Star } from "lucide-react";
import { useYumePreferences } from "@/data/preferences";

type Chapter = { id: string; label: string; number: string; volume: string | null; pages?: number; publishedAt?: string | null };
type Manga = { id: string; title: string; coverUrl: string | null; provider: string; sourceUrl: string };
export const Route = createFileRoute("/manga/$mangaId")({
  head: () => ({ meta: [{ title: "Чтение манги — Yubera" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: MangaPage,
});
function MangaPage(){\n const [reading,setReading]=useState(false);\n useEffect(()=>{const update=()=>setReading(new URLSearchParams(window.location.search).get("read")==="1");update();window.addEventListener("popstate",update);return()=>window.removeEventListener("popstate",update);},[]);\n return reading?<MangaReaderPage/>:<MangaDetailPage/>;\n}\n\nfunction MangaDetailPage(){\n const {language}=useYumePreferences();const ru=language==="ru";const {mangaId}=Route.useParams();const id=useMemo(()=>{try{return decodeURIComponent(mangaId)}catch{return ""}},[mangaId]);\n const [item,setItem]=useState<Record<string,unknown>|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState("");const [rating,setRating]=useState<number|null>(null);const [stats,setStats]=useState<{averageRating:number|null;voteCount:number;myRating:number|null}>({averageRating:null,voteCount:0,myRating:null});const [saving,setSaving]=useState(false);\n useEffect(()=>{let cancelled=false;const load=async()=>{try{const response=await fetch("/api/admin/manga-reader?action=info&id="+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store"});const data=await response.json() as {manga?:Record<string,unknown>;error?:string};if(!response.ok)throw new Error(data.error??"manga_unavailable");if(!cancelled)setItem(data.manga??null);const rr=await fetch("/api/manga-ratings?ids="+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store"});if(rr.ok){const values=await rr.json() as {items?:Array<{averageRating:number|null;voteCount:number;myRating:number|null}>};const first=values.items?.[0];if(first&&!cancelled){setStats({averageRating:first.averageRating,voteCount:first.voteCount,myRating:first.myRating});setRating(first.myRating);}}}catch(e){if(!cancelled)setError(e instanceof Error?e.message:"manga_unavailable");}finally{if(!cancelled)setLoading(false);}};void load();return()=>{cancelled=true;};},[id]);\n const saveRating=async()=>{if(!rating)return;setSaving(true);try{const response=await fetch("/api/manga-ratings",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({mangaId:id,rating})});const data=await response.json() as {averageRating:number|null;voteCount:number;myRating:number|null;error?:string};if(!response.ok)throw new Error(data.error??"rating_save_failed");setStats({averageRating:data.averageRating,voteCount:data.voteCount,myRating:data.myRating});}catch(e){setError(e instanceof Error?e.message:"rating_save_failed");}finally{setSaving(false);}};\n const title=typeof item?.title==="string"?item.title:"";const genres=Array.isArray(item?.genres)?item.genres.filter((x):x is string=>typeof x==="string"):[];const authors=Array.isArray(item?.authors)?item.authors.filter((x):x is string=>typeof x==="string"):[];const alternatives=Array.isArray(item?.alternativeTitles)?item.alternativeTitles.filter((x):x is string=>typeof x==="string"):[];const sourceRating=typeof item?.sourceRating==="number"?item.sourceRating:null;const description=typeof item?.description==="string"?item.description.trim():"";\n return <main className="min-h-screen bg-background pb-10 text-foreground"><header className="sticky top-0 z-30 border-b border-border/70 bg-background/95 px-3 py-3 backdrop-blur-xl"><div className="mx-auto flex max-w-4xl items-center gap-3"><a href="/" className="rounded-full border border-border p-2" aria-label={ru?"В каталог":"Catalogue"}><ArrowLeft className="h-4 w-4"/></a><h1 className="min-w-0 flex-1 truncate text-sm font-bold">{title|| (ru?"Информация о манге":"Manga details")}</h1></div></header><section className="mx-auto max-w-4xl space-y-5 px-4 py-6">{loading?<div className="py-16 text-center text-sm text-muted-foreground">{ru?"Загружаем информацию…":"Loading details…"}</div>:error?<div role="alert" className="rounded-xl border border-amber-400/30 p-4 text-sm">{error}</div>:item?<><div className="flex gap-4 sm:gap-6"><div className="w-32 shrink-0 overflow-hidden rounded-xl bg-card sm:w-48">{typeof item.coverUrl==="string"&&<img src={item.coverUrl} alt={title} className="h-auto w-full object-contain" referrerPolicy="no-referrer"/>}</div><div className="min-w-0 flex-1 space-y-3"><h2 className="text-xl font-bold sm:text-2xl">{title}</h2>{alternatives.length>0&&<p className="text-xs text-muted-foreground">{alternatives.slice(0,3).join(" · ")}</p>}{genres.length>0&&<div className="flex flex-wrap gap-1.5">{genres.map(g=><span key={g} className="rounded-full bg-card px-2.5 py-1 text-[11px] text-muted-foreground">{g}</span>)}</div>}<div className="space-y-1 text-xs text-muted-foreground">{typeof item.status==="string"&&<p>{ru?"Статус: ":"Status: "}{String(item.status)}</p>}{typeof item.year==="number"&&<p>{ru?"Год: ":"Year: "}{String(item.year)}</p>}{authors.length>0&&<p>{ru?"Авторы: ":"Authors: "}{authors.join(", ")}</p>}{typeof item.kind==="string"&&item.kind!=="unknown"&&<p>{ru?"Тип: ":"Type: "}{String(item.kind)}</p>}{typeof item.ageRating==="string"&&<p>{ru?"Возрастной рейтинг: ":"Age rating: "}{String(item.ageRating)}</p>}<p>{ru?"Глав: ":"Chapters: "}{String(item.chapterCount??0)}</p>{typeof item.latestChapter==="string"&&<p>{ru?"Последняя глава: ":"Latest chapter: "}{item.latestChapter}</p>}</div></div></div>{description&&<section className="space-y-2"><h3 className="font-semibold">{ru?"Описание":"Description"}</h3><p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{description}</p></section>}<section className="space-y-3 rounded-2xl border border-border bg-card/60 p-4"><h3 className="font-semibold">{ru?"Оценки":"Ratings"}</h3><div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-xs text-muted-foreground">{ru?"Оценка Yubera":"Yubera rating"}</p><p className="mt-1 flex items-center gap-1"><Star className="h-4 w-4 fill-amber-400 text-amber-400"/>{stats.averageRating?.toFixed(1)??"0"} <span className="text-xs text-muted-foreground">({stats.voteCount})</span></p></div>{sourceRating!==null&&<div><p className="text-xs text-muted-foreground">{ru?"Оценка источника":"Source rating"}</p><p className="mt-1 flex items-center gap-1"><Star className="h-4 w-4 fill-amber-400 text-amber-400"/>{sourceRating.toFixed(1)}{typeof item.sourceRatingCount==="number"&&<span className="text-xs text-muted-foreground">({String(item.sourceRatingCount)})</span>}</p></div>}</div><div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-xs text-muted-foreground">{ru?"Ваша оценка:":"Your rating:"}</span>{Array.from({length:10},(_,i)=>i+1).map(value=><button key={value} type="button" onClick={()=>setRating(value)} aria-label={String(value)} aria-pressed={rating===value} className={`h-8 w-8 rounded-md border text-xs ${rating===value?"border-primary bg-primary text-primary-foreground":"border-border"}`}>{value}</button>)}<button type="button" disabled={!rating||saving} onClick={()=>void saveRating()} className="ml-auto rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{saving?(ru?"Сохраняем…":"Saving…"):(ru?"Оценить":"Rate")}</button></div></section><a href={"/manga/"+encodeURIComponent(id)+"?read=1"} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground"><BookOpen className="h-4 w-4"/>{ru?"Читать":"Read"}</a></>:null}</section></main>;\n}\n\nfunction MangaReaderPage() {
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
        if (!response.ok || payload.isAdmin !== true) throw new Error(payload.error === "admin_required" ? (ru ? "Доступно только администраторам." : "Administrator access is required.") : payload.error || (ru ? "Не удалось открыть список глав." : "Could not load chapters."));
        if (cancelled) return;
        setManga(payload.manga ?? null); setChapters(Array.isArray(payload.chapters) ? payload.chapters : []);
        let savedChapter = "";
        try {
          const saved = window.localStorage.getItem("yubera:manga-progress:v2:" + id);
          savedChapter = saved ? (JSON.parse(saved) as { chapterId?: string }).chapterId ?? "" : "";
        } catch { /* Ignore malformed local progress and start from the first chapter. */ }
        const initial = payload.chapters?.find(chapter => chapter.id === savedChapter)?.id ?? payload.chapters?.[0]?.id ?? "";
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
    try { window.localStorage.setItem("yubera:manga-progress:v2:" + id, JSON.stringify({ chapterId, updatedAt: new Date().toISOString() })); } catch { /* Local progress is optional. */ }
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
          <button type="button" onClick={() => { window.location.href = "/manga/" + encodeURIComponent(id); }} aria-label={ru ? "Назад в каталог" : "Back to catalogue"} className="rounded-full border border-border p-2"><ArrowLeft className="h-4 w-4" /></button>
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
