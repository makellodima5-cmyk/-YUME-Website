import { describe, expect, it } from "vitest";
import { applyMangaCatalogMutation, emptyMangaCatalogState, normalizeMangaCoverUrl, normalizeMangaImportRecord } from "@/data/manga-catalog.shared";

const record = {
  id: "mangalib:7965", provider: "mangalib", externalId: "7965", title: "Человек-бензопила",
  alternativeTitles: ["Chainsaw Man"], description: "Описание", coverUrl: "https://img.example.org/cover.jpg",
  year: 2018, kind: "manga", status: "ongoing", genres: ["Экшен"], authors: ["Тацуки Фудзимото"],
  ageRating: "16+", language: "ru", chapterCount: 150, latestChapter: "150",
  sourceUrl: "https://mangalib.me/7965--chainsaw-man", importedAt: "2026-12-04T00:00:00.000Z",
  sourceUpdatedAt: null,
};

describe("manga cover URL normalization", () => {
  it("normalizes protocol-relative and provider-relative cover paths to HTTPS", () => {
    expect(normalizeMangaCoverUrl("//cdn.mangalib.me/covers/cover.jpg", "mangalib")).toBe("https://cdn.mangalib.me/covers/cover.jpg");
    expect(normalizeMangaCoverUrl("/media/cover.jpg", "remanga")).toBe("https://remanga.org/media/cover.jpg");
    expect(normalizeMangaCoverUrl("http://insecure.example/cover.jpg", "mangalib")).toBeNull();
  });
});

describe("manga import record validation", () => {
  it("accepts a normalized Russian-language source record", () => {
    expect(normalizeMangaImportRecord(record)).toMatchObject({
      id: "mangalib:7965", provider: "mangalib", language: "ru", chapterCount: 150,
      sourceUrl: "https://mangalib.me/7965--chainsaw-man",
    });
  });

  it("rejects unsupported providers, empty Russian chapter lists, and untrusted source URLs", () => {
    expect(normalizeMangaImportRecord({ ...record, provider: "unknown", id: "unknown:7965" })).toBeNull();
    expect(normalizeMangaImportRecord({ ...record, chapterCount: 0 })).toBeNull();
    expect(normalizeMangaImportRecord({ ...record, sourceUrl: "https://evil.example/7965" })).toBeNull();
    expect(normalizeMangaImportRecord({ ...record, coverUrl: "javascript:alert(1)" })).toBeNull();
  });
});

describe("separate manga catalogue mutations", () => {
  it("stores imports independently and updates an existing provider record idempotently", () => {
    const initial = emptyMangaCatalogState();
    const imported = normalizeMangaImportRecord(record)!;
    const first = applyMangaCatalogMutation(initial, { type: "upsert", item: imported });
    const updated = applyMangaCatalogMutation(first, { type: "upsert", item: { ...imported, chapterCount: 151 } });
    expect(first.items).toHaveLength(1);
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0]?.chapterCount).toBe(151);
    expect(updated.revision).toBe(2);
  });

  it("removes only the selected source record", () => {
    const first = applyMangaCatalogMutation(emptyMangaCatalogState(), { type: "upsert", item: normalizeMangaImportRecord(record)! });
    const other = normalizeMangaImportRecord({ ...record, provider: "mangadex", externalId: "uuid-123", id: "mangadex:uuid-123", sourceUrl: "https://mangadex.org/title/uuid-123" })!;
    const both = applyMangaCatalogMutation(first, { type: "upsert", item: other });
    const removed = applyMangaCatalogMutation(both, { type: "delete", id: "mangalib:7965" });
    expect(removed.items.map(item => item.id)).toEqual(["mangadex:uuid-123"]);
  });
});
