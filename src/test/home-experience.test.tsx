import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHomeCollectionCards, hasWatchedNinetyPercentOfTitle, HomeExperience } from "@/components/yume/HomeExperience";
import type { Anime } from "@/data/anime";
import { HOME_RECOMMENDATIONS_STORAGE_KEY } from "@/data/home-recommendations";

vi.mock("@/data/preferences", () => ({
  displayAnimeKind: (kind: string) => kind,
  displayAnimeTitle: (anime: { title?: string }) => anime.title ?? "",
  useYumePreferences: () => ({
    language: "ru",
    t: (key: string) => key,
  }),
}));

vi.mock("@/data/shikimori", () => ({
  getShikimoriAnimeScreenshots: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock("@/data/playback-progress", () => ({
  readPlaybackProgress: () => [],
  readContinueWatchingHiddenIds: () => [],
  hideContinueWatchingAnime: vi.fn(),
  PLAYBACK_PROGRESS_UPDATED_EVENT: "yume-playback-progress-updated",
}));

vi.mock("@/components/yume/Poster", () => ({
  PosterArt: ({ anime }: { anime: Anime }) => <div data-testid="poster-fallback">{anime.title}</div>,
}));

function makeAnime(id: string, title: string): Anime {
  return {
    id,
    title,
    original: title,
    year: 2025,
    episodes: 12,
    rating: null,
    genres: ["Фэнтези"],
    status: "Вышел",
    description: "",
    hue: 0,
    glyph: "A",
    posterUrl: "",
    kodikAvailable: true,
  };
}

function renderHome(animeList: Anime[], onSelect = vi.fn(), onRandomAnime = vi.fn(), showSupport = false) {
  render(
    <HomeExperience
      animeList={animeList}
      popular={[]}
      newReleases={[]}
      announcements={[]}
      airing={[]}
      onSelect={onSelect}
      onSeeAll={vi.fn()}
      onOpenCollection={vi.fn()}
      onSupport={vi.fn()}
      onRandomAnime={onRandomAnime}
      showSupport={showSupport}
    />,
  );
  return onSelect;
}

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(HOME_RECOMMENDATIONS_STORAGE_KEY);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});


describe("Continue Watching title completion", () => {
  const anime = { ...makeAnime("90", "Ninety percent title"), episodes: 10 };
  const progress = (episode: number, completed: boolean, positionSeconds = 0) => ({
    animeId: "90",
    title: anime.title,
    episode,
    seasonNumber: 1,
    positionSeconds,
    durationSeconds: 1000,
    completed,
    updatedAt: new Date(2026, 0, episode).toISOString(),
  });

  it("hides a title once 90 percent of its episodes have been watched", () => {
    const entries = Array.from({ length: 9 }, (_, index) => progress(index + 1, true));
    expect(hasWatchedNinetyPercentOfTitle(anime, entries)).toBe(true);
  });

  it("does not hide a title below 90 percent and counts partial episode progress", () => {
    const entries = [
      ...Array.from({ length: 8 }, (_, index) => progress(index + 1, true)),
      progress(9, false, 999),
    ];
    expect(hasWatchedNinetyPercentOfTitle(anime, entries)).toBe(false);
    expect(hasWatchedNinetyPercentOfTitle(anime, [...entries, progress(10, true)])).toBe(true);
  });

  it("does not invent completion when the episode total is unknown", () => {
    expect(hasWatchedNinetyPercentOfTitle({ ...anime, episodes: 0 }, [progress(1, true)])).toBe(false);
  });
});

describe("YUBERA home recommendations", () => {
  it("keeps collection counts and deterministic top posters without sorting every match", () => {
    const anime = Array.from({ length: 120 }, (_, index) => ({
      ...makeAnime(String(index + 1), "Anime " + (index + 1)),
      genres: ["Фэнтези", index % 2 === 0 ? "Экшен" : "Драма"],
    }));
    const forward = buildHomeCollectionCards(anime);
    const reversed = buildHomeCollectionCards([...anime].reverse());

    expect(forward.map(card => ({ id: card.collection.id, count: card.count, posters: card.posters.map(item => item.id) })))
      .toEqual(reversed.map(card => ({ id: card.collection.id, count: card.count, posters: card.posters.map(item => item.id) })));
    expect(forward.every(card => card.posters.length <= 3 && card.count >= card.posters.length)).toBe(true);
    expect(forward.some(card => card.count > 3)).toBe(true);
  });

  it("renders recommendation badges without a section heading and adds the random anime banner", () => {
    renderHome([makeAnime("1", "Первое аниме"), makeAnime("2", "Второе аниме")]);
    expect(screen.queryByRole("heading", { name: "Рекомендуем" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Рекомендуем")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Случайное аниме — подобрать тайтл" })).toBeInTheDocument();

  });

  it("places the support and YUBERA Plus banner after the random anime block", () => {
    renderHome([makeAnime("1", "Первое аниме")], vi.fn(), vi.fn(), true);
    const random = document.querySelector(".yubera-home-random-banner");
    const support = screen.getByRole("button", { name: /Поддержка и YUBERA Plus/ });
    expect(random).toBeTruthy();
    expect(random!.compareDocumentPosition(support) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens a recommendation card through the existing anime navigation callback", () => {
    const first = makeAnime("1", "Первое аниме");
    const second = makeAnime("2", "Второе аниме");
    const onSelect = vi.fn();
    renderHome([first, second], onSelect);
    const recommendationCard = screen.getAllByRole("button", { name: /^Рекомендуем:/ })[0];
    const recommendedTitle = recommendationCard?.getAttribute("aria-label") ?? "";
    fireEvent.click(recommendationCard!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(recommendedTitle.includes("Первое аниме") ? first : second);
  });

  it("does not render a carousel for an empty catalogue", () => {
    renderHome([]);
    expect(screen.queryByRole("heading", { name: "Рекомендуем" })).not.toBeInTheDocument();
  });

  it("closes the Continue Watching menu on outside click, keeps the dots toggle, and hides only after the action", async () => {
    const anime = makeAnime("1", "Первое аниме");
    const remoteItem = {
      animeId: "1", title: anime.title, updatedAt: new Date().toISOString(),
      seasonNumber: 1, episode: 2, positionSeconds: 120, durationSeconds: 1200,
      completed: false,
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ authenticated: true, items: [remoteItem] }) })
      .mockResolvedValue({ ok: true, json: async () => ({ authenticated: true, items: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    renderHome([anime]);

    const actions = await screen.findByRole("button", { name: "Действия" });
    fireEvent.click(actions);
    expect(screen.getByRole("button", { name: "Убрать из продолжения просмотра" })).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Убрать из продолжения просмотра" })).not.toBeInTheDocument());
    expect(document.querySelector(".yubera-home-continue-card")).toBeInTheDocument();

    fireEvent.click(actions);
    expect(screen.getByRole("button", { name: "Убрать из продолжения просмотра" })).toBeInTheDocument();
    fireEvent.click(actions);
    expect(screen.queryByRole("button", { name: "Убрать из продолжения просмотра" })).not.toBeInTheDocument();
    expect(document.querySelector(".yubera-home-continue-card")).toBeInTheDocument();

    fireEvent.click(actions);
    fireEvent.click(screen.getByRole("button", { name: "Убрать из продолжения просмотра" }));
    await waitFor(() => expect(document.querySelector(".yubera-home-continue-card")).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith("/api/continue-watching", expect.objectContaining({ method: "POST" }));
  });

  it("does not offer a phantom next episode after the last available episode", async () => {
    const anime = makeAnime("10", "Ten episode anime");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        authenticated: true,
        items: [{
          animeId: "10",
          title: anime.title,
          updatedAt: new Date().toISOString(),
          seasonNumber: 1,
          episode: 10,
          positionSeconds: 1400,
          durationSeconds: 1400,
          completed: true,
          translationId: "voice-1",
          translationTitle: "Озвучка 1",
          nextSeason: null,
          nextEpisode: null,
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    renderHome([anime]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector(".yubera-home-continue-card")).not.toBeInTheDocument());
  });

  it("continues with the next episode in the same voice-over when it exists", async () => {
    const anime = makeAnime("11", "Anime with next episode");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        authenticated: true,
        items: [{
          animeId: "11",
          title: anime.title,
          updatedAt: new Date().toISOString(),
          seasonNumber: 1,
          episode: 4,
          positionSeconds: 1400,
          durationSeconds: 1400,
          completed: true,
          translationId: "voice-2",
          translationTitle: "Озвучка 2",
          nextSeason: 1,
          nextEpisode: 5,
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    renderHome([anime]);
    const start = await screen.findByText("Начать просмотр");
    expect(start).toBeInTheDocument();
    const link = document.querySelector(".yubera-home-continue-card a");
    expect(link?.getAttribute("href")).toContain("episode=5");
    expect(link?.getAttribute("href")).toContain("translation=voice-2");
    expect(screen.getByText("Озвучка 2")).toBeInTheDocument();
  });

  it("opens the random anime screen from the home banner", () => {
    const onRandomAnime = vi.fn();
    renderHome([makeAnime("1", "Первое аниме")], vi.fn(), onRandomAnime);
    fireEvent.click(screen.getByRole("button", { name: "Случайное аниме — подобрать тайтл" }));
    expect(onRandomAnime).toHaveBeenCalledTimes(1);
  });

});
