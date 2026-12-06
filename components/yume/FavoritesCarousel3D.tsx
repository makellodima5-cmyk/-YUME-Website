import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Heart, Star } from "lucide-react";
import type { Anime } from "@/data/anime";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { telegramHapticImpact } from "@/lib/telegram-mini-app";
import { PosterArt } from "./Poster";

type Props = {
  items: Anime[];
  onSelect: (anime: Anime) => void;
  onRemove: (anime: Anime) => void;
  loading?: boolean;
  loadError?: boolean;
  unresolvedCount?: number;
};

const MOBILE_ANGLE_STEP = 0.66;
const MOBILE_RING_RADIUS = 224;
const DESKTOP_ANGLE_STEP = 0.48;
const DESKTOP_RING_RADIUS = 340;
const TRANSITION_MS = 540;

function wrapIndex(index: number, length: number): number {
  return ((index % length) + length) % length;
}

function visibleOffsets(length: number, desktop: boolean): number[] {
  if (length <= 1) return [0];
  if (length === 2) return [0, 1];
  if (length <= 4) return [-1, 0, 1];
  if (desktop && length >= 7) return [-3, -2, -1, 0, 1, 2, 3];
  return [-2, -1, 0, 1, 2];
}

export function FavoritesCarousel3D({
  items,
  onSelect,
  onRemove,
  loading = false,
  loadError = false,
  unresolvedCount = 0,
}: Props) {
  const { language } = useYumePreferences();
  const [activeId, setActiveId] = useState(items[0]?.id ?? "");
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const pointer = useRef<{ id: number; x: number; y: number; lastX: number; startedAt: number; horizontal: boolean } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragFrame = useRef<number | null>(null);
  const pendingDragOffset = useRef(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useRef(false);
  const suppressClick = useRef(false);
  const lastWheelAt = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(min-width: 768px) and (pointer: fine)");
    setIsDesktop(media.matches);
    const update = () => setIsDesktop(media.matches);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduceMotion.current = media.matches;
    const update = () => { reduceMotion.current = media.matches; };
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (items.length === 0) {
      setActiveId("");
      return;
    }
    if (!items.some((item) => item.id === activeId)) setActiveId(items[0].id);
  }, [activeId, items]);

  useEffect(() => () => {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (dragFrame.current !== null) {
      if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(dragFrame.current);
      else window.clearTimeout(dragFrame.current);
    }
  }, []);

  const activeIndex = Math.max(0, items.findIndex((item) => item.id === activeId));
  const offsets = useMemo(() => visibleOffsets(items.length, isDesktop), [items.length, isDesktop]);
  const angleStep = isDesktop ? DESKTOP_ANGLE_STEP : MOBILE_ANGLE_STEP;
  const ringRadius = isDesktop ? DESKTOP_RING_RADIUS : MOBILE_RING_RADIUS;

  const moveBy = useCallback((steps: number) => {
    if (items.length < 2) return;
    const next = items[wrapIndex(activeIndex + steps, items.length)];
    if (next) setActiveId(next.id);
  }, [activeIndex, items]);

  const selectCard = (anime: Anime, slot: number) => {
    if (slot === 0) {
      telegramHapticImpact("light");
      onSelect(anime);
      return;
    }
    if (openTimer.current) clearTimeout(openTimer.current);
    const targetIndex = items.findIndex((item) => item.id === anime.id);
    if (targetIndex < 0) return;
    setActiveId(anime.id);
    telegramHapticImpact("light");
    openTimer.current = setTimeout(() => {
      openTimer.current = null;
      onSelect(anime);
    }, reduceMotion.current ? 40 : TRANSITION_MS);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button[data-favorite-remove]")) return;
    pointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      startedAt: performance.now(),
      horizontal: false,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = pointer.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.horizontal && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      current.horizontal = true;
      setIsDragging(true);
    }
    current.lastX = event.clientX;
    if (current.horizontal) {
      const width = viewportRef.current?.clientWidth || window.innerWidth || 360;
      const stepWidth = isDesktop ? Math.max(180, width * 0.23) : Math.max(112, width * 0.42);
      pendingDragOffset.current = Math.max(-1.2, Math.min(1.2, dx / stepWidth));
      if (dragFrame.current === null) {
        const updateDrag = () => {
          dragFrame.current = null;
          setDragOffset(pendingDragOffset.current);
        };
        dragFrame.current = typeof window.requestAnimationFrame === "function"
          ? window.requestAnimationFrame(updateDrag)
          : window.setTimeout(updateDrag, 16);
      }
    }
  };

  const finishPointer = (event: PointerEvent<HTMLDivElement>) => {
    const current = pointer.current;
    if (!current || current.id !== event.pointerId) return;
    pointer.current = null;
    if (!current.horizontal) return;
    const dx = event.clientX - current.x;
    if (dragFrame.current !== null) {
      if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(dragFrame.current);
      else window.clearTimeout(dragFrame.current);
      dragFrame.current = null;
    }
    pendingDragOffset.current = 0;
    const elapsed = Math.max(1, performance.now() - current.startedAt);
    const velocity = Math.abs(dx) / elapsed;
    const width = viewportRef.current?.clientWidth || window.innerWidth || 360;
    const stepWidth = isDesktop ? Math.max(180, width * 0.23) : Math.max(112, width * 0.42);
    const distanceSteps = Math.round(Math.abs(dx) / stepWidth);
    const steps = Math.max(1, Math.min(3, distanceSteps || (velocity > 0.45 ? 2 : 1)));
    setIsDragging(false);
    setDragOffset(0);
    if (Math.abs(dx) > 24) {
      suppressClick.current = true;
      moveBy(dx < 0 ? steps : -steps);
      window.setTimeout(() => { suppressClick.current = false; }, 80);
    }
  };

  const removeFavorite = (anime: Anime) => {
    if (openTimer.current) clearTimeout(openTimer.current);
    const currentIndex = items.findIndex((item) => item.id === anime.id);
    const next = items.length > 1 ? items[wrapIndex(currentIndex + 1, items.length)] : null;
    if (anime.id === activeId && next) setActiveId(next.id);
    telegramHapticImpact("light");
    onRemove(anime);
  };

  if (items.length === 0) {
    return (
      <section aria-label="Избранное" className="mt-5">
        <h2 className="mb-3 flex items-center gap-2 text-xl font-bold text-white">
          <Heart className="h-7 w-7 text-[#F47724]" aria-hidden="true" />
          {language === "ru" ? "Избранное" : "Favorites"}
        </h2>
        <div className="flex min-h-[150px] flex-col items-center justify-center rounded-[22px] border border-[#35363D] bg-[#1A1B20] px-5 py-7 text-center">
          <Heart className="h-8 w-8 text-[#F47724]/80" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-white">{language === "ru" ? "Пока ничего не добавлено" : "No favorites yet"}</p>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#A7A7AD]">{language === "ru" ? "Добавляй тайтлы в избранное с помощью сердечка на странице аниме." : "Add titles using the heart on an anime page."}</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Избранное" className="mt-4">
      <h2 className="mb-1 flex items-center gap-2 px-1 text-xl font-bold text-white">
        <Heart className="h-7 w-7 text-[#F47724]" aria-hidden="true" />
        {language === "ru" ? "Избранное" : "Favorites"}
      </h2>
      <div
        ref={viewportRef}
        role="region"
        aria-label={language === "ru" ? "Карусель избранного. Используйте стрелки клавиатуры или колёсико мыши для переключения." : "Favorites carousel. Use keyboard arrows or the mouse wheel to navigate."}
        tabIndex={0}
        className="yubera-favorites-ring relative mx-auto h-[278px] w-full max-w-[500px] select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[#F47724]/70 md:h-[370px] md:max-w-[920px]"
        data-testid="favorites-3d-ring"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        style={{ touchAction: "pan-y", perspective: isDesktop ? "1200px" : "900px", perspectiveOrigin: "50% 42%" }}
        onKeyDown={(event) => {
          if (items.length < 2) return;
          if (event.key === "ArrowLeft") { event.preventDefault(); moveBy(-1); }
          if (event.key === "ArrowRight") { event.preventDefault(); moveBy(1); }
        }}
        onWheel={(event) => {
          if (!isDesktop || items.length < 2) return;
          const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
          if (Math.abs(delta) < 24) return;
          event.preventDefault();
          const now = performance.now();
          if (now - lastWheelAt.current < 260) return;
          lastWheelAt.current = now;
          moveBy(delta > 0 ? 1 : -1);
        }}
      >
        {isDesktop && items.length > 1 && (
          <>
            <button type="button" aria-label={language === "ru" ? "Предыдущий тайтл" : "Previous title"} onClick={() => moveBy(-1)} className="absolute left-2 top-1/2 z-[220] hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/60 text-white shadow-lg backdrop-blur-md transition hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47724] md:grid">
              <ChevronLeft className="h-6 w-6" aria-hidden="true" />
            </button>
            <button type="button" aria-label={language === "ru" ? "Следующий тайтл" : "Next title"} onClick={() => moveBy(1)} className="absolute right-2 top-1/2 z-[220] hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/60 text-white shadow-lg backdrop-blur-md transition hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47724] md:grid">
              <ChevronRight className="h-6 w-6" aria-hidden="true" />
            </button>
          </>
        )}
        {offsets.map((slot) => {
          const index = wrapIndex(activeIndex + slot, items.length);
          const anime = items[index];
          const position = slot + dragOffset;
          const angle = position * angleStep;
          const visualAngle = angle * (reduceMotion.current ? 0.55 : 1);
          const distance = Math.abs(position);
          const x = Math.sin(angle) * ringRadius;
          const z = (Math.cos(angle) - 1) * ringRadius;
          const scale = Math.max(isDesktop ? 0.48 : 0.42, 1 - distance * (isDesktop ? 0.14 : 0.18));
          const blur = Math.max(0, distance - 1.15) * 1.15;
          const opacity = Math.max(0.38, 1 - Math.max(0, distance - 1) * 0.18);
          const isCenter = Math.abs(position) < 0.01;
          const title = displayAnimeTitle(anime, language);
          return (
            <div
              key={anime.id}
              data-anime-id={anime.id}
              className="yubera-favorites-card absolute left-1/2 top-[8px] block aspect-[2/3] w-[clamp(136px,36vw,158px)] overflow-hidden rounded-[19px] border border-white/25 bg-[#202126] text-left shadow-[0_12px_28px_rgba(0,0,0,.38)] md:top-[18px] md:w-[clamp(164px,17vw,196px)]"
              style={{
                zIndex: 100 - Math.round(distance * 10),
                opacity,
                filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none",
                transform: `translate3d(calc(-50% + ${x.toFixed(1)}px), 0, ${z.toFixed(1)}px) rotateY(${(visualAngle * 180 / Math.PI).toFixed(1)}deg) scale(${scale.toFixed(3)})`,
                transition: isDragging ? "none" : reduceMotion.current ? "transform 80ms ease-out, filter 80ms ease-out, opacity 80ms ease-out" : `transform ${TRANSITION_MS}ms cubic-bezier(.2,.72,.22,1), filter ${TRANSITION_MS}ms ease, opacity ${TRANSITION_MS}ms ease`,
                transformOrigin: "50% 50%",
                pointerEvents: distance > 2.8 ? "none" : "auto",
                backfaceVisibility: "hidden",
                willChange: "transform, filter, opacity",
              }}
            >
              <button
                type="button"
                aria-label={title}
                aria-current={isCenter ? "true" : undefined}
                data-carousel-slot={slot}
                onClick={() => { if (!suppressClick.current) selectCard(anime, slot); }}
                className="absolute inset-0 h-full w-full overflow-hidden rounded-[inherit] text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F47724]"
              >
              <PosterArt anime={anime} showAgeRating={false} className="absolute inset-0 h-full w-full" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent via-45% to-black/90" />
              {anime.status !== "Анонс" && typeof anime.rating === "number" && Number.isFinite(anime.rating) && (
                <span className="absolute left-3 top-3 z-[2] inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1.5 text-xs font-bold text-white backdrop-blur-sm">
                  <Star className="h-3.5 w-3.5 fill-[#F4B942] text-[#F4B942]" aria-hidden="true" />
                  {anime.rating.toFixed(1)}
                </span>
              )}
              {anime.ageRating?.trim() && (
                <span className="absolute right-3 top-3 z-[2] rounded-full bg-black/65 px-2.5 py-1.5 text-xs font-bold text-white backdrop-blur-sm">{anime.ageRating.trim()}</span>
              )}
              <span className="absolute inset-x-3 bottom-3 z-[2] line-clamp-2 text-sm font-bold leading-tight text-white drop-shadow-[0_2px_5px_rgba(0,0,0,.95)] sm:text-base">
                {title}
              </span>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[44%] bg-gradient-to-t from-black/65 to-transparent" />
              </button>
              <button
                type="button"
                data-favorite-remove
                aria-label={language === "ru" ? `Убрать ${title} из избранного` : `Remove ${title} from favorites`}
                onClick={(event) => {
                  event.stopPropagation();
                  removeFavorite(anime);
                }}
                className="absolute bottom-[48px] right-3 z-[4] grid h-7 w-7 place-items-center rounded-full bg-black/55 text-[#FF4355] shadow-lg backdrop-blur-sm transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4355]"
              >
                <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {(loading || unresolvedCount > 0 || loadError) && (
        <p role="status" className="mx-2 mt-1 rounded-xl border border-[#35363D] bg-[#1A1B20] px-3 py-2 text-xs leading-relaxed text-[#A7A7AD]">
          {loading ? (language === "ru" ? "Загружаем остальные избранные тайтлы…" : "Loading remaining favorites…") : loadError ? (language === "ru" ? "Не все избранные тайтлы удалось загрузить." : "Some favorites could not be loaded.") : (language === "ru" ? `Не удалось загрузить тайтлов: ${unresolvedCount}.` : `Could not load ${unresolvedCount} titles.`)}
        </p>
      )}
      <div className="mt-1 flex justify-center gap-1.5" aria-hidden="true">
        {items.length <= 7 && items.map((item, index) => (
          <span key={item.id} className={`h-2 w-2 rounded-full transition-colors ${index === activeIndex ? "bg-[#F47724]" : "bg-white/25"}`} />
        ))}
      </div>
    </section>
  );
}
