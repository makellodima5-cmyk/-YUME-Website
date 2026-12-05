import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { Anime } from "@/data/anime";
import { toSameOriginKitsuImage, toSameOriginShikimoriImage } from "@/lib/shikimori-image-proxy";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { PosterArt } from "./Poster";
import { isSafeKitsuBannerUrl } from "@/data/kitsu-banners";

export function HomeRecommendationCarousel({ items, onSelect }: { items: Anime[]; onSelect: (anime: Anime) => void }) {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const trackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedBannerIds, setFailedBannerIds] = useState<Set<string>>(() => new Set());
  const [failedPosterIds, setFailedPosterIds] = useState<Set<string>>(() => new Set());
  const pauseAutoAdvance = useRef(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const updateActive = () => {
      const trackCenter = track.getBoundingClientRect().left + track.clientWidth / 2;
      let closest = 0;
      let distance = Number.POSITIVE_INFINITY;
      cardRefs.current.forEach((card, index) => {
        if (!card) return;
        const cardCenter = card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2;
        const nextDistance = Math.abs(cardCenter - trackCenter);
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
    const track = trackRef.current;
    const card = cardRefs.current[index];
    if (!track || !card) return;
    const trackRect = track.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const targetLeft = track.scrollLeft + cardRect.left - trackRect.left + cardRect.width / 2 - track.clientWidth / 2;
    track.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  };

  useEffect(() => {
    if (items.length < 2) return;
    const timer = window.setInterval(() => {
      if (pauseAutoAdvance.current || document.visibilityState !== "visible") return;
      scrollToCard((activeIndex + 1) % items.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeIndex, items.length]);

  if (!items.length) return null;
  return (
    <section className="yubera-home-section yubera-home-recommendations" aria-label={ru ? "Рекомендуем" : "Recommendations"}>
      <div ref={trackRef} className="yubera-home-recommendations-track" aria-label={ru ? "Карусель рекомендаций" : "Recommendation carousel"}>
        {items.map((anime, index) => {
          const hasWideBanner = Boolean(isSafeKitsuBannerUrl(anime.bannerUrl) && !failedBannerIds.has(anime.id));
          const posterSrc = failedPosterIds.has(anime.id) ? undefined : toSameOriginShikimoriImage(anime.posterUrl);
          const imageSrc = hasWideBanner ? toSameOriginKitsuImage(anime.bannerUrl) : posterSrc;
          const imageIsBanner = hasWideBanner;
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
                <PosterArt anime={anime} showAgeRating={false} className="absolute inset-0 h-full w-full" />
                {imageSrc && (
                  <img src={imageSrc} alt="" loading={index === 0 ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover"
                    onError={() => {
                      if (imageIsBanner) setFailedBannerIds(current => new Set(current).add(anime.id));
                      else setFailedPosterIds(current => new Set(current).add(anime.id));
                    }} />
                )}
              </span>
              <span className="yubera-home-recommendation-scrim" />
              <span className="yubera-home-recommendation-badge">{ru ? "Рекомендуем" : "Recommended"}</span>
              <span className="yubera-home-recommendation-copy">
                <span className="yubera-home-recommendation-title">{displayAnimeTitle(anime, language)}</span>
                {anime.genres.length > 0 && <span className="yubera-home-recommendation-genres">{anime.genres.slice(0, 3).join(" · ")}</span>}
              </span>
              <span className="yubera-home-recommendation-play" aria-hidden="true"><Play className="h-5 w-5 fill-white text-white" strokeWidth={1.5} /></span>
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
