import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHomeCollectionCards, HomeExperience } from "@/components/yume/HomeExperience";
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
  it("opens the random anime screen from the home banner", () => {
    const onRandomAnime = vi.fn();
    renderHome([makeAnime("1", "Первое аниме")], vi.fn(), onRandomAnime);
    fireEvent.click(screen.getByRole("button", { name: "Случайное аниме — подобрать тайтл" }));
    expect(onRandomAnime).toHaveBeenCalledTimes(1);
  });

});
