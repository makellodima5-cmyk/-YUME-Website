import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Heart, Star } from "lucide-react";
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

const ANGLE_STEP = 0.58;
const RING_RADIUS = 248;
const TRANSITION_MS = 480;

function wrapIndex(index: number, length: number): number {
  return ((index % length) + length) % length;
}

function visibleOffsets(length: number): number[] {
  if (length <= 1) return [0];
  if (length === 2) return [-1, 0, 1];
  if (length <= 4) return [-1, 0, 1];
  if (length <= 6) return [-2, -1, 0, 1, 2];
  return [-3, -2, -1, 0, 1, 2, 3];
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
  const pointer = useRef<{ id: number; x: number; y: number; lastX: number; startedAt: number; horizontal: boolean } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useRef(false);
  const suppressClick = useRef(false);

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
  }, []);

  const activeIndex = Math.max(0, items.findIndex((item) => item.id === activeId));
  const offsets = useMemo(() => visibleOffsets(items.length), [items.length]);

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

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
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

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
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
      const stepWidth = Math.max(112, width * 0.42);
      setDragOffset(Math.max(-1.2, Math.min(1.2, dx / stepWidth)));
    }
  };

  const finishPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = pointer.current;
    if (!current || current.id !== event.pointerId) return;
    pointer.current = null;
    if (!current.horizontal) return;
    const dx = event.clientX - current.x;
    const elapsed = Math.max(1, performance.now() - current.startedAt);
    const velocity = Math.abs(dx) / elapsed;
    const width = viewportRef.current?.clientWidth || window.innerWidth || 360;
    const stepWidth = Math.max(112, width * 0.42);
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

  const removeFavorite = (anime: Anime, slot: number) => {
    if (openTimer.current) clearTimeout(openTimer.current);
    const currentIndex = items.findIndex((item) => item.id === anime.id);
    const next = items.length > 1 ? items[wrapIndex(currentIndex + 1, items.length)] : null;
    if (anime.id === activeId && next) setActiveId(next.id);
    telegramHapticImpact("light");
    onRemove(anime);
    if (slot !== 0 && anime.id !== activeId) return;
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
        className="yubera-favorites-ring relative mx-auto h-[390px] w-full max-w-[620px] select-none overflow-hidden"
        data-testid="favorites-3d-ring"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        style={{ touchAction: "pan-y", perspective: "1050px", perspectiveOrigin: "50% 43%" }}
      >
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
