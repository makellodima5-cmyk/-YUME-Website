import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Header } from "@/components/yume/Header";
import { UserAnimeRating } from "@/components/yume/UserAnimeRating";
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RotateCcw } from "lucide-react";
import { useYumePreferences } from "@/data/preferences";

type Chapter = { id: string; label: string; number: string; volume: string | null; pages?: number; publishedAt?: string | null };
type Manga = { id: string; title: string; coverUrl: string | null; provider: string; sourceUrl: string };
export const Route = createFileRoute("/manga/$mangaId")({
  head: () => ({ meta: [{ title: "Чтение манги — Yubera" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: MangaPage,
});
function MangaPage(){
 const search=Route.useSearch() as {read?:string};
 return search.read==="1"?<MangaReaderPage/>:<MangaDetailPage/>;
}

function MangaDetailPage(){
 const {language}=useYumePreferences();const ru=language==="ru";const {mangaId}=Route.useParams();const navigate=useNavigate();const id=useMemo(()=>{try{return decodeURIComponent(mangaId)}catch{return ""}},[mangaId]);
 const [descriptionExpanded,setDescriptionExpanded]=useState(false);const [progress,setProgress]=useState(0);
 useEffect(()=>{const controller=new AbortController();fetch("/api/manga-progress?mangaId="+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store",signal:controller.signal}).then(r=>r.ok?r.json():null).then(data=>{if(!controller.signal.aborted&&data?.progress)setProgress(Number(data.progress.chapter_index)||0);}).catch(()=>undefined);return()=>controller.abort();},[id]);
 const [item,setItem]=useState<Record<string,unknown>|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 useEffect(()=>{const controller=new AbortController();setLoading(true);setError("");fetch("/api/admin/manga-reader?action=info&id="+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store",signal:controller.signal}).then(async response=>{const data=await response.json() as {manga?:Record<string,unknown>;error?:string};if(!response.ok)throw new Error(data.error??"manga_unavailable");if(!controller.signal.aborted)setItem(data.manga??null);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"manga_unavailable");}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();},[id]);
 const title=typeof item?.title==="string"?item.title:"";const genres=Array.isArray(item?.genres)?item.genres.filter((x):x is string=>typeof x==="string"):[];const authors=Array.isArray(item?.authors)?item.authors.filter((x):x is string=>typeof x==="string"):[];const sourceRating=typeof item?.sourceRating==="number"?item.sourceRating:null;const description=typeof item?.description==="string"?item.description.trim():"";
 return <div className="min-h-screen bg-background pb-10 text-foreground"><Header setView={()=>navigate({to:"/",search:{section:"catalog"}})} variant="detail"/><main id="main-content" className="mx-auto max-w-4xl space-y-5 px-4 pb-12 pt-[78px]">{loading?<div className="py-16 text-center text-sm text-muted-foreground">{ru?"Загружаем информацию…":"Loading details…"}</div>:error?<div role="alert" className="rounded-xl border border-amber-400/30 p-4 text-sm">{error}</div>:item?<><div className="flex justify-center"><div className="w-[min(58vw,240px)] overflow-hidden rounded-xl bg-card shadow-lg">{typeof item.coverUrl==="string"&&<img src={item.coverUrl} alt={title} loading="eager" decoding="async" className="block h-auto w-full object-contain" referrerPolicy="no-referrer"/>}</div></div>
 <div className="flex min-w-0 items-center gap-3"><h2 className="min-w-0 flex-1 text-xl font-bold sm:text-2xl">{title}</h2><Link to="/manga/$mangaId" params={{mangaId}} search={{read:"1"}} className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm transition hover:brightness-110 active:scale-[.98]"><BookOpen className="h-4 w-4"/>{ru?"Читать":"Read"}<span className="rounded-md bg-black/15 px-2 py-1 text-xs tabular-nums">{progress} / {String(item.chapterCount??0)}</span></Link></div>
 <p className="text-xs text-muted-foreground">{[item.publisher,authors[0],item.artist??authors[1]].filter(v=>typeof v==="string"&&v.trim()).join(" · ")}</p>
 {genres.length>0&&<p className="text-sm text-muted-foreground">{genres.join(" · ")}</p>}
 <div className="space-y-1 text-xs text-muted-foreground">{typeof item.status==="string"&&<p>{ru?"Статус: ":"Status: "}{String(item.status)}</p>}{typeof item.year==="number"&&<p>{ru?"Год: ":"Year: "}{String(item.year)}</p>}{typeof item.kind==="string"&&item.kind!=="unknown"&&<p>{ru?"Тип: ":"Type: "}{String(item.kind)}</p>}{typeof item.ageRating==="string"&&<p>{ru?"Возрастной рейтинг: ":"Age rating: "}{String(item.ageRating)}</p>}{typeof item.latestChapter==="string"&&<p>{ru?"Последняя глава: ":"Latest chapter: "}{item.latestChapter}</p>}</div>{description&&<section className="space-y-2"><h3 className="font-semibold">{ru?"Описание":"Description"}</h3><p className={`whitespace-pre-line text-sm leading-relaxed text-muted-foreground ${descriptionExpanded?"":"line-clamp-5"}`}>{description}</p>{description.length>260&&<button type="button" onClick={()=>setDescriptionExpanded(v=>!v)} className="text-sm font-medium text-primary">{descriptionExpanded?(ru?"Свернуть":"Collapse"):(ru?"Развернуть":"Expand")}</button>}</section>}<section className="space-y-2 rounded-2xl border border-border bg-card/60 p-4"><h3 className="font-semibold">{ru?"Информация":"Information"}</h3><div className="grid grid-cols-2 gap-3 text-sm">{[[ru?"Тип":"Type",item.kind],[ru?"Статус":"Status",item.status],[ru?"Количество глав":"Chapter count",item.chapterCount],[ru?"Год":"Year",item.year],[ru?"Возрастной рейтинг":"Age rating",item.ageRating],[ru?"Издательство":"Publisher",item.publisher],[ru?"Дополнительно":"Additional information",item.extraInfo]].filter(([,v])=>v!==null&&v!==undefined&&v!=="").map(([label,value])=><div key={String(label)} className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-0.5 break-words">{String(value)}</p></div>)}</div></section><section className="space-y-1 rounded-2xl border border-border bg-card/60 p-4"><h3 className="font-semibold">{ru?"Оценка источника":"Source rating"}</h3><p className="text-sm text-muted-foreground">{sourceRating===null?"—":sourceRating.toFixed(1)}{typeof item.sourceRatingCount==="number"?" · "+String(item.sourceRatingCount):""}</p></section><UserAnimeRating mangaId={id} language={ru?"ru":"en"}/></>:null}</main></div>;
}

function MangaReaderPage() {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const { mangaId } = Route.useParams();
  const id = useMemo(() => { try { return decodeURIComponent(mangaId); } catch { return ""; } }, [mangaId]);
  const [manga, setManga] = useState<Manga | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [restoreScrollY, setRestoreScrollY] = useState(0);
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
          const progressResponse = await fetch("/api/manga-progress?mangaId=" + encodeURIComponent(id), { credentials:"same-origin", cache:"no-store" });
          const progressPayload = progressResponse.ok ? await progressResponse.json() as {progress?:{chapter_id?:string;scroll_y?:number}} : null;
          savedChapter = progressPayload?.progress?.chapter_id ?? "";
          setRestoreScrollY(Math.max(0,Number(progressPayload?.progress?.scroll_y)||0));
        } catch { /* Fall back to the local reader position if the progress API is unavailable. */ }
        if (!savedChapter) {
          try { const saved = window.localStorage.getItem("yubera:manga-progress:v2:" + id); savedChapter = saved ? (JSON.parse(saved) as { chapterId?: string }).chapterId ?? "" : ""; }
          catch { /* Ignore malformed local progress and start from the first chapter. */ }
        }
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
    try { window.localStorage.setItem("yubera:manga-progress:v2:" + id, JSON.stringify({ chapterId, chapterIndex: chapterIndex + 1, updatedAt: new Date().toISOString() })); } catch { /* Local progress is optional. */ }
    void fetch("/api/manga-progress", { method:"POST", credentials:"same-origin", cache:"no-store", headers:{"Content-Type":"application/json"}, body:JSON.stringify({mangaId:id,chapterId,chapterIndex:Math.max(0,chapterIndex+1),pageIndex:0,scrollY:0}) }).catch(()=>undefined);
  }, [chapterId, manga, id, chapters]);

  const chapterIndex = chapters.findIndex(chapter => chapter.id === chapterId);
  const currentChapter = chapters[chapterIndex];
  useEffect(() => { if (!pages.length || restoreScrollY <= 0) return; const frame = window.requestAnimationFrame(() => { window.scrollTo({ top: restoreScrollY, behavior: "auto" }); setRestoreScrollY(0); }); return () => window.cancelAnimationFrame(frame); }, [pages.length, restoreScrollY]);
  useEffect(() => { if (!chapterId || !manga || chapterIndex < 0) return; let timer: number | undefined; const persist = () => { if (timer !== undefined) window.clearTimeout(timer); timer = window.setTimeout(() => { void fetch("/api/manga-progress", { method:"POST", credentials:"same-origin", cache:"no-store", headers:{"Content-Type":"application/json"}, body:JSON.stringify({mangaId:id,chapterId,chapterIndex:chapterIndex+1,pageIndex:Math.floor(window.scrollY/Math.max(1,window.innerHeight)),scrollY:Math.max(0,Math.floor(window.scrollY))}) }).catch(()=>undefined); }, 800); }; window.addEventListener("scroll",persist,{passive:true}); return () => { window.removeEventListener("scroll",persist); if(timer!==undefined)window.clearTimeout(timer); }; }, [chapterId,manga,id,chapterIndex]);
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
          <Link to="/manga/$mangaId" params={{mangaId:id}} aria-label={ru ? "Назад к манге" : "Back to manga"} className="rounded-full border border-border p-2"><ArrowLeft className="h-4 w-4" /></Link>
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
