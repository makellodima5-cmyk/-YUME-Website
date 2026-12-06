import { describe, expect, it } from "vitest";
import { ANIME } from "@/data/anime";
import { isUpcomingEpisodeDate, matchShikimoriRelatedAnime, mergeLiveAnimeDetails, selectRelatedAnime } from "@/data/catalog-details";

describe("live anime detail merge", () => {
  it("keeps the stored identity and poster while using fresh Shikimori metadata", () => {
    const stored = {
      ...ANIME[0]!,
      id: "42",
      title: "Stored title",
      englishTitle: "Stored English title",
      original: "Stored original",
      posterUrl: "https://cdn.example/stored-poster.jpg",
      rating: 7.1,
      description: "Stale description",
      status: "Онгоинг" as const,
      nextEpisodeAt: "2026-10-25T12:00:00Z",
      genres: ["Старый жанр"],
    };
    const live = {
      ...stored,
      title: "Live title",
      englishTitle: "Live English title",
      original: "Live original",
      posterUrl: "https://cdn.example/live-poster.jpg",
      rating: 8.9,
      description: "Fresh description",
      status: "Вышел" as const,
      nextEpisodeAt: undefined,
      genres: ["Новый жанр"],
      episodesAired: 12,
      airedOn: "2026-10-01",
    };

    expect(mergeLiveAnimeDetails(stored, live)).toMatchObject({
      id: "42",
      title: "Stored title",
      englishTitle: "Stored English title",
      original: "Stored original",
      posterUrl: "https://cdn.example/stored-poster.jpg",
      rating: 8.9,
      description: "Fresh description",
      status: "Вышел",
      nextEpisodeAt: undefined,
      genres: ["Новый жанр"],
      episodesAired: 12,
      airedOn: "2026-10-01",
    });
  });

  it("always preserves a stored Kitsu wide banner over refreshed generic artwork", () => {
    const stored = { ...ANIME[0]!, bannerUrl: "https://media.kitsu.io/anime/cover_images/42/original.jpg", bannerSource: "kitsu" as const };
    const live = { ...ANIME[0]!, bannerUrl: "https://cdn.example/live-opengraph.jpg", posterUrl: "https://cdn.example/live-poster.jpg" };
    expect(mergeLiveAnimeDetails(stored, live)).toMatchObject({
      bannerUrl: "https://media.kitsu.io/anime/cover_images/42/original.jpg",
      bannerSource: "kitsu",
      posterUrl: live.posterUrl,
    });
  });

  it("prefers a live Kitsu wide banner over a stored generic banner", () => {
    const stored = { ...ANIME[0]!, bannerUrl: "https://cdn.example/old-opengraph.jpg" };
    const live = { ...ANIME[0]!, bannerUrl: "https://media.kitsu.io/anime/cover_images/43/original.jpg" };
    expect(mergeLiveAnimeDetails(stored, live)).toMatchObject({
      bannerUrl: "https://media.kitsu.io/anime/cover_images/43/original.jpg",
      bannerSource: "kitsu",
    });
  });

  it("uses live artwork and rating only when the stored values are missing", () => {
    const stored = { ...ANIME[0]!, posterUrl: undefined, rating: null };
    const live = { ...ANIME[0]!, posterUrl: "https://cdn.example/live.jpg", rating: 8.2 };

    expect(mergeLiveAnimeDetails(stored, live)).toMatchObject({
      posterUrl: "https://cdn.example/live.jpg",
      rating: 8.2,
    });
  });
});

describe("next episode date validation", () => {
  it("rejects past timestamps and accepts future timestamps", () => {
    const now = Date.parse("2026-10-28T12:00:00Z");
    expect(isUpcomingEpisodeDate("2026-10-25T12:00:00Z", now)).toBe(false);
    expect(isUpcomingEpisodeDate("2026-10-29T12:00:00Z", now)).toBe(true);
  });

  it("keeps date-only releases through the end of their calendar day", () => {
    const now = Date.parse("2026-10-28T23:00:00Z");
    expect(isUpcomingEpisodeDate("2026-10-28", now)).toBe(true);
    expect(isUpcomingEpisodeDate("2026-10-27", now)).toBe(false);
  });
});

