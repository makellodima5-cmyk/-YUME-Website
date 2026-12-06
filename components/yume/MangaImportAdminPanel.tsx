import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { MangaProvider, MangaSearchItem } from "@/data/manga-catalog.shared";

type ProviderResult = { provider: MangaProvider; items: MangaSearchItem[]; error: string | null };
type ImportedManga = Omit<MangaSearchItem, "imported"> & { importedAt: string };
type AnimeOption = { id: string; title: string; englishTitle?: string; original?: string };
type Props = { language: string };

const PROVIDERS: Record<MangaProvider, string> = {
  mangalib: "MangaLib",
  remanga: "ReManga",
  comick: "Comick",
  mangadex: "MangaDex",
};

async function requestJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "HTTP " + response.status);
  return payload;
}

export function MangaImportAdminPanel({ language }: Props) {
  const ru = language === "ru";
  const [query, setQuery] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderResult[]>([]);
  const [items, setItems] = useState<ImportedManga[]>([]);
  const [animeOptions, setAnimeOptions] = useState<AnimeOption[]>([]);
  const [animeSearch, setAnimeSearch] = useState("");
  const [message, setMessage] = useState("");
  const [deleteQuery, setDeleteQuery] = useState("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [editingItem, setEditingItem] = useState<ImportedManga | null>(null);
  const [metadataDraft, setMetadataDraft] = useState({title:"",description:"",genres:"",publisher:"",author:"",artist:"",year:"",ageRating:"",extraInfo:"",animeIds:[] as string[]});
  const [savingMetadata, setSavingMetadata] = useState(false);
  const beginEdit = (item: ImportedManga) => { setEditingItem(item); const m=item.manualMetadata??{}; setMetadataDraft({title:m.title??"",description:m.description??"",genres:m.genres?.join(", ")??"",publisher:m.publisher??"",author:m.author??"",artist:m.artist??"",year:m.year==null?"":String(m.year),ageRating:m.ageRating??"",extraInfo:m.extraInfo??"",animeIds:Array.isArray(item.manualAnimeIds)?item.manualAnimeIds:[]}); setAnimeSearch(""); };
  const saveMetadata = async () => { if(!editingItem)return;setSavingMetadata(true);setMessage("");try{const payload=await requestJson("/api/admin/manga-import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"update-metadata",id:editingItem.id,metadata:metadataDraft})});setItems(Array.isArray(payload.items)?payload.items as ImportedManga[]:[]);setEditingItem(null);setMessage(ru?"Сохранено. Пустые поля используют данные источника.":"Saved. Empty fields fall back to source data.");}catch(error){setMessage(error instanceof Error?error.message:(ru?"Не удалось сохранить данные.":"Could not save metadata."));}finally{setSavingMetadata(false);}};

  const refreshItems = async () => {
    setLoadingItems(true);
    try {
      const payload = await requestJson("/api/admin/manga-import?includeAnime=1");
      setItems(Array.isArray(payload.items) ? payload.items as ImportedManga[] : []);
      setAnimeOptions(Array.isArray(payload.animeOptions) ? payload.animeOptions as AnimeOption[] : []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось загрузить импорт." : "Could not load imports."));
    } finally { setLoadingItems(false); }
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/manga-import?includeAnime=1", { credentials: "same-origin", cache: "no-store" })
      .then(async response => { const payload = await response.json().catch(() => ({})) as Record<string, unknown>; if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "HTTP " + response.status); if (!cancelled) { setItems(Array.isArray(payload.items) ? payload.items as ImportedManga[] : []); setAnimeOptions(Array.isArray(payload.animeOptions) ? payload.animeOptions as AnimeOption[] : []); } })
      .catch(error => { if (!cancelled) setMessage(error instanceof Error ? error.message : "Could not load imports."); });
    return () => { cancelled = true; };
  }, []);

  const runSearch = async (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (value.length < 2) return;
    setSearchBusy(true);
    setMessage("");
    setProviders([]);
    try {
      const payload = await requestJson("/api/admin/manga-import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "search", query: value }),
      });
      setProviders(Array.isArray(payload.providers) ? payload.providers as ProviderResult[] : []);
      const total = Array.isArray(payload.providers)
        ? (payload.providers as ProviderResult[]).reduce((sum, provider) => sum + provider.items.length, 0) : 0;
      setMessage(ru ? "Поиск завершён. Найдено вариантов: " + total : "Search complete. Results: " + total);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось выполнить поиск." : "Search failed."));
    } finally { setSearchBusy(false); }
  };

  const importItem = async (item: MangaSearchItem) => {
    setImportingId(item.id);
    setMessage("");
    try {
      const payload = await requestJson("/api/admin/manga-import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", item }),
      });
      setItems(Array.isArray(payload.items) ? payload.items as ImportedManga[] : []);
      setProviders(current => current.map(group => ({ ...group, items: group.items.map(result => result.id === item.id ? { ...result, imported: true } : result) })));
      setMessage(ru ? "Источник сохранён в отдельном каталоге манги." : "Source saved to the separate manga catalogue.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось сохранить источник." : "Could not save source."));
    } finally { setImportingId(null); }
  };

  const deleteItem = async (item: ImportedManga) => {
    if (!window.confirm(ru
      ? "Удалить импорт «" + item.title + "» из " + PROVIDERS[item.provider] + "? Это удалит только эту связь с источником."
      : "Delete “" + item.title + "” from " + PROVIDERS[item.provider] + "? Only this imported source will be removed.")) return;
    setDeletingId(item.id);
    try {
      const payload = await requestJson("/api/admin/manga-import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id: item.id }),
      });
      setItems(Array.isArray(payload.items) ? payload.items as ImportedManga[] : []);
      setProviders(current => current.map(group => ({ ...group, items: group.items.map(result => result.id === item.id ? { ...result, imported: false } : result) })));
      setMessage(ru ? "Импорт источника удалён." : "Imported source deleted.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось удалить источник." : "Could not delete source."));
    } finally { setDeletingId(null); }
  };

  const filteredItems = useMemo(() => {
    const value = deleteQuery.trim().toLocaleLowerCase("ru-RU");
    return items.filter(item => !value || [item.title, item.externalId, PROVIDERS[item.provider]].some(part => part.toLocaleLowerCase("ru-RU").includes(value)));
  }, [items, deleteQuery]);

  return (
    <details className="group mb-3 overflow-hidden rounded-2xl border border-[#FF5A3D] bg-[#101116]" id="admin-manga-import">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FF764F]/10 text-[#FF764F]">漫</span>
          <span className="min-w-0">
            <span className="block font-semibold text-[#F6F4F5]">{ru ? "Импорт манги" : "Manga import"}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{ru ? "Поиск по четырём источникам · сохранено: " + items.length : "Search four sources · saved: " + items.length}</span>
          </span>
        </span>
        <span className="rounded-full border border-[#FF764F]/30 px-3 py-1 text-xs text-[#FFB09A]">{ru ? "Только администратор" : "Admin only"}</span>
      </summary>
      <div className="border-t border-border/70 p-3 sm:p-4">
        <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
          {ru
            ? "Ищем произведения с подтверждёнными русскоязычными главами. Поиск выполняется параллельно в MangaLib, ReManga, Comick и MangaDex. Сохраняются только метаданные и внешние URL — изображения глав на сервер YUBERA не копируются. Публичный раздел чтения пока не создаётся."
            : "Searches titles with verified Russian chapters across MangaLib, ReManga, Comick and MangaDex. Only metadata and external URLs are stored; chapter images are not copied to YUBERA. No public reader is created yet."}
        </p>
        <form onSubmit={runSearch} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <input value={query} onChange={event => setQuery(event.target.value)} maxLength={120} minLength={2}
            placeholder={ru ? "Введите русское название манги" : "Enter a manga title"}
            className="h-11 min-w-0 rounded-xl border border-[#302B36] bg-[#0C0D11] px-3 text-sm text-white placeholder:text-muted-foreground focus:border-[#FF764F] focus:outline-none focus:ring-1 focus:ring-[#FF764F]"
            aria-label={ru ? "Название манги" : "Manga title"} />
          <button type="submit" disabled={searchBusy || query.trim().length < 2}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#FF764F] px-4 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-50">
            {searchBusy ? (ru ? "Ищем во всех источниках…" : "Searching all sources…") : (ru ? "Найти мангу" : "Search manga")}
          </button>
        </form>
        {message && <p role="status" className="mt-3 rounded-lg border border-border bg-background/60 p-2.5 text-xs text-muted-foreground">{message}</p>}
        {providers.length > 0 && (
          <div className="mt-4 space-y-3">
            {providers.map(group => (
              <section key={group.provider} className="rounded-xl border border-[#302B36] bg-[#0C0D11] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{PROVIDERS[group.provider]}</h3>
                  <span className="text-xs text-muted-foreground">{group.items.length} {ru ? "результ." : "results"}</span>
                </div>
                {group.error && <p className="mb-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-200">{ru ? "Источник не ответил: " : "Source unavailable: "}{group.error}</p>}
                {group.items.length === 0 && !group.error && <p className="text-xs text-muted-foreground">{ru ? "Русскоязычные главы не найдены." : "No Russian-language chapters found."}</p>}
                <div className="space-y-2">
                  {group.items.map(item => (
                    <article key={item.id} className="flex min-w-0 items-start gap-3 rounded-lg border border-border/70 bg-background/50 p-2.5">
                      {item.coverUrl
                        ? <img src={item.coverUrl} alt="" loading="lazy" decoding="async" referrerPolicy="strict-origin-when-cross-origin" className="h-[88px] w-[62px] shrink-0 rounded-md bg-black/30 object-cover"/>
                        : <div className="grid h-[88px] w-[62px] shrink-0 place-items-center rounded-md bg-[#211A28] text-xs text-muted-foreground">No cover</div>}
                      <div className="min-w-0 flex-1">
                        <h4 className="break-words text-sm font-semibold text-white">{item.title}</h4>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                          {[item.year, item.kind, item.status, item.ageRating, item.genres.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
                        </p>
                        <p className="mt-1 text-xs text-[#FFB09A]">{item.chapterCount} {ru ? "рус. глав" : "Russian chapters"}{item.latestChapter ? " · " + (ru ? "последняя: " : "latest: ") + item.latestChapter : ""}</p>
                        {item.authors.length > 0 && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.authors.join(", ")}</p>}
                        <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11px] text-primary underline underline-offset-2">{ru ? "Открыть источник" : "Open source"}</a>
                      </div>
                      <button type="button" onClick={() => void importItem(item)} disabled={item.imported || Boolean(importingId)}
                        className={item.imported ? "shrink-0 rounded-lg border border-emerald-500/30 px-2.5 py-2 text-[11px] text-emerald-300" : "shrink-0 rounded-lg bg-[#FF764F] px-2.5 py-2 text-[11px] font-semibold text-white disabled:opacity-50"}>
                        {item.imported ? (ru ? "Сохранено" : "Saved") : importingId === item.id ? (ru ? "Сохраняем…" : "Saving…") : (ru ? "Импорт" : "Import")}
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-[0.14em] text-muted-foreground"><span className="h-px flex-1 bg-border"/><span>{ru ? "Управление импортом" : "Manage imports"}</span><span className="h-px flex-1 bg-border"/></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">{ru ? "Сохранённые источники" : "Saved sources"} · {items.length}</h3>
          <button type="button" onClick={() => void refreshItems()} disabled={loadingItems} className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-50">{loadingItems ? (ru ? "Обновляем…" : "Refreshing…") : (ru ? "Обновить" : "Refresh")}</button>
        </div>
        <input value={deleteQuery} onChange={event => setDeleteQuery(event.target.value)} placeholder={ru ? "Найти импорт по названию или источнику" : "Find an import by title or source"}
          className="mt-3 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground"/>
        <div className="mt-2 space-y-2">
          {filteredItems.length === 0
            ? <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{items.length ? (ru ? "Ничего не найдено." : "No matching imports.") : (ru ? "Импортов пока нет." : "No imports yet.")}</p>
            : filteredItems.map(item => (
              <article key={item.id} className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-background/50 p-2.5">
                {item.coverUrl && <img src={item.coverUrl} alt="" loading="lazy" decoding="async" referrerPolicy="strict-origin-when-cross-origin" className="h-12 w-9 shrink-0 rounded object-cover"/>}
                <div className="min-w-0 flex-1">
                  <strong className="block break-words text-xs text-white">{item.title}</strong>
                  <span className="block text-[11px] text-muted-foreground">{PROVIDERS[item.provider]} · {item.chapterCount} {ru ? "рус. глав" : "ru chapters"} · ID {item.externalId}</span>
                </div>
                <button type="button" onClick={() => beginEdit(item)} className="shrink-0 rounded-lg border border-[#FF764F]/40 px-2.5 py-2 text-[11px] font-semibold text-[#FFB09A]">{ru?"Изменить":"Edit"}</button>
                <button type="button" onClick={() => void deleteItem(item)} disabled={Boolean(deletingId)}
                  className="shrink-0 rounded-lg border border-red-500/40 px-2.5 py-2 text-[11px] font-semibold text-red-300 disabled:opacity-50">
                  {deletingId === item.id ? (ru ? "Удаляем…" : "Deleting…") : (ru ? "Удалить" : "Delete")}
                </button>
              </article>
            ))}
        </div>
      </div>
        {editingItem && <section className="mt-4 space-y-3 rounded-xl border border-[#FF764F]/40 bg-[#0C0D11] p-3">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-white">{ru?"Редактирование манги":"Edit manga"} · {editingItem.title}</h3><button type="button" onClick={()=>setEditingItem(null)} className="rounded-lg border border-border px-2 py-1 text-xs">{ru?"Закрыть":"Close"}</button></div>
          <p className="text-xs text-muted-foreground">{ru?"Заполняй только поля, которые нужно исправить. Пустые поля используют данные источника. Очистка ранее заданного поля убирает ручное исправление.":"Only fill fields that need correction. Empty fields use source data. Clearing a saved field removes its override."}</p>
          {([["title",ru?"Название":"Title"],["description",ru?"Описание":"Description"],["genres",ru?"Жанры":"Genres"],["publisher",ru?"Издательство":"Publisher"],["author",ru?"Автор":"Author"],["artist",ru?"Художник":"Artist"],["year",ru?"Год выпуска":"Release year"],["ageRating",ru?"Возрастной рейтинг":"Age rating"],["extraInfo",ru?"Дополнительная информация":"Additional information"]] as const).map(([key,label])=><label key={key} className="block space-y-1"><span className="text-xs text-muted-foreground">{label}</span>{key==="description"||key==="extraInfo"?<textarea value={metadataDraft[key]} onChange={e=>setMetadataDraft(v=>({...v,[key]:e.target.value}))} rows={key==="description"?5:3} className="w-full rounded-lg border border-[#302B36] bg-[#17151D] p-2 text-sm text-white"/>:<input value={metadataDraft[key]} onChange={e=>setMetadataDraft(v=>({...v,[key]:e.target.value}))} inputMode={key==="year"?"numeric":"text"} className="h-10 w-full rounded-lg border border-[#302B36] bg-[#17151D] px-3 text-sm text-white"/>}</label>)}
          <section className="space-y-2 rounded-lg border border-border/70 p-3">
            <div><h4 className="text-sm font-semibold text-white">{ru?"Связанные аниме":"Linked anime"}</h4><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{ru?"Если ничего не выбрано, сработает автоматическое точное совпадение названий и альтернативных названий. Если выбраны тайтлы — будут показаны только они.":"With no selection, exact title and alternate-title matching runs automatically. If titles are selected, only those manual links are shown."}</p></div>
            <input value={animeSearch} onChange={event=>setAnimeSearch(event.target.value)} placeholder={ru?"Найти аниме по названию":"Search anime titles"} className="h-9 w-full rounded-lg border border-[#302B36] bg-[#17151D] px-3 text-xs text-white"/>
            <p className="text-[11px] text-muted-foreground">{ru?"Выбрано вручную: ":"Manually selected: "}{metadataDraft.animeIds.length}</p>
            <div className="max-h-52 space-y-1 overflow-y-auto overscroll-contain rounded-lg bg-black/20 p-1">
              {animeOptions.filter(option=>[option.title,option.englishTitle,option.original].filter(Boolean).join(" ").toLocaleLowerCase("ru-RU").includes(animeSearch.trim().toLocaleLowerCase("ru-RU"))).slice(0,100).map(option=><label key={option.id} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-xs text-white/85 hover:bg-white/5"><input type="checkbox" checked={metadataDraft.animeIds.includes(option.id)} onChange={event=>setMetadataDraft(current=>({...current,animeIds:event.target.checked?[...current.animeIds,option.id]:current.animeIds.filter(id=>id!==option.id)}))} className="mt-0.5 accent-blue-500"/><span className="min-w-0"><span className="block break-words">{option.title}</span>{(option.englishTitle||option.original)&&<span className="block break-words text-[10px] text-muted-foreground">{[option.englishTitle,option.original].filter(Boolean).join(" · ")}</span>}</span></label>)}
              {animeOptions.length===0&&<p className="p-2 text-xs text-muted-foreground">{ru?"Каталог аниме пока недоступен.":"Anime catalogue is unavailable."}</p>}
            </div>
            {metadataDraft.animeIds.length>0&&<button type="button" onClick={()=>setMetadataDraft(current=>({...current,animeIds:[]}))} className="text-xs text-blue-300 underline underline-offset-2">{ru?"Сбросить ручные связи и включить автоматический поиск":"Clear manual links and enable automatic matching"}</button>}
          </section>
          <button type="button" onClick={()=>void saveMetadata()} disabled={savingMetadata} className="w-full rounded-lg bg-[#FF764F] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{savingMetadata?(ru?"Сохраняем…":"Saving…"):(ru?"Сохранить изменения":"Save changes")}</button>
        </section>}
    </details>
  );
}
