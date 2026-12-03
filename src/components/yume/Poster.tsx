import { Star } from "lucide-react";

import type { Anime } from "@/data/anime";
import { useYumePreferences, displayAnimeTitle, displayGenre, displayAnimeKind, displayAnimeStatus } from "@/data/preferences";
import { isNewRelease } from "@/data/anime-sections";
import { telegramHapticImpact } from "@/lib/telegram-mini-app";
import { toSameOriginShikimoriImage } from "@/lib/shikimori-image-proxy";

export function PosterArt({ anime, className = "", showAgeRating = true, ageRatingTop = "top-2" }: { anime: Anime; className?: string; showAgeRating?: boolean; ageRatingTop?: "top-2" | "top-11" }) {
  const h = anime.hue;
  return (
    <div
      className={"relative overflow-hidden " + className}
      style={{
        background:
          "radial-gradient(circle at 70% 25%, oklch(0.85 0.12 " +
          h +
          ") 0 12%, transparent 13%), radial-gradient(ellipse at 30% 100%, oklch(0.55 0.25 " +
          h +
          ") 0%, transparent 60%), linear-gradient(160deg, oklch(0.3 0.12 " +
          h +
          "), oklch(0.12 0.05 " +
          (h + 20) +
          "))",
      }}
    >
      <span className="absolute inset-0 flex select-none items-center justify-center font-display text-6xl font-bold text-foreground/25">
        {anime.glyph}
      </span>
      {anime.posterUrl && (
        <img
          src={toSameOriginShikimoriImage(anime.posterUrl)}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {showAgeRating && anime.ageRating?.trim() && (
        <span className={`absolute right-2 ${ageRatingTop} z-[2] text-xs font-extrabold leading-none text-white [text-shadow:0_1px_4px_rgba(0,0,0,.95),0_0_8px_rgba(0,0,0,.8)] sm:text-sm`}>
          {anime.ageRating.trim()}
        </span>
      )}
    </div>
  );
}

export function AnimeCard({ anime, onSelect, hasRemoveAction = false }: { anime: Anime; onSelect: (a: Anime) => void; hasRemoveAction?: boolean }) {
  const { language, t } = useYumePreferences();
  const title = displayAnimeTitle(anime, language);
  const kind = anime.kind ? displayAnimeKind(anime.kind, language) : "TV";
  const details = anime.episodes > 0
    ? anime.episodes + " " + t("anime.series")
    : displayAnimeStatus(anime.status, language);

  return (
    <article className="yubera-anime-card group relative w-[clamp(8.2rem,14vw,11rem)] shrink-0 text-left sm:w-[clamp(9rem,14vw,11.5rem)]">
      <button
        type="button"
        onClick={() => { telegramHapticImpact("light"); onSelect(anime); }}
        aria-label={title}
        className="yume-tactile-control block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="yubera-anime-card-art relative aspect-[2/3] overflow-hidden rounded-[18px] border border-border bg-card shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:shadow-[0_14px_34px_rgba(0,0,0,.3)] group-focus-within:-translate-y-1 group-focus-within:border-primary/60">
          <PosterArt anime={anime} ageRatingTop={hasRemoveAction ? "top-11" : "top-2"} className="h-full w-full transition duration-500 group-hover:scale-[1.045] group-focus-within:scale-[1.045]" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
          {anime.status !== "Анонс" && typeof anime.rating === "number" && Number.isFinite(anime.rating) && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 px-2 py-1 text-[11px] font-bold text-white shadow-sm backdrop-blur-md">
              <Star className="h-3 w-3 fill-[#F4B942] text-[#F4B942]" /> {anime.rating.toFixed(1)}
            </span>
          )}
          {isNewRelease(anime) && (
            <span className="absolute bottom-2 left-2 rounded-md border border-white/15 bg-primary/95 px-2 py-1 text-[9px] font-extrabold uppercase tracking-wide text-primary-foreground shadow-sm">
              {t("anime.new")}
            </span>
          )}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/25 to-transparent" />
        </div>
        <span className="mt-2 block min-h-[2.5rem] line-clamp-2 text-[12px] font-extrabold leading-snug text-foreground transition-colors group-hover:text-primary sm:text-[13px]">
          {title}
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-1.5 overflow-hidden text-[10px] font-semibold text-muted-foreground sm:text-[11px]">
          <span className="shrink-0 rounded-md bg-secondary/80 px-1.5 py-0.5">{kind}</span>
          <span className="shrink-0">{anime.year || t("anime.yearUnknown")}</span>
          <span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
          <span className="truncate">{details}</span>
        </span>
      </button>
    </article>
  );
}
