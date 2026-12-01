import { useEffect, useRef, useState } from "react";
import { PlayCircle } from "lucide-react";
import type { Anime } from "@/data/anime";
import { getShikimoriAnimeScreenshots } from "@/data/shikimori";
import { toSameOriginShikimoriImage } from "@/lib/shikimori-image-proxy";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { PosterArt } from "./Poster";

type Screenshot = { originalUrl: string; previewUrl: string };

export function HomeRecommendationCarousel({ items, onSelect }: { items: Anime[]; onSelect: (anime: Anime) => void }) {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const trackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [screenshots, setScreenshots] = useState<Record<string, Screenshot[]>>({});
  const requestedIds = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    items.forEach((anime) => {
      if (screenshots[anime.id] || requestedIds.current.has(anime.id)) return;
      requestedIds.current.add(anime.id);
      getShikimoriAnimeScreenshots({ data: { animeId: anime.id } })
        .then((result) => {
          if (cancelled) return;
          setScreenshots((current) => ({ ...current, [anime.id]: result.items ?? [] }));
        })
        .catch(() => {
          if (!cancelled) setScreenshots((current) => ({ ...current, [anime.id]: [] }));
        });
    });
    return () => { cancelled = true; };
  }, [items, screenshots]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const updateActive = () => {
      const center = track.scrollLeft + track.clientWidth / 2;
      let closest = 0;
      let distance = Number.POSITIVE_INFINITY;
      cardRefs.current.forEach((card, index) => {
        if (!card) return;
        const cardCenter = card.offsetLeft + card.offsetWidth / 2;
        const nextDistance = Math.abs(cardCenter - center);
        if (nextDistance < distance) {
          distance = nextDistance;
          closest = index;
        }
      });
      setActiveIndex(closest);
    };
    track.addEventListener("scroll", updateActive, { passive: true });
    updateActive();
    return () => track.removeEventListener("scroll", updateActive);
  }, [items.length]);

  const scrollToCard = (index: number) => {
    cardRefs.current[index]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  };

  if (!items.length) return null;
  return (
    <section className="yubera-home-section yubera-home-recommendations" aria-label={ru ? "Рекомендуем" : "Recommendations"}>
      <div className="yubera-home-section-heading">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="yubera-home-section-mark" />
          <h2>{ru ? "Рекомендуем" : "Recommended"}</h2>
        </div>
      </div>
      <div ref={trackRef} className="yubera-home-recommendations-track" aria-label={ru ? "Карусель рекомендаций" : "Recommendation carousel"}>
        {items.map((anime, index) => {
          const image = screenshots[anime.id]?.[0]?.previewUrl || screenshots[anime.id]?.[0]?.originalUrl;
          const isActive = activeIndex === index;
          return (
            <button
              key={anime.id}
              ref={(node) => { cardRefs.current[index] = node; }}
              type="button"
              onClick={() => onSelect(anime)}
              className={"yubera-home-recommendation-card" + (isActive ? " is-active" : "")}
              aria-label={(ru ? "Рекомендуем: " : "Recommended: ") + displayAnimeTitle(anime, language)}
              aria-current={isActive ? "true" : undefined}
            >
              <span className="yubera-home-recommendation-image">
                {image ? (
                  <img src={toSameOriginShikimoriImage(image)} alt="" loading={index === 0 ? "eager" : "lazy"} decoding="async" />
                ) : (
                  <PosterArt anime={anime} showAgeRating={false} className="h-full w-full" />
                )}
              </span>
              <span className="yubera-home-recommendation-scrim" />
              <span className="yubera-home-recommendation-badge">{ru ? "Рекомендуем" : "Recommended"}</span>
              <span className="yubera-home-recommendation-copy">
                <span className="yubera-home-recommendation-title">{displayAnimeTitle(anime, language)}</span>
                {anime.genres.length > 0 && <span className="yubera-home-recommendation-genres">{anime.genres.slice(0, 3).join(" · ")}</span>}
              </span>
              <span className="yubera-home-recommendation-play" aria-hidden="true"><PlayCircle className="h-10 w-10" strokeWidth={1.8} /></span>
            </button>
          );
        })}
      </div>
      <div className="yubera-home-recommendation-dots" aria-label={ru ? "Позиция карусели" : "Carousel position"}>
        {items.map((anime, index) => (
          <button key={anime.id} type="button" onClick={() => scrollToCard(index)} aria-label={(ru ? "Рекомендация " : "Recommendation ") + (index + 1)} aria-current={activeIndex === index ? "true" : undefined} />
        ))}
      </div>
    </section>
  );
}
