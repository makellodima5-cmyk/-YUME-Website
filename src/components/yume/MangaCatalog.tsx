import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDownWideNarrow, BookOpen, CheckCircle2, ChevronDown, Search, Tags, Star } from "lucide-react";
import type { MangaImportRecord } from "@/data/manga-catalog.shared";

type MangaItem = MangaImportRecord;
type Props = { language: string };
type Tab = "all" | "popular" | "new" | "completed";
type Sort = "recent" | "rating" | "chapters" | "title" | "year";
function isCompleted(item:Pick<MangaImportRecord,"status">){return item.status==="completed";}
function timestamp(value:string|null|undefined){const n=value?Date.parse(value):NaN;return Number.isFinite(n)?n:0;}
export type MangaCatalogCardItem = Pick<MangaImportRecord, "id" | "title" | "coverUrl" | "genres" | "status" | "sourceRating">;

export function MangaCatalogCard({item,ru,rating}:{item:MangaCatalogCardItem;ru:boolean;rating:number|null}){
 const [failed,setFailed]=useState(false);
 const displayRating=rating??item.sourceRating;
 const genres=item.genres.filter(Boolean).slice(0,2).join(" · ");
 const status=isCompleted(item)?(ru?"Завершена":"Completed"):item.status==="ongoing"?(ru?"Выходит":"Ongoing"):"";
 return <Link to="/manga/$mangaId" params={{mangaId:item.id}} onClick={() => { try { window.sessionStorage.setItem("yubera-catalog-content-mode", "manga"); } catch { /* Optional navigation hint. */ } }} className="group flex min-w-0 h-[142px] overflow-hidden rounded-xl border border-border/70 bg-card/70 text-left transition-[opacity,transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-[166px]">
  <div className="relative h-full w-[39%] shrink-0 overflow-hidden rounded-r-lg bg-[#202027]">
   {item.coverUrl&&!failed?<img src={item.coverUrl} alt={item.title} loading="lazy" decoding="async" referrerPolicy="strict-origin-when-cross-origin" onError={()=>setFailed(true)} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"/>:<div className="flex h-full items-center justify-center"><BookOpen className="h-7 w-7 text-muted-foreground/50"/></div>}
  </div>
  <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2 sm:p-2.5">
   <h2 className="line-clamp-2 text-xs font-bold leading-snug text-foreground sm:text-sm">{item.title}</h2>
   {genres&&<p className="line-clamp-2 text-[10px] leading-snug text-muted-foreground sm:text-[11px]">{genres}</p>}
   <div className="mt-auto flex items-center gap-1 text-[11px] text-foreground">
    <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400"/>
    <span className="tabular-nums">{displayRating==null?"0":displayRating.toFixed(1)}</span>
   </div>
   {status&&<span className="flex items-center gap-1 truncate text-[10px] text-muted-foreground"><CheckCircle2 className="h-3 w-3 shrink-0"/>{status}</span>}
  </div>
 </Link>;
}
export function MangaCatalog({language}:Props){
 const ru=language==="ru";
 const [items,setItems]=useState<MangaItem[]>([]);
 const [userRatings,setUserRatings]=useState<Record<string,number>>({});
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [draftQuery,setDraftQuery]=useState("");
 const [query,setQuery]=useState("");
 const [tab,setTab]=useState<Tab>("all");
 const [genre,setGenre]=useState("");
 const [sort,setSort]=useState<Sort>("recent");
 const [openDropdown,setOpenDropdown]=useState<"genre"|"sort"|null>(null);
 useEffect(()=>{let cancelled=false;const load=async()=>{setLoading(true);setError("");try{
  const response=await fetch("/api/admin/manga-import",{credentials:"same-origin",cache:"no-store"});
  const payload=await response.json().catch(()=>({})) as {items?:unknown;error?:string;isAdmin?:boolean};
  if(!response.ok||payload.isAdmin!==true)throw new Error(payload.error==="admin_required"?(ru?"Доступно только администраторам Telegram.":"Telegram administrator access is required."):(ru?"Не удалось загрузить каталог манги.":"Could not load manga catalogue."));
  const next=Array.isArray(payload.items)?payload.items.filter((v):v is MangaItem=>Boolean(v&&typeof v==="object"&&typeof (v as MangaItem).id==="string"&&typeof (v as MangaItem).title==="string")):[];
  if(!cancelled)setItems(next);
 }catch(e){if(!cancelled)setError(e instanceof Error?e.message:(ru?"Ошибка загрузки каталога.":"Catalogue loading failed."));}finally{if(!cancelled)setLoading(false);}};
 void load();return()=>{cancelled=true;};},[ru]);
 const genres=useMemo(()=>[...new Set(items.flatMap(i=>i.genres).filter(Boolean))].sort((a,b)=>a.localeCompare(b,ru?"ru":"en")),[items,ru]);
 const visible=useMemo(()=>{
  const needle=query.trim().toLocaleLowerCase(ru?"ru-RU":"en-US");
  let result=items.filter(item=>{
   const text=[item.title,...item.alternativeTitles,...item.authors,...item.genres].join(" ").toLocaleLowerCase(ru?"ru-RU":"en-US");
   const freshAt=timestamp(item.latestChapterAt);
   const popular=(item.sourcePopularity??0)>0;
   return (!needle||text.includes(needle))&&(!genre||item.genres.includes(genre))&&(tab!=="completed"||isCompleted(item))&&(tab!=="new"||freshAt>0&&Date.now()-freshAt<=1000*60*60*24*45)&&(tab!=="popular"||popular);
  });
  result=[...result];
  if(tab==="popular")result.sort((a,b)=>{
   const av=a.sourcePopularity??0,bv=b.sourcePopularity??0,ar=a.sourcePopularityType==="rank",br=b.sourcePopularityType==="rank";
   if(ar&&br)return av-bv;if(ar!==br)return ar?-1:1;return bv-av;
  });
  else if(sort==="rating")result.sort((a,b)=>(userRatings[b.id]??b.sourceRating??-1)-(userRatings[a.id]??a.sourceRating??-1));
  else if(sort==="chapters")result.sort((a,b)=>b.chapterCount-a.chapterCount);
  else if(sort==="title")result.sort((a,b)=>a.title.localeCompare(b.title,ru?"ru":"en"));
  else if(sort==="year")result.sort((a,b)=>(b.year??0)-(a.year??0));
  else result.sort((a,b)=>timestamp(b.latestChapterAt)-timestamp(a.latestChapterAt)||timestamp(b.sourceUpdatedAt)-timestamp(a.sourceUpdatedAt));
  return result;
 },[items,query,genre,tab,sort,ru,userRatings]);
 useEffect(()=>{if(!items.length)return;const controller=new AbortController();const load=async()=>{const next:Record<string,number>={};for(let offset=0;offset<items.length;offset+=100){const ids=items.slice(offset,offset+100).map(item=>item.id);const response=await fetch("/api/manga-ratings?ids="+encodeURIComponent(ids.join(",")),{credentials:"same-origin",cache:"no-store",signal:controller.signal});if(!response.ok)continue;const payload=await response.json() as {items?:Array<{id:string;myRating:number|null}>};for(const row of payload.items??[])if(typeof row.myRating==="number")next[row.id]=row.myRating;}if(!controller.signal.aborted)setUserRatings(next);};void load().catch(()=>undefined);return()=>controller.abort();},[items]);
 const sortOptions:[Sort,string][]=[["recent",ru?"Сначала новые":"Newest"],["rating",ru?"По рейтингу":"By rating"],["chapters",ru?"По главам":"By chapters"],["title",ru?"По названию":"By title"],["year",ru?"По году":"By year"]];
 const tabs:[Tab,string][]=[["all",ru?"Все":"All"],["popular",ru?"Популярные":"Popular"],["new",ru?"Новинки":"New"],["completed",ru?"Завершенные":"Completed"]];
 return <section aria-label={ru?"Каталог манги":"Manga catalogue"} className="space-y-3">
  <form role="search" onSubmit={e=>{e.preventDefault();setQuery(draftQuery.trim());(e.currentTarget.querySelector("input") as HTMLInputElement|null)?.blur();}} className="flex h-10 items-center rounded-xl border border-white/10 bg-card shadow-lg shadow-black/10 focus-within:border-primary/60">
   <Search className="ml-3 h-4 w-4 shrink-0 text-muted-foreground"/><input value={draftQuery} onChange={e=>setDraftQuery(e.target.value)} placeholder={ru?"Поиск манги":"Search manga"} aria-label={ru?"Поиск манги":"Search manga"} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground"/>
   {draftQuery&&<button type="button" onClick={()=>{setDraftQuery("");setQuery("");}} aria-label={ru?"Очистить поиск":"Clear search"} className="px-3 text-muted-foreground">×</button>}
  </form>
  <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label={ru?"Разделы каталога манги":"Manga catalogue sections"}>
   {tabs.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)} className={`min-w-0 whitespace-nowrap rounded-lg border px-1 py-2 text-[10px] font-semibold transition-colors sm:px-2 sm:text-xs ${tab===id?"border-primary bg-primary text-primary-foreground":"border-border bg-card/70 text-muted-foreground"}`}>{label}</button>)}
  </div>
  <div className="grid grid-cols-2 gap-2">
   <div className="relative min-w-0">
    <button type="button" aria-expanded={openDropdown==="genre"} onClick={()=>setOpenDropdown(v=>v==="genre"?null:"genre")} className="flex h-9 w-full min-w-0 items-center gap-1.5 rounded-lg border border-border bg-card/70 px-2 text-left transition-colors duration-200 hover:border-primary/50"><Tags className="h-3.5 w-3.5 shrink-0 text-muted-foreground"/><span className="shrink-0 text-xs">{ru?"Жанры":"Genres"}</span><span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">{genre|| (ru?"Все":"All")}</span><ChevronDown className={`h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-200 ${openDropdown==="genre"?"rotate-180":""}`}/></button>
    <div role="listbox" aria-label={ru?"Выбрать жанр":"Choose genre"} className={`absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl transition-[opacity,transform] duration-200 origin-top ${openDropdown==="genre"?"translate-y-0 scale-100 opacity-100":"pointer-events-none -translate-y-1 scale-[.98] opacity-0"}`}>
     {[["",ru?"Все жанры":"All genres"],...genres.map(value=>[value,value] as [string,string])].map(([value,label])=><button key={value||"all"} type="button" role="option" aria-selected={genre===value} onClick={()=>{setGenre(value);setOpenDropdown(null);}} className={`flex min-h-9 w-full items-center rounded-lg px-2 text-left text-xs transition-colors hover:bg-accent ${genre===value?"bg-primary/10 text-primary":"text-foreground"}`}>{label}</button>)}
    </div>
   </div>
   <div className="relative min-w-0">
    <button type="button" aria-expanded={openDropdown==="sort"} onClick={()=>setOpenDropdown(v=>v==="sort"?null:"sort")} className="flex h-9 w-full min-w-0 items-center gap-1.5 rounded-lg border border-border bg-card/70 px-2 text-left transition-colors duration-200 hover:border-primary/50"><ArrowDownWideNarrow className="h-3.5 w-3.5 shrink-0 text-muted-foreground"/><span className="shrink-0 text-xs">{ru?"Сортировка":"Sort"}</span><span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">{sortOptions.find(([value])=>value===sort)?.[1]}</span><ChevronDown className={`h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-200 ${openDropdown==="sort"?"rotate-180":""}`}/></button>
    <div role="listbox" aria-label={ru?"Выбрать сортировку":"Choose sort order"} className={`absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl transition-[opacity,transform] duration-200 origin-top ${openDropdown==="sort"?"translate-y-0 scale-100 opacity-100":"pointer-events-none -translate-y-1 scale-[.98] opacity-0"}`}>
     {sortOptions.map(([value,label])=><button key={value} type="button" role="option" aria-selected={sort===value} onClick={()=>{setSort(value);setOpenDropdown(null);}} className={`flex min-h-9 w-full items-center rounded-lg px-2 text-left text-xs transition-colors hover:bg-accent ${sort===value?"bg-primary/10 text-primary":"text-foreground"}`}>{label}</button>)}
    </div>
   </div>
  </div>
  <p className="px-1 text-xs text-muted-foreground" role="status" aria-live="polite">{loading?(ru?"Загружаем каталог манги…":"Loading manga catalogue…"):(ru?`Найдено: ${visible.length}`:`Found: ${visible.length}`)}</p>
  {error&&<div role="alert" className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{error}</div>}
  {loading?<div className="grid grid-cols-2 gap-2">{Array.from({length:6},(_,i)=><div key={i} className="h-[142px] animate-pulse rounded-xl bg-white/5"/>)}</div>:visible.length===0?<div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">{ru?"По заданным условиям ничего не найдено.":"No manga match these filters."}</div>:<div className="grid grid-cols-2 gap-2">{visible.map(item=><MangaCatalogCard key={item.id} item={item} ru={ru} rating={userRatings[item.id]??null}/>)}</div>}
 </section>;
}