describe("related anime selection", () => {
  it("prioritizes shared genres before rating and excludes the current title", () => {
    const anime = { ...ANIME[0]!, id: "current", genres: ["Экшен", "Фэнтези"] };
    const candidates = [
      { ...ANIME[1]!, id: "same-genre", genres: ["Экшен"], rating: 7 },
      { ...ANIME[2]!, id: "two-genres", genres: ["Экшен", "Фэнтези"], rating: 6 },
      { ...ANIME[3]!, id: "unrelated", genres: ["Комедия"], rating: 9.9 },
      { ...anime, rating: 10 },
    ];

    expect(selectRelatedAnime(anime, candidates).map((item) => item.id))
      .toEqual(["two-genres", "same-genre", "unrelated"]);
  });

  it("keeps original catalogue order for equally ranked related titles", () => {
    const anime = { ...ANIME[0]!, id: "current", genres: ["Экшен"] };
    const candidates = [
      { ...ANIME[1]!, id: "first", genres: ["Экшен"], rating: 8.5 },
      { ...ANIME[2]!, id: "second", genres: ["Экшен"], rating: 8.5 },
      { ...ANIME[3]!, id: "third", genres: ["Экшен"], rating: 8.5 },
    ];
    expect(selectRelatedAnime(anime, candidates, 2).map((item) => item.id)).toEqual(["first", "second"]);
  });

  it("selects a bounded top-K from a large catalogue", () => {
    const anime = { ...ANIME[0]!, id: "current", genres: ["Экшен", "Фэнтези"] };
    const candidates = Array.from({ length: 2_000 }, (_, index) => ({
      ...ANIME[index % ANIME.length]!,
      id: String(index + 1),
      genres: index % 97 === 0 ? ["Экшен", "Фэнтези"] : index % 7 === 0 ? ["Экшен"] : ["Комедия"],
      rating: (index % 10) + 0.1,
    }));
    const originalLength = candidates.length;
    const selected = selectRelatedAnime(anime, candidates, 6);
    expect(selected).toHaveLength(6);
    expect(selected[0]?.genres).toEqual(["Экшен", "Фэнтези"]);
    expect(candidates).toHaveLength(originalLength);
  });

  it("honors the limit and does not mutate the candidate array", () => {
    const anime = { ...ANIME[0]!, id: "current", genres: ["Экшен"] };
    const candidates = [
      { ...ANIME[1]!, id: "first", genres: ["Экшен"], rating: 8 },
      { ...ANIME[2]!, id: "second", genres: ["Экшен"], rating: 9 },
    ];
    const originalIds = candidates.map((item) => item.id);
    expect(selectRelatedAnime(anime, candidates, 1).map((item) => item.id)).toEqual(["second"]);
    expect(candidates.map((item) => item.id)).toEqual(originalIds);
  });
});

describe("Shikimori franchise relation matching", () => {
  const catalog = [
    { ...ANIME[0]!, id: "catalog-10", shikimoriId: "10", catalogSource: "kodik" as const },
    { ...ANIME[1]!, id: "20" },
    { ...ANIME[2]!, id: "catalog-30", shikimoriId: "30", catalogSource: "kodik" as const },
    { ...ANIME[3]!, id: "40" },
  ];
  it("matches only anime entries in the catalogue by Shikimori ID and keeps relation labels", () => {
    const payload = [
      { relation: "sequel", relation_russian: "Сиквел", anime: { id: 20 } },
      { relation: "prequel", relation_russian: "Приквел", anime: { id: 30 } },
      { relation: "adaptation", relation_russian: "Адаптация", manga: { id: 50 } },
      { relation: "side_story", relation_russian: "Побочная история", anime: { id: 999 } },
      { relation: "sequel", relation_russian: "Сиквел", anime: { id: 10 } },
    ];
    expect(matchShikimoriRelatedAnime(payload, catalog, "10").map(entry => [entry.anime.id, entry.relation, entry.relationEnglish])).toEqual([["20", "Сиквел", "sequel"], ["catalog-30", "Приквел", "prequel"]]);
  });
  it("excludes duplicate, malformed and current-title relations", () => {
    const payload = [
      { relation: "sequel", relation_russian: "Сиквел", anime: { id: "20" } },
      { relation: "sequel", relation_russian: "Сиквел", anime: { id: 20 } },
      { relation: "prequel", relation_russian: "Приквел", anime: { id: "10" } },
      { relation: "unknown", anime: { id: "not-an-id" } },
      { relation: "missing", anime: null, manga: { id: 30 } },
    ];
    expect(matchShikimoriRelatedAnime(payload, catalog, "10").map(entry => entry.anime.id)).toEqual(["20"]);
  });
  it("does not mistake namespaced catalogue IDs for Shikimori IDs", () => {
    const worldArtOnly = { ...ANIME[0]!, id: "wa-cinema-10", catalogSource: "kodik" as const };
    const payload = [{ relation: "sequel", relation_russian: "Сиквел", anime: { id: 10 } }];
    expect(matchShikimoriRelatedAnime(payload, [worldArtOnly], "99")).toEqual([]);
  });
});
