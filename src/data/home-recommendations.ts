import type { Anime } from "@/data/anime";
import type { PlaybackProgressEntry } from "@/data/playback-progress";

export const HOME_RECOMMENDATIONS_STORAGE_KEY = "yubera-home-recommendations-v1";
export const HOME_RECOMMENDATIONS_TTL_MS = 24 * 60 * 60 * 1000;

type Snapshot = {
  updatedAt: number;
  recommendationDay: string;
  historySignature: string;
  animeIds: string[];
};

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], seed: number): T[] {
  const result = items.slice();
  const random = seededRandom(seed);
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function isOngoingOrUpcoming(anime: Anime): boolean {
  const status = anime.status.toLowerCase();
  return ["ongoing", "airing", "онгоинг", "выходит", "анонс", "upcoming", "planned", "not yet aired"].some((marker) => status.includes(marker));
}

function fullyCompletedAnimeIds(progress: PlaybackProgressEntry[], catalog: Anime[]): Set<string> {
  const completedByAnime = new Map<string, Set<number>>();
  for (const entry of progress) {
    if (!entry.completed || !Number.isInteger(entry.episode) || entry.episode < 1) continue;
    const episodes = completedByAnime.get(entry.animeId) ?? new Set<number>();
    episodes.add(entry.episode);
    completedByAnime.set(entry.animeId, episodes);
  }
  return new Set(catalog.filter((anime) => {
    const total = anime.episodes;
    if (!Number.isFinite(total) || total <= 0 || isOngoingOrUpcoming(anime)) return false;
    const episodes = completedByAnime.get(anime.id);
    if (!episodes || episodes.size < total) return false;
    for (let episode = 1; episode <= total; episode += 1) {
      if (!episodes.has(episode)) return false;
    }
    return true;
  }).map((anime) => anime.id));
}

function historySignature(progress: PlaybackProgressEntry[], catalog: Anime[]): string {
  const byId = new Map(catalog.map((anime) => [anime.id, anime]));
  const completedEntries = progress.filter((entry) => entry.completed && byId.has(entry.animeId));
  const genreCounts = new Map<string, number>();
  const completedAnimeIds = new Set(completedEntries.map((entry) => entry.animeId));
  for (const animeId of completedAnimeIds) {
    for (const genre of byId.get(animeId)?.genres ?? []) {
      const normalized = genre.trim().toLocaleLowerCase();
      if (normalized) genreCounts.set(normalized, (genreCounts.get(normalized) ?? 0) + 1);
    }
  }
  const episodeKeys = completedEntries
    .map((entry) => entry.animeId + ":" + (entry.seasonNumber ?? 1) + ":" + entry.episode)
    .sort();
  return episodeKeys.length ? episodeKeys.join(",") + "|" + Array.from(genreCounts.entries()).sort(([a],[b]) => a.localeCompare(b)).map(([g,c]) => g + ":" + c).join(",") : "new-user";
}

function selectPool(catalog: Anime[], progress: PlaybackProgressEntry[], seed: number): Anime[] {
  const fullyCompleted = fullyCompletedAnimeIds(progress, catalog);
  const eligible = catalog.filter((anime) => anime.id !== "" && !fullyCompleted.has(anime.id) && anime.kodikAvailable !== false);
  const watchedGenres = new Map<string, number>();
  const completedAnimeIds = new Set(progress.filter((entry) => entry.completed).map((entry) => entry.animeId));
  for (const animeId of completedAnimeIds) {
    const anime = catalog.find((item) => item.id === animeId);
    for (const genre of anime?.genres ?? []) {
      const normalized = genre.trim().toLocaleLowerCase();
      if (normalized) watchedGenres.set(normalized, (watchedGenres.get(normalized) ?? 0) + 1);
    }
  }
  if (watchedGenres.size === 0) {
    return shuffle(eligible, seed).slice(0, 20);
  }
  return eligible
    .slice()
    .sort((a, b) => {
      const score = (anime: Anime) => anime.genres.reduce((sum, genre) => sum + (watchedGenres.get(genre.trim().toLocaleLowerCase()) ?? 0), 0);
      const combinedScore = (anime: Anime) => score(anime) * 10 + (anime.rating ?? 0);
      const rankedScore = combinedScore(b) - combinedScore(a);
      if (rankedScore !== 0) return rankedScore;
      return a.title.localeCompare(b.title);
    })
    .slice(0, 20);
}

export function buildHomeRecommendations(catalog: Anime[], progress: PlaybackProgressEntry[], seed: number): Anime[] {
  const pool = selectPool(catalog, progress, seed);
  if (!pool.length) return [];
  const rotation = seed % pool.length;
  return [...pool.slice(rotation), ...pool.slice(0, rotation)].slice(0, 5);
}

export function getHomeRecommendations(catalog: Anime[], progress: PlaybackProgressEntry[], now = Date.now()): Anime[] {
  const signature = historySignature(progress, catalog);
  const recommendationDay = new Date(now).toISOString().slice(0, 10);
  const dailySeed = stableHash(recommendationDay + "|" + signature);
  const fresh = () => buildHomeRecommendations(catalog, progress, dailySeed);
  if (typeof window === "undefined") return fresh();
  try {
    const raw = window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY);
    if (raw) {
      const snapshot = JSON.parse(raw) as Snapshot;
      const isValid = Number.isFinite(snapshot.updatedAt)
        && snapshot.recommendationDay === recommendationDay
        && snapshot.historySignature === signature
        && Array.isArray(snapshot.animeIds)
        && snapshot.updatedAt <= now
        && now - snapshot.updatedAt < HOME_RECOMMENDATIONS_TTL_MS;
      if (isValid) {
        const byId = new Map(catalog.map((anime) => [anime.id, anime]));
        const cached = snapshot.animeIds.map((id) => byId.get(id)).filter((anime): anime is Anime => Boolean(anime));
        const eligibleIds = new Set(selectPool(catalog, progress, dailySeed).map((anime) => anime.id));
        const cacheContainsOnlyEligible = cached.length === snapshot.animeIds.length
          && cached.length > 0
          && cached.every((anime) => eligibleIds.has(anime.id));
        if (cacheContainsOnlyEligible) return cached;
      }
    }
    const selected = fresh();
    window.localStorage.setItem(HOME_RECOMMENDATIONS_STORAGE_KEY, JSON.stringify({
      updatedAt: now,
      recommendationDay,
      historySignature: signature,
      animeIds: selected.map((anime) => anime.id),
    } satisfies Snapshot));
    return selected;
  } catch {
    return fresh();
  }
}
