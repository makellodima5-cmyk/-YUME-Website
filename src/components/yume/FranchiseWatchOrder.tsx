import { useState } from "react";
import { ChevronDown, ChevronUp, ListOrdered } from "lucide-react";
import { toSameOriginShikimoriImage } from "@/lib/shikimori-image-proxy";
import type { ShikimoriWatchOrderItem } from "@/data/shikimori";

export function FranchiseWatchOrder({
  items,
  error,
  language,
  onOpen,
}: {
  items: ShikimoriWatchOrderItem[];
  error?: string | null;
  language: "ru" | "en";
  onOpen: (catalogId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length && !error) return null;
  const ru = language === "ru";
  return (
    <section className="yubera-franchise-section mt-7 scroll-mt-24">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="yubera-franchise-trigger flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-4 text-left shadow-sm transition hover:border-primary/40"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <ListOrdered className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold">{ru ? "Порядок просмотра" : "Watch order"}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {error
              ? (ru ? "Не удалось получить данные франшизы" : "Could not load franchise data")
              : (ru ? items.length + " произведений · по порядку выхода" : items.length + " titles · release order")}
          </span>
        </span>
        {expanded ? <ChevronUp className="h-5 w-5 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground" />}
      </button>
      {expanded && (
        <div className="yubera-franchise-list mt-3 overflow-hidden rounded-2xl border border-border bg-card">
          {error && items.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{ru ? error : "Franchise data is temporarily unavailable."}</p>
          ) : items.map((item, index) => {
            const content = (
              <>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-xs font-bold text-muted-foreground">{index + 1}</span>
                <span className="relative h-[76px] w-[52px] shrink-0 overflow-hidden rounded-lg bg-muted">
                  {item.posterUrl ? (
                    <img src={toSameOriginShikimoriImage(item.posterUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                  ) : <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">Y</span>}
                </span>
                <span className="min-w-0 flex-1 py-1">
                  <span className="block line-clamp-2 text-sm font-semibold">{item.title}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{[item.kind, item.year].filter(Boolean).join(" · ") || (ru ? "Год неизвестен" : "Year unknown")}</span>
                  {item.isCurrent && <span className="mt-1 inline-flex rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{ru ? "Открыто сейчас" : "Current title"}</span>}
                </span>
              </>
            );
            return item.catalogId ? (
              <button key={item.shikimoriId} type="button" onClick={() => onOpen(item.catalogId!)} className="flex w-full items-center gap-3 border-b border-border/70 px-3 py-3 text-left last:border-b-0 hover:bg-accent/50">
                {content}
              </button>
            ) : (
              <div key={item.shikimoriId} className="flex items-center gap-3 border-b border-border/70 px-3 py-3 last:border-b-0">
                {content}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
