import { describe, expect, it } from "vitest";
import { findRelatedManga, normalizeMangaRelatedTitle, type MangaRelatedRecord } from "@/data/manga-catalog.shared";

function manga(overrides: Partial<MangaRelatedRecord> & Pick<MangaRelatedRecord, "id" | "title">): MangaRelatedRecord {
  return {
    id: overrides.id,
    title: overrides.title,
    alternativeTitles: overrides.alternativeTitles ?? [],
    kind: overrides.kind ?? "manga",
    genres: overrides.genres ?? [],
    sourceRating: overrides.sourceRating ?? null,
    coverUrl: overrides.coverUrl ?? null,
    status: overrides.status ?? null,
  };
}

describe("manga related-title matching", () => {
  it("normalizes sequel and volume markers without losing the base title", () => {
    expect(normalizeMangaRelatedTitle("Человек-бензопила")).toBe("человек бензопила");
    expect(normalizeMangaRelatedTitle("Человек-бензопила 2")).toBe("человек бензопила");
    expect(normalizeMangaRelatedTitle("Chainsaw Man: Part 2")).toBe("chainsaw man");
    expect(normalizeMangaRelatedTitle("Chainsaw Man, том 2")).toBe("chainsaw man");
  });

  it("puts same-title continuations before genre matches and excludes other media kinds", () => {
    const current = manga({ id: "mangalib:1", title: "Человек-бензопила", alternativeTitles: ["Chainsaw Man"], genres: ["Экшен", "Драма"] });
    const candidates = [
      manga({ id: "mangalib:2", title: "Человек-бензопила 2", genres: ["Экшен"], coverUrl: "https://img.example/cover.jpg", status: "ongoing" }),
      manga({ id: "remanga:3", title: "Другая история", genres: ["Экшен", "Драма"], sourceRating: 9 }),
      manga({ id: "comick:4", title: "Chainsaw Man: Part 2", kind: "manhwa", genres: ["Экшен"], sourceRating: 10 }),
      manga({ id: "mangadex:5", title: "Chainsaw Man Side Story", genres: ["Драма"] }),
      manga({ id: "mangalib:6", title: "Другая манга", genres: ["Романтика"] }),
    ];
    const related = findRelatedManga(current, candidates);
    expect(related.map(item => item.id)).toEqual(["mangalib:2", "remanga:3", "mangadex:5"]);
    expect(related[0]).toMatchObject({ coverUrl: "https://img.example/cover.jpg", status: "ongoing" });
  });

  it("matches alternate titles, deduplicates genres, and respects a result limit", () => {
    const current = manga({ id: "mangalib:1", title: "Поднять уровень в одиночку", genres: ["Фэнтези"] });
    const candidates = [
      manga({ id: "remanga:2", title: "Solo Leveling", alternativeTitles: ["Поднять уровень в одиночку"], genres: ["Фэнтези"] }),
      manga({ id: "mangalib:3", title: "Ещё одна история", genres: ["Фэнтези", "Фэнтези"] }),
      manga({ id: "mangalib:4", title: "Третья история", genres: ["Фэнтези"] }),
    ];
    expect(findRelatedManga(current, candidates, 2).map(item => item.id)).toEqual(["remanga:2", "mangalib:3"]);
  });

  it("returns no related titles when the current title has no matching genres or same-title entries", () => {
    const current = manga({ id: "mangalib:1", title: "Без совпадений", genres: ["Драма"] });
    expect(findRelatedManga(current, [manga({ id: "mangalib:2", title: "Другой тайтл", genres: ["Экшен"] })])).toEqual([]);
  });
});
