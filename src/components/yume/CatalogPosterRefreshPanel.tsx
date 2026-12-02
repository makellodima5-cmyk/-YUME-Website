import { useCallback, useEffect, useRef, useState } from "react";

type Language = "ru" | "en";
type Source = "all" | "shikimori" | "worldart";
type Candidate = { id: string; title: string; year: number; posterUrl: string | null; source: "shikimori" | "worldart" };
type PosterJob = {
  status: string; runId: string; source: Source; cursor: number; total: number;
  processed: number; refreshed: number; unchanged: number; notFound: number;
  notRefreshable: number; lastError: string;
  lastUpdatedTitles: { id: string; title: string }[];
};
type Props = { language: Language };
const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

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
  const [loadingList, setLoadingList] = useState(true);
  const [message, setMessage] = useState("");
  const [job, setJob] = useState<PosterJob | null>(null);
  const resumedOnMount = useRef(false);
  const ru = language === "ru";

  const runBulkSteps = useCallback(async () => {
    setBusy(true);
    setMessage(ru ? "Массовое обновление выполняется…" : "Bulk refresh is running…");
    try {
      while (true) {
        const response = await fetch("/api/admin/catalog-import", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "poster_refresh_step" }),
        });
        const payload = await response.json().catch(() => ({})) as {
          isAdmin?: boolean; message?: string; error?: string; retryAfterMs?: number;
          jobPaused?: boolean; done?: boolean; posterRefreshJob?: PosterJob;
        };
        if (payload.posterRefreshJob) setJob(payload.posterRefreshJob);
        if (!response.ok) {
          if (payload.retryAfterMs && !payload.jobPaused) {
            await wait(Math.min(payload.retryAfterMs, 60000));
            continue;
          }
          throw new Error(payload.message ?? payload.error ?? (ru ? "Массовое обновление приостановлено." : "Bulk refresh paused."));
        }
        if (payload.done || payload.posterRefreshJob?.status === "completed") {
          setMessage(ru
            ? "Готово. Обновлено: " + (payload.posterRefreshJob?.refreshed ?? 0) + "; без изменений: " + (payload.posterRefreshJob?.unchanged ?? 0) + "; не найдено: " + (payload.posterRefreshJob?.notFound ?? 0) + "."
            : "Completed. Updated: " + (payload.posterRefreshJob?.refreshed ?? 0) + "; unchanged: " + (payload.posterRefreshJob?.unchanged ?? 0) + "; not found: " + (payload.posterRefreshJob?.notFound ?? 0) + ".");
          break;
        }
        await wait(1500);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Массовое обновление приостановлено." : "Bulk refresh paused."));
    } finally {
      setBusy(false);
      setReloadToken(value => value + 1);
    }
  }, [ru]);

  const startBulkRefresh = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(ru ? "Подготавливаю массовое обновление…" : "Preparing bulk refresh…");
    try {
      const response = await fetch("/api/admin/catalog-import", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "poster_refresh_start", source }),
      });
      const payload = await response.json().catch(() => ({})) as { isAdmin?: boolean; message?: string; error?: string; posterRefreshJob?: PosterJob };
      if (!response.ok || payload.isAdmin !== true || !payload.posterRefreshJob) throw new Error(payload.message ?? payload.error ?? (ru ? "Не удалось запустить обновление." : "Could not start refresh."));
      setJob(payload.posterRefreshJob);
      if (payload.posterRefreshJob.status === "completed") {
        setMessage(ru ? "Нет тайтлов, доступных для обновления." : "No titles are available for refresh.");
        setBusy(false);
        return;
      }
      await runBulkSteps();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось запустить обновление." : "Could not start refresh."));
      setBusy(false);
    }
  };

  const resumeBulkRefresh = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/catalog-import", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "poster_refresh_resume" }),
      });
      const payload = await response.json().catch(() => ({})) as { isAdmin?: boolean; message?: string; error?: string; posterRefreshJob?: PosterJob };
      if (!response.ok || payload.isAdmin !== true || !payload.posterRefreshJob) throw new Error(payload.message ?? payload.error ?? (ru ? "Не удалось продолжить обновление." : "Could not resume refresh."));
      setJob(payload.posterRefreshJob);
      await runBulkSteps();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось продолжить обновление." : "Could not resume refresh."));
      setBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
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
      }).finally(() => { if (!cancelled) setLoadingList(false); });
    return () => { cancelled = true; };
  }, [source, offset, reloadToken]);

  useEffect(() => {
    if (resumedOnMount.current) return;
    resumedOnMount.current = true;
    let cancelled = false;
    fetch("/api/admin/catalog-import?status=1", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as { posterRefreshJob?: PosterJob };
        if (!response.ok || cancelled || !payload.posterRefreshJob) return;
        setJob(payload.posterRefreshJob);
        if (payload.posterRefreshJob.status === "running") void runBulkSteps();
      }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [runBulkSteps]);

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
            {ru ? "Можно обновить выбранные тайтлы или весь источник. Массовое обновление идёт пакетами до 40 ID с паузой 1,5 секунды; прогресс сохраняется в каталоге и продолжается после перезагрузки или сбоя." : "Refresh selected titles or the entire source. Bulk refresh uses batches of up to 40 IDs with a 1.5-second pause; progress is saved with the catalogue and resumes after reload or failure."}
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
      {job && job.status !== "idle" && <div className="mt-3 rounded-lg border border-border bg-background/60 p-3 text-xs" role="status">
        <div className="flex flex-wrap justify-between gap-2"><strong>{ru ? "Массовое обновление" : "Bulk refresh"}</strong><span className={job.status === "running" ? "text-emerald-400" : job.status === "paused" ? "text-amber-300" : "text-muted-foreground"}>{job.status === "running" ? (ru ? "Выполняется" : "Running") : job.status === "paused" ? (ru ? "Приостановлено" : "Paused") : (ru ? "Завершено" : "Completed")}</span></div>
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-muted-foreground">
          <span>{ru ? "Обработано" : "Processed"}: {job.processed.toLocaleString()} / {job.total.toLocaleString()}</span>
          <span>{job.total ? Math.min(100, Math.round(job.processed / job.total * 100)) : 0}%</span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={ru ? "Прогресс обновления постеров" : "Poster refresh progress"} aria-valuemin={0} aria-valuemax={job.total || 1} aria-valuenow={job.processed}>
          <div className="h-full rounded-full bg-gradient-to-r from-[#A83BFA] to-[#D08AFF] transition-all duration-300" style={{ width: (job.total ? Math.min(100, job.processed / job.total * 100) : 0) + "%" }} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <span>{ru ? "Обновлено" : "Updated"}: <strong className="tabular-nums">{job.refreshed.toLocaleString()}</strong></span>
          <span>{ru ? "Без изменений" : "Unchanged"}: <strong className="tabular-nums">{job.unchanged.toLocaleString()}</strong></span>
          <span>{ru ? "Не найдено" : "Not found"}: <strong className="tabular-nums">{job.notFound.toLocaleString()}</strong></span>
          <span>{ru ? "Без связи" : "No Shikimori link"}: <strong className="tabular-nums">{job.notRefreshable.toLocaleString()}</strong></span>
        </div>
        {job.lastUpdatedTitles.length > 0 && <div className="mt-2 border-t border-border/70 pt-2">
          <p className="font-semibold">{ru ? "Обновлены в последнем пакете:" : "Updated in the latest batch:"}</p>
          <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto text-muted-foreground">{job.lastUpdatedTitles.map(item => <li key={item.id} className="truncate">{item.title} <span className="opacity-60">· ID {item.id}</span></li>)}</ul>
        </div>}
        {job.lastError && <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-amber-200"><strong>{ru ? "Ошибка:" : "Error:"}</strong> {job.lastError}</p>}
        {job.status === "paused" && <button type="button" disabled={busy} onClick={() => void resumeBulkRefresh()} className="mt-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-40">{ru ? "Продолжить с сохранённого места" : "Resume from checkpoint"}</button>}
      </div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || job?.status === "running" || job?.status === "paused"} onClick={() => void startBulkRefresh()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40">{busy ? (ru ? "Обработка…" : "Working…") : (ru ? "Обновить весь источник" : "Refresh entire source")}</button>
        <button type="button" disabled={busy || selected.length === 0} onClick={() => void refresh()} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{ru ? "Обновить выбранные постеры" : "Refresh selected posters"}</button>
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
        {items.length === 0 ? <p className="rounded-lg bg-background/60 p-3 text-xs text-muted-foreground">{loadingList ? (ru ? "Загрузка…" : "Loading…") : (ru ? "Нет тайтлов, доступных для обновления в этом источнике." : "No titles available for refresh from this source.")}</p> : items.map(item => (
          <label key={item.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-background/50 p-2 text-sm">
            <input type="checkbox" checked={selected.includes(item.id)} disabled={busy || (!selected.includes(item.id) && selected.length >= 100)} onChange={event => setSelected(current => event.target.checked ? (current.includes(item.id) || current.length >= 100 ? current : [...current, item.id]) : current.filter(id => id !== item.id))} />
            {item.posterUrl && <img src={item.posterUrl} alt="" loading="lazy" className="h-12 w-8 shrink-0 rounded object-cover" />}
            <span className="min-w-0 flex-1"><strong className="block truncate">{item.title || (ru ? "Без названия" : "Untitled")}</strong><span className="text-xs text-muted-foreground">ID {item.id} · {item.year || "—"} · {item.source === "worldart" ? "World Art" : "Shikimori"}</span></span>
          </label>
        ))}
      </div>
      {message && <p role="status" className={"mt-3 rounded-lg border p-2.5 text-xs " + (job?.status === "paused" || Boolean(job?.lastError) ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-border bg-background/60")}>{message}</p>}
    </section>
  );
}
