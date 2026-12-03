import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Dices, Play, Star } from "lucide-react";
import type { Anime } from "@/data/anime";
import { displayAnimeTitle, useYumePreferences } from "@/data/preferences";
import { PosterArt } from "./Poster";

export function RandomAnimeScreen({ anime, onBack, onOpen, onRandom, telegramMiniApp = false }: {
  anime: Anime | null;
  onBack: () => void;
  onOpen: (anime: Anime) => void;
  onRandom: () => Anime | null;
  telegramMiniApp?: boolean;
}) {
  const { language } = useYumePreferences();
  const ru = language === "ru";
  const [rolling, setRolling] = useState(false);
  const [fadeCard, setFadeCard] = useState(false);
  const timers = useRef<number[]>([]);
  const reducedMotion = useRef(false);

  useEffect(() => {
    reducedMotion.current = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    return () => timers.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const roll = () => {
    if (rolling) return;
    setRolling(true);
    setFadeCard(true);
    const fadeOut = reducedMotion.current ? 0 : 160;
    const total = reducedMotion.current ? 0 : 650;
    const fadeTimer = window.setTimeout(() => {
      onRandom();
      setFadeCard(false);
      timers.current = timers.current.filter((timer) => timer !== fadeTimer);
    }, fadeOut);
    timers.current.push(fadeTimer);
    const unlockTimer = window.setTimeout(() => {
      setRolling(false);
      timers.current = timers.current.filter((timer) => timer !== unlockTimer);
    }, total);
    timers.current.push(unlockTimer);
  };

  return (
    <main id="main-content" className="yubera-random-page yubera-with-bottom-nav px-3 pb-10 sm:px-4">
      <div className="mx-auto w-full max-w-[820px]">
        {!telegramMiniApp && <button type="button" onClick={onBack} className="mb-5 inline-flex h-10 items-center gap-2 rounded-full px-3 text-muted-foreground transition hover:bg-accent hover:text-foreground" aria-label={ru ? "Назад" : "Back"}>
          <ArrowLeft className="h-5 w-5" />{ru ? "Назад" : "Back"}
        </button>}
        <div className="yubera-random-heading">
          <Dices className="h-12 w-12 shrink-0 text-primary" strokeWidth={1.7} />
          <div>
            <h1>{ru ? "Случайное аниме" : "Random anime"}</h1>
            <p>{ru ? "Мы выбрали для тебя тайтл из нашего каталога" : "We picked a title from our catalogue"}</p>
          </div>
        </div>
        <section className={"yubera-random-card" + (fadeCard ? " is-fading" : "")} aria-live="polite">
          {anime ? (
            <>
              <div key={anime.id} className="yubera-random-details">
                <PosterArt anime={anime} showAgeRating={false} className="yubera-random-poster" />
                <div className="yubera-random-copy">
                  <h2>{displayAnimeTitle(anime, language)}</h2>
                  <p className="yubera-random-original">{anime.original || anime.englishTitle || ""}</p>
                  <div className="yubera-random-meta">
                    {typeof anime.rating === "number" && <span className="is-rating"><Star className="h-4 w-4 fill-current" />{anime.rating.toFixed(1)}</span>}
                    {anime.year > 0 && <span>{anime.year}</span>}
                    {anime.kind && <span>{anime.kind}</span>}
                    {anime.episodes > 0 && <span>{anime.episodes} {ru ? "сер." : "eps"}</span>}
                    <span>{anime.status}</span>
                  </div>
                  {anime.genres.length > 0 && <p className="yubera-random-genres"><strong>{ru ? "Жанры:" : "Genres:"}</strong> {anime.genres.slice(0, 5).join(", ")}</p>}
                  {anime.description && <p className="yubera-random-description">{anime.description}</p>}
                </div>
              </div>
              <div className="yubera-random-actions">
                <button type="button" onClick={() => onOpen(anime)} className="yubera-random-open"><Play className="h-5 w-5 fill-current" />{ru ? "Открыть аниме" : "Open anime"}</button>
                <button type="button" onClick={roll} disabled={rolling} className="yubera-random-again"><Dices className={"h-6 w-6" + (rolling ? " is-rolling" : "")} />{ru ? "Ещё раз" : "Again"}</button>
              </div>
            </>
          ) : (
            <div className="yubera-random-empty">
              <p>{ru ? "Не удалось подобрать аниме. Каталог пока недоступен." : "No anime could be selected. The catalogue is unavailable."}</p>
              <button type="button" onClick={roll} disabled={rolling} className="yubera-random-again"><Dices className={"h-6 w-6" + (rolling ? " is-rolling" : "")} />{ru ? "Повторить" : "Retry"}</button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
