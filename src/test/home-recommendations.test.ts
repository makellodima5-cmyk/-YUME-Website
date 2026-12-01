import { afterEach, describe, expect, it } from "vitest";
import type { Anime } from "@/data/anime";
import type { PlaybackProgressEntry } from "@/data/playback-progress";
import { buildHomeRecommendations, getHomeRecommendations, HOME_RECOMMENDATIONS_STORAGE_KEY, HOME_RECOMMENDATIONS_TTL_MS } from "@/data/home-recommendations";

const anime = (id: string, genres: string[], rating: number, episodes = 12, status: Anime["status"] = "Вышел"): Anime => ({
  id, title: "Anime " + id, original: id, year: 2024, episodes, rating, genres, status,
  description: "", hue: 0, glyph: "ア", kodikAvailable: true,
});

const completed = (animeId: string, episode = 1): PlaybackProgressEntry => ({
  animeId, title: "Anime " + animeId, episode, positionSeconds: 1400, durationSeconds: 1400,
  completed: true, updatedAt: "2026-01-01T00:00:00.000Z",
});

afterEach(() => {
  window.localStorage.removeItem(HOME_RECOMMENDATIONS_STORAGE_KEY);
});

describe("home recommendation policy", () => {
  it("uses a random stable daily selection for new users without viewing history", () => {
    const catalog = Array.from({ length: 30 }, (_, index) => anime(String(index + 1), ["Genre " + index], 6 + index / 10));
    const first = getHomeRecommendations(catalog, [], Date.parse("2026-11-30T12:00:00.000Z"));
    const second = getHomeRecommendations(catalog, [], Date.parse("2026-11-30T18:00:00.000Z"));
    expect(first).toHaveLength(5);
    expect(second.map(item => item.id)).toEqual(first.map(item => item.id));
  });

  it("switches immediately to genre-personalized recommendations when an episode is completed", () => {
    const catalog = [
      anime("1", ["Romance"], 7.1),
      anime("2", ["Romance", "Drama"], 8.0),
      anime("3", ["Drama"], 9.5),
      anime("4", ["Action"], 9.8),
      anime("5", ["Romance"], 7.4),
      anime("6", ["Romance"], 7.6),
      anime("7", ["Romance"], 7.8),
    ];
    const recommendations = buildHomeRecommendations(catalog, [completed("1")], 0);
    expect(recommendations).toHaveLength(5);
    expect(recommendations[0]?.genres).toContain("Romance");
  });

  it("does not recommend a fully completed title but keeps ongoing titles eligible", () => {
    const catalog = [
      anime("finished", ["Fantasy"], 9.0, 12, "Вышел"),
      anime("ongoing", ["Fantasy"], 8.8, 24, "Онгоинг"),
      ...Array.from({ length: 5 }, (_, index) => anime(String(index + 3), ["Fantasy"], 8.0)),
    ];
    const recommendations = buildHomeRecommendations(catalog, [completed("finished", 12), completed("ongoing", 24)], 0);
    expect(recommendations.map(item => item.id)).not.toContain("finished");
    expect(recommendations.map(item => item.id)).toContain("ongoing");
  });

  it("does not mark a title complete when only its finale episode is completed", () => {
    const catalog = [
      anime("skipped-to-finale", ["Fantasy"], 9.0, 12, "Вышел"),
      ...Array.from({ length: 5 }, (_, index) => anime(String(index + 2), ["Fantasy"], 8.0)),
    ];
    const recommendations = buildHomeRecommendations(catalog, [completed("skipped-to-finale", 12)], 0);
    expect(recommendations.map(item => item.id)).toContain("skipped-to-finale");
  });

  it("counts a watched title's genres once regardless of completed episode count", () => {
    const catalog = [
      anime("action-watched", ["Action"], 8.0, 12),
      anime("romance-watched", ["Romance"], 8.0, 12),
      anime("action-recommendation", ["Action"], 8.0, 12),
      anime("romance-recommendation", ["Romance"], 9.0, 12),
      anime("other-1", ["Other"], 8.0, 12),
      anime("other-2", ["Other"], 7.0, 12),
      anime("other-3", ["Other"], 6.0, 12),
    ];
    const progress = [
      completed("action-watched", 1),
      completed("action-watched", 2),
      completed("action-watched", 3),
      completed("romance-watched", 1),
      completed("romance-watched", 2),
    ];
    const recommendations = buildHomeRecommendations(catalog, progress, 0);
    expect(recommendations[0]?.id).toBe("romance-recommendation");
  });

  it("refreshes only after 24 hours or when watched-episode history changes", () => {
    const catalog = Array.from({ length: 8 }, (_, index) => anime(String(index + 1), ["Genre"], 8.0));
    const now = Date.parse("2026-11-30T12:00:00.000Z");
    getHomeRecommendations(catalog, [], now);
    const cached = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    getHomeRecommendations(catalog, [], now + HOME_RECOMMENDATIONS_TTL_MS - 1000);
    const unchanged = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    expect(unchanged.updatedAt).toBe(cached.updatedAt);
    getHomeRecommendations(catalog, [], now + HOME_RECOMMENDATIONS_TTL_MS);
    const expired = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    expect(expired.updatedAt).toBe(now + HOME_RECOMMENDATIONS_TTL_MS);
    getHomeRecommendations(catalog, [completed("1")], now + HOME_RECOMMENDATIONS_TTL_MS + 1000);
    const personalized = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    expect(personalized.historySignature).not.toBe(cached.historySignature);
    expect(personalized.updatedAt).toBe(now + HOME_RECOMMENDATIONS_TTL_MS + 1000);
  });
  it("revalidates cached recommendations when catalogue availability changes", () => {
    const catalog = Array.from({ length: 7 }, (_, index) => anime(String(index + 1), ["Genre"], 8.0));
    const now = Date.parse("2026-11-30T12:00:00.000Z");
    const first = getHomeRecommendations(catalog, [], now);
    const unavailableId = first[0]!.id;
    const updatedCatalog = catalog.map(item => item.id === unavailableId ? { ...item, kodikAvailable: false } : item);
    const refreshed = getHomeRecommendations(updatedCatalog, [], now + 1000);
    expect(refreshed.map(item => item.id)).not.toContain(unavailableId);
    const snapshot = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    expect(snapshot.animeIds).not.toContain(unavailableId);
    expect(snapshot.updatedAt).toBe(now + 1000);
  });

  it("refreshes the recommendation snapshot when the UTC recommendation day changes", () => {
    const catalog = Array.from({ length: 12 }, (_, index) => anime(String(index + 1), ["Genre"], 8.0));
    const beforeMidnight = Date.parse("2026-11-30T23:59:00.000Z");
    const afterMidnight = Date.parse("2026-12-01T00:01:00.000Z");
    getHomeRecommendations(catalog, [], beforeMidnight);
    const first = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    getHomeRecommendations(catalog, [], afterMidnight);
    const nextDay = JSON.parse(window.localStorage.getItem(HOME_RECOMMENDATIONS_STORAGE_KEY) ?? "{}");
    expect(nextDay.recommendationDay).toBe("2026-12-01");
    expect(nextDay.updatedAt).toBe(afterMidnight);
    expect(nextDay.updatedAt).not.toBe(first.updatedAt);
  });

});
