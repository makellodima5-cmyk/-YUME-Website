import { useEffect, useMemo, useState } from "react";
import { ArrowDownWideNarrow, BookOpen, CheckCircle2, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import type { MangaImportRecord } from "@/data/manga-catalog.shared";

type MangaItem = MangaImportRecord;
type Props = { language: string };
type Tab = "all" | "popular" | "new" | "completed";
type Sort = "recent" | "chapters" | "title" | "year";

const PROVIDERS: Record<MangaItem["provider"], string> = {
  mangalib: "MangaLib",
  remanga: "ReManga",
  comick: "Comick",
  mangadex: "MangaDex",
};

function isCompleted(item: MangaItem): boolean {
  const value = (item.status ?? "").toLocaleLowerCase("ru-RU");
  return /заверш|completed|complete|finished|ended/.test(value);
}

function MangaPoster({ item }: { item: MangaItem }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-[#202027]">
      {item.coverUrl && !failed ? (
        <img
          src={item.coverUrl}
          alt={item.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="strict-origin-when-cross-origin"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.035]"
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center text-muted-foreground">
          <BookOpen className="h-8 w-8 opacity-45" />
          <span className="text-xs">{item.title}</span>
        </div>
      )}
      <span className="absolute left-2 top-2 rounded-md border border-white/10 bg-black/70 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur">
        {item.kind === "manhwa" ? "МАНХВА" : item.kind === "manhua" ? "МАНЬХУА" : item.kind === "comic" ? "КОМИКС" : "МАНГА"}
      </span>
    </div>
  );
}

export function MangaCatalog({ language }: Props) {
  const ru = language === "ru";
  const [items, setItems] = useState<MangaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [genre, setGenre] = useState("");
  const [sort, setSort] = useState<Sort>("recent");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/admin/manga-import", { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as { items?: unknown; error?: string; isAdmin?: boolean };
        if (!response.ok || payload.isAdmin !== true) throw new Error(payload.error === "admin_password_required"
          ? (ru ? "Подтверди права администратора, чтобы открыть каталог манги." : "Confirm administrator access to open the manga catalogue.")
          : (ru ? "Не удалось загрузить каталог манги." : "Could not load the manga catalogue."));
        const next = Array.isArray(payload.items) ? payload.items.filter((item): item is MangaItem =>
          Boolean(item && typeof item === "object" && typeof (item as MangaItem).id === "string" && typeof (item as MangaItem).title === "string" && typeof (item as MangaItem).provider === "string")
        ) : [];
        if (!cancelled) setItems(next);
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : (ru ? "Ошибка загрузки каталога." : "Catalogue loading failed."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [ru]);

  const genres = useMemo(() => [...new Set(items.flatMap(item => item.genres).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, ru ? "ru" : "en")), [items, ru]);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(ru ? "ru-RU" : "en-US");
    let result = items.filter(item => {
      const matchesQuery = !needle || [item.title, ...item.alternativeTitles, ...item.authors, ...item.genres]
        .some(value => value.toLocaleLowerCase(ru ? "ru-RU" : "en-US").includes(needle));
      const matchesGenre = !genre || item.genres.includes(genre);
      const matchesTab = tab === "all" || tab === "popular" || (tab === "new" && Boolean(item.importedAt)) || (tab === "completed" && isCompleted(item));
      return matchesQuery && matchesGenre && matchesTab;
    });
    if (tab === "popular") result = [...result].sort((a, b) => b.chapterCount - a.chapterCount);
    else if (sort === "chapters") result = [...result].sort((a, b) => b.chapterCount - a.chapterCount);
    else if (sort === "title") result = [...result].sort((a, b) => a.title.localeCompare(b.title, ru ? "ru" : "en"));
    else if (sort === "year") result = [...result].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    else result = [...result].sort((a, b) => Date.parse(b.importedAt) - Date.parse(a.importedAt));
    if (tab === "new") result = result.filter(item => Date.now() - Date.parse(item.importedAt) <= 1000 * 60 * 60 * 24 * 30);
    return result;
  }, [items, query, genre, tab, sort, ru]);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "all", label: ru ? "Все" : "All" },
    { id: "popular", label: ru ? "Популярные" : "Popular" },
    { id: "new", label: ru ? "Новинки" : "New" },
    { id: "completed", label: ru ? "Завершённые" : "Completed" },
  ];

  return (
    <section aria-label={ru ? "Каталог манги" : "Manga catalogue"} className="space-y-4">
      <form role="search" onSubmit={event => event.preventDefault()} className="flex h-11 items-center rounded-xl border border-white/10 bg-card shadow-lg shadow-black/10 focus-within:border-primary/60">
        <Search className="ml-3 h-4 w-4 shrink-0 text-muted-foreground" />
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder={ru ? "Название, автор или жанр манги" : "Manga title, author or genre"} aria-label={ru ? "Поиск манги" : "Search manga"} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground" />
        {query && <button type="button" aria-label={ru ? "Очистить поиск" : "Clear search"} onClick={() => setQuery("")} className="rounded-full p-1.5 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
      </form>

      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label={ru ? "Разделы каталога манги" : "Manga catalogue sections"}>
        {tabs.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}
            className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors duration-200 ${tab === item.id ? "border-primary bg-primary text-primary-foreground shadow-[0_3px_14px_rgba(244,119,36,0.2)]" : "border-border bg-card/70 text-muted-foreground hover:text-foreground"}`}>{item.label}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-between">
        <label className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-border bg-card/70 px-3 text-sm">
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-muted-foreground">{ru ? "Жанры" : "Genres"}</span>
          <select value={genre} onChange={event => setGenre(event.target.value)} aria-label={ru ? "Фильтр по жанру" : "Filter by genre"} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none">
            <option value="">{ru ? "Все" : "All"}</option>
            {genres.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </label>
        <label className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-border bg-card/70 px-3 text-sm">
          <ArrowDownWideNarrow className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-muted-foreground">{ru ? "Сортировка" : "Sort"}</span>
          <select value={sort} onChange={event => setSort(event.target.value as Sort)} aria-label={ru ? "Сортировка манги" : "Sort manga"} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none">
            <option value="recent">{ru ? "Сначала новые" : "Newest first"}</option>
            <option value="chapters">{ru ? "По главам" : "By chapters"}</option>
            <option value="title">{ru ? "По названию" : "By title"}</option>
            <option value="year">{ru ? "По году" : "By year"}</option>
          </select>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </label>
      </div>

      <p className="px-1 text-xs text-muted-foreground" role="status" aria-live="polite">
        {loading ? (ru ? "Загружаем каталог манги…" : "Loading manga catalogue…") : (ru ? `Найдено: ${visible.length}` : `Found: ${visible.length}`)}
      </p>
      {error && <div role="alert" className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{error}</div>}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[2/3] animate-pulse rounded-xl bg-white/5" />)}
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
          {items.length === 0 ? (ru ? "Каталог пока пуст. Сначала импортируй мангу через панель администратора." : "The catalogue is empty. Import manga from the admin panel first.") : (ru ? "По заданным условиям ничего не найдено." : "No manga match these filters.")}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {visible.map(item => (
            <article key={item.id} className="group min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card/70 transition-colors hover:border-primary/50">
              <MangaPoster item={item} />
              <div className="p-2.5 sm:p-3">
                <a href={"/manga/" + encodeURIComponent(item.id)} className="block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><h2 className="line-clamp-2 min-h-10 text-sm font-bold leading-snug text-foreground hover:text-primary">{item.title}</h2></a>
                <p className="mt-1 line-clamp-2 min-h-8 text-[11px] leading-relaxed text-muted-foreground">{item.genres.slice(0, 3).join(" · ") || (ru ? "Жанры не указаны" : "No genres listed")}</p>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate">{PROVIDERS[item.provider]}</span>
                  <span className="shrink-0 tabular-nums">{item.chapterCount} {ru ? "гл." : "ch."}</span>
                </div>
                {isCompleted(item) && <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300"><CheckCircle2 className="h-3 w-3" />{ru ? "Завершена" : "Completed"}</span>}
                <div className="mt-2 flex items-center justify-between gap-2"><a href={"/manga/" + encodeURIComponent(item.id)} className="text-[11px] font-semibold text-primary underline-offset-2 hover:underline">{ru ? "Читать" : "Read"}</a><a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground underline-offset-2 hover:underline">{ru ? "Источник" : "Source"}</a></div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
