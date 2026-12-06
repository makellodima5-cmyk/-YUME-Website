import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Star, Megaphone, Radio, Layers, Send, Dices, Play, MoreVertical, Clock } from "lucide-react";
import type { Anime } from "@/data/anime";
import { COLLECTIONS } from "@/data/anime";
import { displayAnimeTitle, displayAnimeKind, useYumePreferences, type TranslationKey } from "@/data/preferences";
import { PosterArt } from "./Poster";
import type { View } from "./Header";
import { matchesCollectionGenres } from "@/data/catalog-utils";
import { readPlaybackProgress, readContinueWatchingHiddenIds, hideContinueWatchingAnime, PLAYBACK_PROGRESS_UPDATED_EVENT, type PlaybackProgressEntry } from "@/data/playback-progress";
import { getHomeRecommendations } from "@/data/home-recommendations";
import { HomeRecommendationCarousel } from "./HomeRecommendationCarousel";

type HomeExperienceProps = {
  animeList: Anime[];
  popular: Anime[];
  newReleases: Anime[];
  announcements: Anime[];
  airing: Anime[];
  onSelect: (anime: Anime) => void;
  onSeeAll: (view: View) => void;
  onOpenCollection: (id: string) => void;
  onSupport: () => void;
  showSupport?: boolean;
};

function HomeSection({ title, action, icon, className, children }: {
  title: string;
  action: ReactNode;
  icon?: "announcements" | "airing";
  className?: string;
  children: ReactNode;
}) {
  const Icon = icon === "announcements" ? Megaphone : icon === "airing" ? Radio : null;
  return (
    <section className={`yubera-home-section ${className ?? ""}`}>
      <div className="yubera-home-section-heading">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon ? <Icon className="h-6 w-6 shrink-0 text-primary" strokeWidth={2.2} /> : <span className="yubera-home-section-mark" />}
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}


export function hasWatchedNinetyPercentOfTitle(anime: Anime | undefined, entries: PlaybackProgressEntry[]): boolean {
  if (!anime || !Number.isInteger(anime.episodes) || anime.episodes <= 0) return false;
  const latestByEpisode = new Map<string, PlaybackProgressEntry>();
  for (const entry of entries) {
    if (entry.animeId !== anime.id) continue;
    const key = (entry.seasonNumber ?? 1) + ":" + entry.episode;
    const previous = latestByEpisode.get(key);
    if (!previous || Date.parse(entry.updatedAt) > Date.parse(previous.updatedAt)) latestByEpisode.set(key, entry);
  }
  let watchedEpisodeEquivalent = 0;
  for (const entry of latestByEpisode.values()) {
    if (entry.completed) {
      watchedEpisodeEquivalent += 1;
      continue;
    }
    const duration = entry.durationSeconds && entry.durationSeconds > 0
      ? entry.durationSeconds
      : anime.episodes > 1 ? 24 * 60 : null;
    if (duration) watchedEpisodeEquivalent += Math.min(1, entry.positionSeconds / duration);
  }
  return watchedEpisodeEquivalent / anime.episodes >= 0.9;
}

