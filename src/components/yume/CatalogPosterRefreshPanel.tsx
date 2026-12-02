import { useEffect, useState } from "react";

type Language = "ru" | "en";
type Source = "all" | "shikimori" | "worldart";
type Candidate = { id: string; title: string; year: number; posterUrl: string | null; source: "shikimori" | "worldart" };
type Props = { language: Language };

export function CatalogPosterRefreshPanel({ language }: Props) {
  const [source, setSource] = useState<Source>("all");
  const [offset, setOffset] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [items, setItems] = useState<Candidate[]>([]);
  const [total, setTotal] = useState(0);
  const [notRefreshable, setNotRefreshable] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const ru = language === "ru";

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    fetch("/api/admin/catalog-import?posterSource=" + source + "&posterOffset=" + offset, { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as {
          isAdmin?: boolean; error?: string; posterCandidates?: Candidate[];
          posterRefresh?: { total?: number; notRefreshable?: number; hasMore?: boolean };
        };
        if (!response.ok || payload.isAdmin !== true || !payload.posterRefresh) throw new Error(payload.error ?? "Could not load poster candidates.");
        if (cancelled) return;
        setItems(payload.posterCandidates ?? []);
        setTotal(payload.posterRefresh.total ?? 0);
        setNotRefreshable(payload.posterRefresh.notRefreshable ?? 0);
        setHasMore(payload.posterRefresh.hasMore ?? false);
      }).catch(error => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Could not load poster candidates.");
      }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [source, offset, reloadToken]);

  const changeSource = (next: Source) => {
    setSource(next);
    setOffset(0);
    setSelected([]);
    setMessage("");
  };

  const refresh = async () => {
    if (busy || selected.length === 0) return;
    setBusy(true);
    setMessage(ru ? "Запрашиваю постеры у Shikimori…" : "Requesting posters from Shikimori…");
    try {
      const response = await fetch("/api/admin/catalog-import", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh_posters", source, ids: selected.slice(0, 100) }),
      });
      const payload = await response.json().catch(() => ({})) as {
        isAdmin?: boolean; error?: string; message?: string; refreshed?: number; unchanged?: number; notFound?: number;
      };
      if (!response.ok || payload.isAdmin !== true) throw new Error(payload.message ?? payload.error ?? (ru ? "Обновление не выполнено." : "Poster refresh failed."));
      setSelected([]);
      setMessage(ru
        ? "Обновлено: " + (payload.refreshed ?? 0) + "; без изменений: " + (payload.unchanged ?? 0) + "; не найдено: " + (payload.notFound ?? 0) + "."
        : "Updated: " + (payload.refreshed ?? 0) + "; unchanged: " + (payload.unchanged ?? 0) + "; not found: " + (payload.notFound ?? 0) + ".");
      setReloadToken(value => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Обновление не выполнено." : "Poster refresh failed."));
    } finally { setBusy(false); }
  };

  return (
    <section className="mt-4 rounded-xl border border-border bg-background/40 p-3 sm:p-4" aria-label={ru ? "Обновление постеров каталога" : "Catalogue poster refresh"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{ru ? "Обновление постеров каталога" : "Catalogue poster refresh"}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {ru ? "Выбери тайтлы и обнови только их постеры. Запросы к Shikimori идут группами до 40 ID с паузой 1,5 секунды; за один запуск — не более 100 тайтлов." : "Select titles and refresh only their posters. Shikimori requests are grouped into batches of up to 40 IDs with a 1.5-second pause; each run is limited to 100 titles."}
          </p>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">{total.toLocaleString()} {ru ? "доступно" : "available"}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs text-muted-foreground" htmlFor="poster-refresh-source">{ru ? "Источник:" : "Source:"}</label>
        <select id="poster-refresh-source" value={source} onChange={event => changeSource(event.target.value as Source)} disabled={busy} className="rounded-lg border border-border bg-background px-3 py-2 text-xs">
          <option value="all">{ru ? "Все доступные" : "All available"}</option>
          <option value="shikimori">Shikimori</option>
          <option value="worldart">World Art</option>
        </select>
        <span className="text-xs text-muted-foreground">{ru ? "Выбрано: " : "Selected: "}{selected.length}/100</span>
      </div>
      {notRefreshable > 0 && <p className="mt-2 text-xs text-amber-300">{ru ? notRefreshable + " записей не имеют привязки к Shikimori и не могут быть обновлены этим способом. Их постеры останутся без изменений." : notRefreshable + " records have no Shikimori link and cannot be refreshed this way. Their posters will remain unchanged."}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || selected.length === 0} onClick={() => void refresh()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40">{busy ? (ru ? "Обработка…" : "Working…") : (ru ? "Обновить выбранные постеры" : "Refresh selected posters")}</button>
        <button type="button" disabled={busy || items.length === 0 || selected.length >= 100} onClick={() => setSelected(current => Array.from(new Set([...current, ...items.map(item => item.id)])).slice(0, 100))} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{ru ? "Выбрать страницу" : "Select page"}</button>
        <button type="button" disabled={busy || selected.length === 0} onClick={() => setSelected([])} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{ru ? "Снять выбор" : "Clear selection"}</button>
        <button type="button" disabled={busy} onClick={() => { setMessage(""); setReloadToken(value => value + 1); }} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{ru ? "Обновить список" : "Reload list"}</button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{ru ? "Показано " : "Showing "}{total === 0 ? 0 : offset + 1}-{Math.min(offset + items.length, total)} / {total}</span>
        <div className="flex gap-2">
          <button type="button" disabled={busy || offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))} className="rounded-lg border border-border px-2.5 py-1.5 disabled:opacity-40">{ru ? "Назад" : "Previous"}</button>
          <button type="button" disabled={busy || !hasMore} onClick={() => setOffset(offset + 100)} className="rounded-lg border border-border px-2.5 py-1.5 disabled:opacity-40">{ru ? "Далее" : "Next"}</button>
        </div>
      </div>
      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
        {items.length === 0 ? <p className="rounded-lg bg-background/60 p-3 text-xs text-muted-foreground">{busy ? (ru ? "Загрузка…" : "Loading…") : (ru ? "Нет тайтлов, доступных для обновления в этом источнике." : "No titles available for refresh from this source.")}</p> : items.map(item => (
          <label key={item.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-background/50 p-2 text-sm">
            <input type="checkbox" checked={selected.includes(item.id)} disabled={busy || (!selected.includes(item.id) && selected.length >= 100)} onChange={event => setSelected(current => event.target.checked ? (current.includes(item.id) || current.length >= 100 ? current : [...current, item.id]) : current.filter(id => id !== item.id))} />
            {item.posterUrl && <img src={item.posterUrl} alt="" loading="lazy" className="h-12 w-8 shrink-0 rounded object-cover" />}
            <span className="min-w-0 flex-1"><strong className="block truncate">{item.title || (ru ? "Без названия" : "Untitled")}</strong><span className="text-xs text-muted-foreground">ID {item.id} · {item.year || "—"} · {item.source === "worldart" ? "World Art" : "Shikimori"}</span></span>
          </label>
        ))}
      </div>
      {message && <p role="status" className="mt-3 rounded-lg border border-border bg-background/60 p-2.5 text-xs">{message}</p>}
    </section>
  );
}
