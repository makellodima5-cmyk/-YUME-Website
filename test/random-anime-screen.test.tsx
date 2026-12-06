import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RandomAnimeScreen } from "@/components/yume/RandomAnimeScreen";
import type { Anime } from "@/data/anime";

vi.mock("@/data/preferences", () => ({
  displayAnimeTitle: (anime: { title?: string }) => anime.title ?? "",
  useYumePreferences: () => ({ language: "ru" }),
}));
vi.mock("@/components/yume/Poster", () => ({
  PosterArt: ({ anime }: { anime: Anime }) => <div data-testid="poster">{anime.title}</div>,
}));

const anime: Anime = {
  id: "1", title: "Тестовое аниме", original: "Test Anime", year: 2025, episodes: 12,
  rating: 8.5, genres: ["Фэнтези"], status: "Вышел", description: "Описание",
  hue: 0, glyph: "A", posterUrl: "", kodikAvailable: true,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RandomAnimeScreen", () => {
  it("shows the selected title and opens its anime page", () => {
    const onOpen = vi.fn();
    render(<RandomAnimeScreen anime={anime} onBack={vi.fn()} onOpen={onOpen} onRandom={() => anime} />);
    expect(screen.getByRole("heading", { name: "Случайное аниме" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Тестовое аниме" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Открыть аниме" }));
    expect(onOpen).toHaveBeenCalledWith(anime);
  });

  it("hides the page back button inside Telegram Mini App", () => {
    render(<RandomAnimeScreen anime={anime} telegramMiniApp onBack={vi.fn()} onOpen={vi.fn()} onRandom={() => anime} />);
    expect(screen.queryByRole("button", { name: "Назад" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Случайное аниме" })).toBeInTheDocument();
  });

  it("locks repeat selection while the dice animation is running", () => {
    vi.useFakeTimers();
    const onRandom = vi.fn(() => anime);
    render(<RandomAnimeScreen anime={anime} onBack={vi.fn()} onOpen={vi.fn()} onRandom={onRandom} />);
    const repeat = screen.getByRole("button", { name: "Ещё раз" });
    fireEvent.click(repeat);
    expect(repeat).toBeDisabled();
    fireEvent.click(repeat);
    expect(onRandom).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(160); });
    expect(onRandom).toHaveBeenCalledTimes(1);
    expect(repeat).toBeDisabled();
    act(() => { vi.advanceTimersByTime(490); });
    expect(onRandom).toHaveBeenCalledTimes(1);
    expect(repeat).not.toBeDisabled();
  });
});
