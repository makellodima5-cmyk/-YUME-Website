import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { Anime } from "@/data/anime";
import { getShikimoriAnimeScreenshots } from "@/data/shikimori";
import { toSameOriginKitsuImage, toSameOriginShikimoriImage } from "@/lib/shikimori-image-proxy";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { PosterArt } from "./Poster";

type Screenshot = { originalUrl: string; previewUrl: string };

function screenshotCacheKey(animeId: string): string {
  const recommendationWeek = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
  return "yubera-home-recommendation-frame-v1:" + recommendationWeek + ":" + animeId;
}

function readCachedScreenshot(animeId: string): Screenshot[] {
  if (typeof window === "undefined") return [];
  try {
    const url = window.localStorage.getItem(screenshotCacheKey(animeId));
    return url ? [{ originalUrl: url, previewUrl: url }] : [];
  } catch {
    return [];
  }
}

export function HomeRecommendationCarousel({ items, onSelect }: { items: Anime[]; onSelect: (anime: Anime) => void }) {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const trackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [screenshots, setScreenshots] = useState<Record<string, Screenshot[]>>({});
  const [failedBannerIds, setFailedBannerIds] = useState<Set<string>>(() => new Set());
  const [failedScreenshotIds, setFailedScreenshotIds] = useState<Set<string>>(() => new Set());
  const requestedIds = useRef(new Set<string>());
  const pauseAutoAdvance = useRef(false);

  useEffect(() => {
    items.forEach((anime) => {
      if (anime.bannerUrl && anime.bannerUrl !== anime.posterUrl) return;
      if (requestedIds.current.has(anime.id)) return;
      requestedIds.current.add(anime.id);
      const cached = readCachedScreenshot(anime.id);
      if (cached.length) {
        setScreenshots((current) => current[anime.id]?.length ? current : ({ ...current, [anime.id]: cached }));
        return;
      }
      getShikimoriAnimeScreenshots({ data: { animeId: anime.id } })
        .then((result) => {
          const candidates = result.items ?? [];
          if (!candidates.length) {
            setScreenshots((current) => ({ ...current, [anime.id]: [] }));
            return;
          }
          const selected = candidates[Math.floor(Math.random() * candidates.length)]!;
          const selectedUrl = selected.previewUrl || selected.originalUrl;
          if (selectedUrl && typeof window !== "undefined") {
            try { window.localStorage.setItem(screenshotCacheKey(anime.id), selectedUrl); } catch { /* Continue without persistent frame cache. */ }
          }
          setScreenshots((current) => ({ ...current, [anime.id]: [selected] }));
        })
        .catch(() => {
          setScreenshots((current) => ({ ...current, [anime.id]: [] }));
        });
    });
  }, [items]);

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
          const hasWideBanner = Boolean(anime.bannerUrl && anime.bannerUrl !== anime.posterUrl && !failedBannerIds.has(anime.id));
          const screenshot = failedScreenshotIds.has(anime.id) ? undefined : screenshots[anime.id]?.[0]?.previewUrl || screenshots[anime.id]?.[0]?.originalUrl;
          const bannerSrc = hasWideBanner ? toSameOriginKitsuImage(anime.bannerUrl) : undefined;
          const screenshotSrc = screenshot ? toSameOriginShikimoriImage(screenshot) : undefined;
          // If a saved banner URL cannot be proxied, show the actual poster image
          // instead of leaving the card on its decorative placeholder.
          const imageSrc = bannerSrc ?? screenshotSrc ?? toSameOriginShikimoriImage(anime.posterUrl);
          const imageIsBanner = Boolean(bannerSrc);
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
                      if (imageIsBanner || hasWideBanner) setFailedBannerIds(current => new Set(current).add(anime.id));
                      else setFailedScreenshotIds(current => new Set(current).add(anime.id));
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
