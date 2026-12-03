/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Anime } from "@/data/anime";
import { YumePreferencesProvider } from "@/data/preferences";
import { FavoritesCarousel3D } from "@/components/yume/FavoritesCarousel3D";

vi.mock("@/components/yume/Poster", () => ({
  PosterArt: ({ anime }: { anime: Anime }) => <div data-testid="poster-art" data-anime-id={anime.id} />,
}));

function anime(id: string): Anime {
  return {
    id,
    title: `Anime ${id}`,
    original: `Anime ${id}`,
    year: 2025,
    episodes: 12,
    rating: 8.4,
    genres: [],
    status: "Вышел",
    description: "",
    hue: 180,
    glyph: "ア",
    posterUrl: `https://example.com/${id}.jpg`,
    ageRating: "16+",
  };
}

function withPreferences(children: ReactNode) {
  return <YumePreferencesProvider>{children}</YumePreferencesProvider>;
}

describe("FavoritesCarousel3D", () => {
  it("renders a curved 3D ring with a front-facing center and depth on side posters", () => {
    const items = [anime("1"), anime("2"), anime("3"), anime("4"), anime("5"), anime("6"), anime("7")];
    const { getByTestId, container } = render(withPreferences(
      <FavoritesCarousel3D items={items} onSelect={vi.fn()} onRemove={vi.fn()} />,
    ));

    const ring = getByTestId("favorites-3d-ring");
    expect((ring as HTMLElement).style.perspective).toBe("900px");
    expect(ring.querySelectorAll(".yubera-favorites-card")).toHaveLength(5);
    const center = ring.querySelector('[aria-current="true"]')?.parentElement as HTMLElement;
    const side = ring.querySelector('[data-carousel-slot="1"]')?.parentElement as HTMLElement;
    const far = ring.querySelector('[data-carousel-slot="2"]')?.parentElement as HTMLElement;
    expect(center.style.transform).toContain("rotateY(0.0deg)");
    expect(side.style.transform).toContain("translate3d");
    expect(side.style.transform).toContain("rotateY(37.8deg)");
    expect(far.style.filter).toContain("blur(");
    expect(ring.querySelectorAll("[data-favorite-remove]")).toHaveLength(5);
    expect(ring.querySelector("[data-favorite-remove]")).toHaveClass("h-7", "w-7", "bottom-[48px]");
    expect(container.querySelectorAll('[data-testid="poster-art"]')).toHaveLength(5);
    expect(screen.getAllByText("16+")).toHaveLength(5);
    const firstCard = ring.querySelector('.yubera-favorites-card[data-anime-id="1"]');
    expect(firstCard).toBeInTheDocument();
  });

  it("wraps around when the user swipes quickly and moves the whole ring", () => {
    const items = [anime("1"), anime("2"), anime("3"), anime("4"), anime("5")];
    const { getByTestId } = render(withPreferences(
      <FavoritesCarousel3D items={items} onSelect={vi.fn()} onRemove={vi.fn()} />,
    ));
    const ring = getByTestId("favorites-3d-ring");
    const firstCard = ring.querySelector('.yubera-favorites-card[data-anime-id="1"]');

    Object.defineProperty(ring, "clientWidth", { configurable: true, value: 360 });
    const dispatchPointer = (type: string, clientX: number, clientY: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        pointerType: { value: "touch" },
        button: { value: 0 },
        clientX: { value: clientX },
        clientY: { value: clientY },
      });
      ring.dispatchEvent(event);
    };
    act(() => {
      dispatchPointer("pointerdown", 300, 100);
      dispatchPointer("pointermove", 130, 102);
      dispatchPointer("pointerup", 130, 102);
    });

    expect(ring.querySelector('[aria-current="true"]')).toHaveAttribute("aria-label", "Anime 2");
    expect(ring.querySelector('.yubera-favorites-card[data-anime-id="1"]')).toBe(firstCard);
  });

  it("opens a side poster only after it becomes the center and removes favorites independently", () => {
    vi.useFakeTimers();
    const items = [anime("1"), anime("2"), anime("3")];
    const onSelect = vi.fn();
    const onRemove = vi.fn();
    const { getByTestId } = render(withPreferences(
      <FavoritesCarousel3D items={items} onSelect={onSelect} onRemove={onRemove} />,
    ));
    const ring = getByTestId("favorites-3d-ring");

    fireEvent.click(ring.querySelector('[data-carousel-slot="1"]') as HTMLElement);
    expect(onSelect).not.toHaveBeenCalled();
    expect(ring.querySelector('[aria-current="true"]')).toHaveAttribute("aria-label", "Anime 2");
    act(() => { vi.advanceTimersByTime(540); });
    expect(onSelect).toHaveBeenCalledWith(items[1]);

    fireEvent.click(screen.getByRole("button", { name: "Убрать Anime 2 из избранного" }));
    expect(onRemove).toHaveBeenCalledWith(items[1]);
    vi.useRealTimers();
  });

  it("shows a compact empty state without placeholder posters", () => {
    const { queryByTestId } = render(withPreferences(
      <FavoritesCarousel3D items={[]} onSelect={vi.fn()} onRemove={vi.fn()} />,
    ));
    expect(screen.getByText("Пока ничего не добавлено")).toBeInTheDocument();
    expect(queryByTestId("favorites-3d-ring")).not.toBeInTheDocument();
    expect(screen.queryByTestId("poster-art")).not.toBeInTheDocument();
  });

  it("renders a single centered poster without side duplicates for one favorite", () => {
    const { getByTestId } = render(withPreferences(
      <FavoritesCarousel3D items={[anime("1")]} onSelect={vi.fn()} onRemove={vi.fn()} />,
    ));
    const ring = getByTestId("favorites-3d-ring");
    expect(ring.querySelectorAll(".yubera-favorites-card")).toHaveLength(1);
    expect(ring.querySelector('[aria-current="true"]')).toHaveAttribute("aria-label", "Anime 1");
  });
});
