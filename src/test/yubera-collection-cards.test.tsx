/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Anime } from "@/data/anime";
import { YumePreferencesProvider } from "@/data/preferences";
import { getStableCollectionPoster, YuberaProfileHub } from "@/components/yume/YuberaProfileHub";

vi.mock("@/components/yume/Poster", () => ({
  PosterArt: ({ anime }: { anime: { id: string } }) => <span data-testid="poster-art" data-anime-id={anime.id} />,
}));

function withPreferences(children: ReactNode) {
  return <YumePreferencesProvider>{children}</YumePreferencesProvider>;
}

function anime(id: string): Anime {
  return {
    id,
    title: id,
    original: id,
    year: 2025,
    episodes: 12,
    rating: 8,
    genres: [],
    status: "Вышел",
    description: "",
    hue: 180,
    glyph: "ア",
    posterUrl: "https://images.example.test/" + id + ".jpg",
  } as Anime;
}

function jsonResponse(payload: unknown): Response {
  return { ok: true, status: 200, json: async () => payload } as Response;
}

const profile = {
  id: "user-1",
  displayName: "Dima",
  username: "dima",
  photoUrl: null,
  bio: "",
  avatarFrame: null,
  availableSupportFrames: [],
  visibility: "public" as const,
  isPlus: false,
  followers: 0,
  following: 0,
  publicCollections: 1,
  publicTitles: 2,
  collectionLikes: 3,
  xp: { total: 10, level: 1, title: "Начинающий зритель" },
  support: { level: 0, title: "Без статуса", asset: null },
  stats: { favorites: 0, watchlist: 0, history: 0 },
};

const collection = {
  id: "collection-1",
  title: "Моя подборка",
  description: "",
  cover_key: null,
  is_public: 1,
  is_pinned: 0,
  title_count: 2,
  like_count: 3,
  liked: 0,
  animeIds: ["anime-a", "anime-b"],
};

beforeEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "scrollTo", { value: vi.fn(), configurable: true });
});

describe("YUBERA collection cards", () => {
  it("chooses a stable poster regardless of the catalogue map insertion order", () => {
    const first = anime("anime-a");
    const second = anime("anime-b");
    const firstMap = new Map([[first.id, first], [second.id, second]]);
    const reversedMap = new Map([[second.id, second], [first.id, first]]);

    expect(getStableCollectionPoster("collection-1", [first.id, second.id], firstMap)?.id)
      .toBe(getStableCollectionPoster("collection-1", [second.id, first.id], reversedMap)?.id);
    expect(getStableCollectionPoster("collection-1", ["missing"], firstMap)).toBeUndefined();
  });

  it("shows created collections before the create action and uses a two-column grid in All collections", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      profile,
      collections: [collection],
    })));

    render(withPreferences(
      <YuberaProfileHub animeList={[anime("anime-a"), anime("anime-b")]} onSelect={vi.fn()} onBack={vi.fn()} />,
    ));

    const homeCollection = await screen.findByRole("button", { name: "Моя подборка" });
    const createOnHome = screen.getByRole("button", { name: "Создать подборку" });
    expect(homeCollection.compareDocumentPosition(createOnHome) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Все подборки/ }));
    const allCollection = await screen.findByRole("button", { name: "Моя подборка" });
    expect(allCollection.parentElement).toHaveClass("grid", "grid-cols-2");
    const createOnAll = screen.getByRole("button", { name: "Создать подборку" });
    expect(allCollection.compareDocumentPosition(createOnAll) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