function ContinueWatchingSection({ animeList, language }: { animeList: Anime[]; language: "ru" | "en" }) {
  const [items, setItems] = useState<PlaybackProgressEntry[]>([]);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [remote, setRemote] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const animeById = useMemo(() => new Map(animeList.map((anime) => [anime.id, anime])), [animeList]);
  useEffect(() => {
    let cancelled = false;
    const localItems = (): PlaybackProgressEntry[] => {
      const hidden = new Set(readContinueWatchingHiddenIds());
      const progress = readPlaybackProgress();
      const latest = new Map<string, PlaybackProgressEntry>();
      for (const entry of progress) {
        const previous = latest.get(entry.animeId);
        if (!previous || Date.parse(entry.updatedAt) > Date.parse(previous.updatedAt)) latest.set(entry.animeId, entry);
      }
      return [...latest.values()].filter((entry) =>
        !hidden.has(entry.animeId) &&
        !hasWatchedNinetyPercentOfTitle(animeById.get(entry.animeId), progress) &&
        (!entry.completed || Boolean(entry.nextEpisode))
      ).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    };
    const normalizeRemoteItems = (entries: PlaybackProgressEntry[]): PlaybackProgressEntry[] => {
      const localProgress = readPlaybackProgress();
      const localByEpisode = new Map<string, PlaybackProgressEntry>();
      const latestLocalByAnime = new Map<string, PlaybackProgressEntry>();
      for (const entry of localProgress) {
        const episodeKey = entry.animeId + ":" + (entry.seasonNumber ?? 1) + ":" + entry.episode;
        const episodePrevious = localByEpisode.get(episodeKey);
        if (!episodePrevious || Date.parse(entry.updatedAt) > Date.parse(episodePrevious.updatedAt)) localByEpisode.set(episodeKey, entry);
        const previous = latestLocalByAnime.get(entry.animeId);
        if (!previous || Date.parse(entry.updatedAt) > Date.parse(previous.updatedAt)) latestLocalByAnime.set(entry.animeId, entry);
      }
      return entries.map((entry) => {
        const latestLocal = latestLocalByAnime.get(entry.animeId);
        const localIsCurrent = Boolean(latestLocal && Date.parse(latestLocal.updatedAt) >= Date.parse(entry.updatedAt) - 60_000);
        const local = localIsCurrent ? latestLocal : localByEpisode.get(entry.animeId + ":" + (entry.seasonNumber ?? 1) + ":" + entry.episode);
        const seasonNumber = localIsCurrent ? latestLocal?.seasonNumber : entry.seasonNumber;
        const episodeNumber = localIsCurrent ? latestLocal?.episode : entry.episode;
        const duration = localIsCurrent ? latestLocal?.durationSeconds ?? entry.durationSeconds ?? null : entry.durationSeconds ?? local?.durationSeconds ?? null;
        const position = localIsCurrent ? latestLocal?.positionSeconds ?? entry.positionSeconds : entry.positionSeconds || local?.positionSeconds || 0;
        return {
          ...entry,
          seasonNumber: seasonNumber ?? entry.seasonNumber,
          episode: episodeNumber ?? entry.episode,
          positionSeconds: position,
          durationSeconds: duration,
          translationId: entry.translationId || local?.translationId || "",
          translationTitle: entry.translationTitle || local?.translationTitle || "",
          posterUrl: entry.posterUrl || local?.posterUrl,
          // Completion is an explicit player "ended" event, never a transient timeupdate ratio.
          completed: entry.completed,
          // Never synthesize an episode number from the catalogue total: only
          // the selected voice-over's actual episode list can establish a next episode.
          nextEpisode: localIsCurrent ? latestLocal?.nextEpisode ?? entry.nextEpisode : entry.nextEpisode ?? local?.nextEpisode,
          nextSeason: localIsCurrent ? latestLocal?.nextSeason ?? entry.nextSeason : entry.nextSeason ?? local?.nextSeason,
        };
      }).filter((entry) =>
        !hasWatchedNinetyPercentOfTitle(animeById.get(entry.animeId), localProgress) &&
        (!entry.completed || Boolean(entry.nextEpisode))
      ).sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
    };
    setLoaded(false);
    setRemote(false);
    fetch("/api/continue-watching", { credentials: "same-origin", cache: "no-store" }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { authenticated?: boolean; items?: PlaybackProgressEntry[] };
      if (cancelled) return;
      if (response.ok && payload.authenticated === true && Array.isArray(payload.items)) {
        setRemote(true);
        setItems(normalizeRemoteItems(payload.items));
      } else {
        setItems(localItems());
      }
    }).catch(() => {
      if (!cancelled) setItems(localItems());
    }).finally(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [animeList]);
  useEffect(() => {
    const refresh = () => {
      if (!loaded) return;
      const progress = readPlaybackProgress();
      const latest = new Map<string, PlaybackProgressEntry>();
      for (const entry of progress) {
        const previous = latest.get(entry.animeId);
        if (!previous || Date.parse(entry.updatedAt) > Date.parse(previous.updatedAt)) latest.set(entry.animeId, entry);
      }
      if (remote) {
        // Account-backed cards also react immediately to this device's fresh playback
        // state instead of waiting for a full page reload or the next API poll.
        setItems(current => current.flatMap(entry => {
          if (hasWatchedNinetyPercentOfTitle(animeById.get(entry.animeId), progress)) return [];
          const local = latest.get(entry.animeId);
          const next = local && Date.parse(local.updatedAt) >= Date.parse(entry.updatedAt) - 60_000
            ? { ...entry, ...local }
            : entry;
          return next.completed && !next.nextEpisode ? [] : [next];
        }));
        return;
      }
      const hidden = new Set(readContinueWatchingHiddenIds());
      setItems([...latest.values()].filter((entry) =>
        !hidden.has(entry.animeId) &&
        !hasWatchedNinetyPercentOfTitle(animeById.get(entry.animeId), progress) &&
        (!entry.completed || Boolean(entry.nextEpisode))
      ).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
    };
    window.addEventListener(PLAYBACK_PROGRESS_UPDATED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(PLAYBACK_PROGRESS_UPDATED_EVENT, refresh); window.removeEventListener("storage", refresh); };
  }, [remote, loaded, animeById]);
  useEffect(() => {
    if (!menuId) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-continue-menu-root]")) return;
      setMenuId(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuId(null);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuId]);

  const hide = (animeId: string) => {
    if (remote) {
      void fetch("/api/continue-watching", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "hide", animeId }) }).then((response) => {
        if (response.ok) setItems((current) => current.filter((entry) => entry.animeId !== animeId));
      }).catch(() => undefined);
    } else {
      hideContinueWatchingAnime(animeId);
      setItems((current) => current.filter((entry) => entry.animeId !== animeId));
    }
    setMenuId(null);
  };
  if (!items.length) return null;
  return (
    <HomeSection title={language === "ru" ? "Продолжить просмотр" : "Continue watching"} action={<span />}>
      <div className="yubera-home-continue-row">
        {items.map((item) => {
          const anime = animeList.find((candidate) => candidate.id === item.animeId);
          const durationForProgress = item.durationSeconds && item.durationSeconds > 0 ? item.durationSeconds : (anime && anime.episodes > 1 ? 24 * 60 : null);
          const completed = item.completed;
          const season = completed ? item.nextSeason ?? item.seasonNumber ?? 1 : item.seasonNumber ?? 1;
          const episode = completed ? item.nextEpisode ?? item.episode : item.episode;
          const progress = durationForProgress ? Math.min(100, Math.round(item.positionSeconds / durationForProgress * 100)) : 0;
          const href = "/anime/" + encodeURIComponent(item.animeId) + "?watch=1&season=" + season + "&episode=" + episode + (item.translationId ? "&translation=" + encodeURIComponent(item.translationId) : "");
          return (
            <article key={item.animeId} className="yubera-home-continue-card">
              <a href={href} className="yubera-home-continue-poster">
                {anime ? <PosterArt anime={anime} className="h-full w-full" /> : item.posterUrl ? <img src={item.posterUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
                <span className="yubera-home-continue-play"><Play aria-hidden="true" fill="currentColor" /></span>
              </a>
              <div className="yubera-home-continue-copy">
                <div className="flex min-w-0 items-start gap-2">
                  <a href={href} className="min-w-0 flex-1 line-clamp-2 text-[13px] font-bold leading-snug">{item.title || anime?.title}</a>
                  <button type="button" data-continue-menu-root className="shrink-0 rounded-full p-1 text-muted-foreground" aria-label={language === "ru" ? "Действия" : "Actions"} onClick={() => setMenuId(menuId === item.animeId ? null : item.animeId)}><MoreVertical className="h-4 w-4" /></button>
                </div>
                {menuId === item.animeId ? <div data-continue-menu-root className="yubera-home-continue-menu"><button type="button" onClick={() => hide(item.animeId)}>{language === "ru" ? "Убрать из продолжения просмотра" : "Remove from Continue Watching"}</button></div> : null}
                <span className="text-[11px] text-muted-foreground">{completed ? (language === "ru" ? "Следующая серия" : "Next episode") : (language === "ru" ? "Серия" : "Episode")} · {language === "ru" ? "Сезон" : "Season"} {season}, {language === "ru" ? "серия" : "ep."} {episode}</span>
                {item.translationTitle ? <span className="truncate text-[11px] text-muted-foreground">{item.translationTitle}</span> : null}
                {completed ? <span className="mt-auto text-[11px] font-bold text-primary">{language === "ru" ? "Начать просмотр" : "Start watching"}</span> : <span className="mt-auto flex items-center gap-1 text-[10px] text-muted-foreground"><Clock className="h-3 w-3" />{Math.floor(item.positionSeconds / 60)} {language === "ru" ? "мин. просмотрено" : "min watched"}{progress > 0 ? " · " + progress + "%" : ""}</span>}
                {!completed ? <span className="yubera-home-continue-progress"><span style={{ width: progress + "%" }} /></span> : null}
              </div>
            </article>
          );
        })}
      </div>
    </HomeSection>
  );
}

function HomeAnimeCard({ anime, onSelect }: { anime: Anime; onSelect: (anime: Anime) => void }) {
  const { language } = useYumePreferences();
  return (
    <article className="yubera-home-anime-card">
      <button type="button" onClick={() => onSelect(anime)} className="absolute inset-0 z-[1] rounded-[18px] text-left" aria-label={displayAnimeTitle(anime, language)}>
        <PosterArt anime={anime} className="h-full w-full" />
        <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/5 to-black/10" />
        {anime.status !== "Анонс" && typeof anime.rating === "number" && Number.isFinite(anime.rating) && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[11px] font-bold text-white"><Star className="h-3.5 w-3.5 fill-[#FFC044] text-[#FFC044]" />{anime.rating.toFixed(1)}</span>}
        <span className="absolute inset-x-2 bottom-2 line-clamp-2 text-[13px] font-bold leading-tight text-white">{displayAnimeTitle(anime, language)}</span>
      </button>
    </article>
  );
}

function stableCollectionPosterRank(collectionId: string, animeId: string): number {
  const value = collectionId + ":" + animeId;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function collectionCountLabel(count: number, language: "ru" | "en", t: (key: TranslationKey) => string): string {
  if (language === "en") return count + " " + t((count === 1 ? "collection.countOne" : "collection.countMany") as TranslationKey);
  const lastTwo = count % 100;
  const last = count % 10;
  const key = last === 1 && lastTwo !== 11
    ? "collection.countOne"
    : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
      ? "collection.countFew"
      : "collection.countMany";
  return count + " " + t(key as TranslationKey);
}

export function buildHomeCollectionCards(animeList: Anime[]) {
  return COLLECTIONS.slice(0, 3).map((collection) => {
    let count = 0;
    const topPosters: Array<{ anime: Anime; rank: number }> = [];

    for (const anime of animeList) {
      if (!matchesCollectionGenres(anime.genres, collection.genres)) continue;
      count += 1;
      topPosters.push({ anime, rank: stableCollectionPosterRank(collection.id, anime.id) });
      // Only the three lowest stable ranks are needed. Keeping this list bounded
      // avoids sorting every matching title during server-side rendering.
      topPosters.sort((a, b) => a.rank - b.rank || a.anime.id.localeCompare(b.anime.id));
      if (topPosters.length > 3) topPosters.pop();
    }

    return { collection, count, posters: topPosters.map((entry) => entry.anime) };
  }).filter((entry) => entry.count > 0);
}

export function HomeExperience({
  animeList, popular, newReleases, announcements, airing, onSelect, onSeeAll, onOpenCollection, onSupport, onRandomAnime, showSupport = false,
}: HomeExperienceProps) {
  const { language, t } = useYumePreferences();
  const ru = language === "ru";
  const [recommendations, setRecommendations] = useState<Anime[]>([]);
  useEffect(() => {
    const refreshRecommendations = () => setRecommendations(getHomeRecommendations(animeList, readPlaybackProgress()));
    refreshRecommendations();
    window.addEventListener(PLAYBACK_PROGRESS_UPDATED_EVENT, refreshRecommendations);
    window.addEventListener("storage", refreshRecommendations);
    return () => {
      window.removeEventListener(PLAYBACK_PROGRESS_UPDATED_EVENT, refreshRecommendations);
      window.removeEventListener("storage", refreshRecommendations);
    };
  }, [animeList]);
  const collectionCards = useMemo(() => buildHomeCollectionCards(animeList), [animeList]);
  const seeAll = (view: View) => <button type="button" onClick={() => onSeeAll(view)} className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-primary">{ru ? "Все" : "See all"} <ChevronRight className="h-4 w-4" /></button>;

  return (
    <main id="main-content" className="yubera-with-bottom-nav yubera-home-page px-3 pb-10 pt-0 sm:px-4">
      <div className="mx-auto w-full max-w-[1120px]">
        <HomeRecommendationCarousel items={recommendations} onSelect={onSelect} />



        <ContinueWatchingSection animeList={animeList} language={language} />

        {popular.length > 0 && <HomeSection title={ru ? "Популярное" : "Popular"} action={seeAll("popular")}><div className="yubera-home-horizontal-row">{popular.slice(0, 14).map(anime => <HomeAnimeCard key={anime.id} anime={anime} onSelect={onSelect} />)}</div></HomeSection>}

        {newReleases.length > 0 && <HomeSection title={ru ? "Новинки" : "New releases"} action={seeAll("new-releases")}><div className="yubera-home-horizontal-row">{newReleases.slice(0, 14).map(anime => <HomeAnimeCard key={anime.id} anime={anime} onSelect={onSelect} />)}</div></HomeSection>}

        {announcements.length > 0 && <HomeSection title={ru ? "Анонсы" : "Announcements"} action={seeAll("announcements")} icon="announcements"><div className="yubera-home-announcements">{announcements.slice(0, 8).map(anime => <button key={anime.id} type="button" onClick={() => onSelect(anime)} className="yubera-home-announcement"><PosterArt anime={anime} className="h-full w-[34%] shrink-0 rounded-[15px]" /><span className="min-w-0 flex-1 py-2 pr-2"><span className="block line-clamp-3 text-[13px] font-bold leading-snug">{displayAnimeTitle(anime, language)}</span><span className="mt-2 flex flex-wrap items-center gap-2"><span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-bold text-muted-foreground">{displayAnimeKind(anime.kind || "TV", language)}</span><span className="rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-bold text-primary">{ru ? "Анонс" : "Announced"}</span></span></span></button>)}</div></HomeSection>}

        {airing.length > 0 && <HomeSection title={ru ? "Сейчас выходит" : "Currently airing"} action={seeAll("airing")} icon="airing"><div className="yubera-home-horizontal-row">{airing.slice(0, 14).map(anime => <HomeAnimeCard key={anime.id} anime={anime} onSelect={onSelect} />)}</div></HomeSection>}

        <HomeSection title={ru ? "Подборки" : "Collections"} action={seeAll("collections")} className="yubera-home-collections-section">
          <div className="yubera-home-collections">
            {collectionCards.map(({ collection, count, posters }) => (
              <button
                key={collection.id}
                type="button"
                onClick={() => onOpenCollection(collection.id)}
                className="yubera-home-collection"
                aria-label={t((`collection.${collection.id}.title`) as TranslationKey) + ", " + collectionCountLabel(count, language, t)}
              >
                <span className="yubera-home-collection-posters" aria-hidden="true">
                  {posters[0] && <PosterArt anime={posters[0]} showAgeRating={false} className="yubera-home-collection-poster is-left" />}
                  {posters[1] && <PosterArt anime={posters[1]} showAgeRating={false} className="yubera-home-collection-poster is-center" />}
                  {posters[2] && <PosterArt anime={posters[2]} showAgeRating={false} className="yubera-home-collection-poster is-right" />}
                </span>
                <span className="yubera-home-collection-copy">
                  <span className="yubera-home-collection-title">{t((`collection.${collection.id}.title`) as TranslationKey)}</span>
                  <span className="yubera-home-collection-description">{t((`collection.${collection.id}.subtitle`) as TranslationKey)}</span>
                  <span className="yubera-home-collection-count"><Layers aria-hidden="true" /><span>{collectionCountLabel(count, language, t)}</span></span>
                </span>
                <ChevronRight className="yubera-home-collection-arrow" aria-hidden="true" />
              </button>
            ))}
          </div>
        </HomeSection>
        <button type="button" onClick={onRandomAnime} className="yubera-home-random-banner" aria-label={ru ? "Случайное аниме — подобрать тайтл" : "Random anime — pick a title"}>
          <span className="yubera-home-random-icon"><Dices aria-hidden="true" /></span>
          <span className="yubera-home-random-copy"><strong>{ru ? "Случайное аниме" : "Random anime"}</strong><span>{ru ? "Подобрать тайтл" : "Pick a title"}</span></span>
          <ChevronRight className="yubera-home-random-arrow" aria-hidden="true" />
        </button>

        {showSupport && (
        <button type="button" onClick={onSupport} className="group my-3 flex min-h-[78px] w-full items-center gap-3 rounded-[20px] border border-[#744532] bg-gradient-to-r from-[#1d1b21] via-[#28202a] to-[#33201f] px-3.5 py-2.5 text-left shadow-[0_0_18px_rgba(255,100,61,.12)] transition hover:border-[#ff765c]/80 sm:my-4 sm:px-5">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-[#805036]/60 bg-[#33231e] shadow-[0_0_14px_rgba(255,174,73,.22)]">
            <img src="/images/yubera/YUBERA_Plus_Crown_Simple.webp" alt="" className="h-9 w-9 object-contain" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold text-white">{ru ? "Поддержка и YUBERA Plus" : "Support and YUBERA Plus"}</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-white/65">{ru ? "Поддержи проект, оформи подписку и получи эксклюзивные бонусы" : "Support the project, subscribe and get exclusive benefits"}</span>
          </span>
          <ChevronRight aria-hidden="true" className="h-6 w-6 shrink-0 text-[#ff6245] transition-transform group-hover:translate-x-0.5" />
        </button>
        )}
      </div>
    </main>
  );
}
