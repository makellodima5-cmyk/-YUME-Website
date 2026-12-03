export type PlaybackProgressEntry = {
  animeId: string;
  title: string;
  englishTitle?: string;
  posterUrl?: string;
  episode: number;
  seasonNumber?: number;
  positionSeconds: number;
  durationSeconds: number | null;
  completed: boolean;
  translationId?: string;
  translationTitle?: string;
  nextSeason?: number;
  nextEpisode?: number;
  updatedAt: string;
};

export const PLAYBACK_PROGRESS_STORAGE_KEY = "yume-playback-progress-v1";
export const CONTINUE_WATCHING_HIDDEN_STORAGE_KEY = "yume-continue-watching-hidden-v1";
export const PLAYBACK_PROGRESS_UPDATED_EVENT = "yume-playback-progress-updated";

function normalizeEntry(value: unknown): PlaybackProgressEntry | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<PlaybackProgressEntry>;
  if (typeof item.animeId !== "string" || !/^\d{1,12}$/.test(item.animeId)) return null;
  if (typeof item.title !== "string" || !item.title.trim()) return null;
  if (!Number.isInteger(item.episode) || (item.episode ?? 0) < 1) return null;
  if (!Number.isFinite(item.positionSeconds) || (item.positionSeconds ?? -1) < 0) return null;
  if (item.durationSeconds !== null && item.durationSeconds !== undefined &&
      (!Number.isFinite(item.durationSeconds) || item.durationSeconds <= 0)) return null;
  if (typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt))) return null;

  const duration = item.durationSeconds ?? null;
  const position = item.positionSeconds ?? 0;
  const inferredCompleted = duration !== null && position / duration >= 0.95;
  return {
    animeId: item.animeId,
    title: item.title.trim().slice(0, 240),
    ...(typeof item.englishTitle === "string" && item.englishTitle.trim() ? { englishTitle: item.englishTitle.trim().slice(0, 240) } : {}),
    ...(typeof item.posterUrl === "string" && /^https?:\/\//i.test(item.posterUrl) ? { posterUrl: item.posterUrl } : {}),
    episode: item.episode ?? 1,
    seasonNumber: Number.isInteger(item.seasonNumber) && (item.seasonNumber ?? 0) > 0 ? item.seasonNumber : 1,
    positionSeconds: duration === null ? position : Math.min(position, duration),
    durationSeconds: duration,
    completed: item.completed === true || inferredCompleted,
    ...(typeof item.translationId === "string" && item.translationId ? { translationId: item.translationId.slice(0, 120) } : {}),
    ...(typeof item.translationTitle === "string" && item.translationTitle ? { translationTitle: item.translationTitle.slice(0, 160) } : {}),
    ...(Number.isInteger(item.nextSeason) && (item.nextSeason ?? 0) > 0 ? { nextSeason: item.nextSeason } : {}),
    ...(Number.isInteger(item.nextEpisode) && (item.nextEpisode ?? 0) > 0 ? { nextEpisode: item.nextEpisode } : {}),
    updatedAt: item.updatedAt,
  };
}

export function readPlaybackProgress(): PlaybackProgressEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(PLAYBACK_PROGRESS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeEntry)
      .filter((item): item is PlaybackProgressEntry => item !== null)
      // Older website builds wrote a zero-second entry as soon as an iframe loaded.
      // It is not playback and must not appear in local history or episode progress.
      .filter(item => item.positionSeconds >= 5 || item.completed)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  } catch {
    return [];
  }
}

function writeProgress(entries: PlaybackProgressEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYBACK_PROGRESS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // The episode indicators remain best-effort if browser storage is unavailable or full.
  }
  window.dispatchEvent(new Event(PLAYBACK_PROGRESS_UPDATED_EVENT));
}

/** Stores progress separately for each anime episode, retaining completion markers. */
export function savePlaybackProgress(entry: PlaybackProgressEntry): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeEntry(entry);
  if (!normalized) return;
  const current = readPlaybackProgress().filter(
    (item) => item.animeId !== normalized.animeId || item.episode !== normalized.episode || (item.seasonNumber ?? 1) !== (normalized.seasonNumber ?? 1),
  );
  current.unshift(normalized);
  writeProgress(current.slice(0, 500));
  clearContinueWatchingHidden(normalized.animeId);
}

/** Removes every locally saved episode-progress entry for one anime. */
export function removeAnimePlaybackProgress(animeId: string): void {
  if (typeof window === "undefined" || !/^\d{1,12}$/.test(animeId)) return;
  const current = readPlaybackProgress();
  const next = current.filter((entry) => entry.animeId !== animeId);
  if (next.length !== current.length) writeProgress(next);
}

/** Marks an episode as completed without discarding its history. */
export function markPlaybackEpisodeCompleted(entry: Omit<PlaybackProgressEntry, "completed" | "updatedAt">): void {
  const existing = readPlaybackProgress().find(
    (item) => item.animeId === entry.animeId && item.episode === entry.episode && (item.seasonNumber ?? 1) === (entry.seasonNumber ?? 1),
  );
  savePlaybackProgress({
    ...existing,
    ...entry,
    positionSeconds: Math.max(existing?.positionSeconds ?? 0, entry.positionSeconds),
    durationSeconds: entry.durationSeconds ?? existing?.durationSeconds ?? null,
    completed: true,
    updatedAt: new Date().toISOString(),
  });
}


export function readContinueWatchingHiddenIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(CONTINUE_WATCHING_HIDDEN_STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^\d{1,12}$/.test(id)) : [];
  } catch { return []; }
}

export function hideContinueWatchingAnime(animeId: string): void {
  if (typeof window === "undefined" || !/^\d{1,12}$/.test(animeId)) return;
  const ids = new Set(readContinueWatchingHiddenIds());
  ids.add(animeId);
  try { window.localStorage.setItem(CONTINUE_WATCHING_HIDDEN_STORAGE_KEY, JSON.stringify([...ids])); } catch { /* Best effort. */ }
  window.dispatchEvent(new Event(PLAYBACK_PROGRESS_UPDATED_EVENT));
}

export function clearContinueWatchingHidden(animeId: string): void {
  if (typeof window === "undefined") return;
  const next = readContinueWatchingHiddenIds().filter((id) => id !== animeId);
  try { window.localStorage.setItem(CONTINUE_WATCHING_HIDDEN_STORAGE_KEY, JSON.stringify(next)); } catch { /* Best effort. */ }
}
