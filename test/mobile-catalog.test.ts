import { describe, expect, it } from "vitest";
import { ANIME } from "@/data/anime";
import {
  filterMobileCatalog,
  getMobileCatalogPageCount,
  paginateMobileCatalog,
  parseMobileCatalogQuery,
  attachMobileCatalogScreenshots,
} from "@/data/mobile-catalog.shared";

describe("mobile catalog query contract", () => {
  it("uses bounded defaults", () => {
    expect(parseMobileCatalogQuery(new URLSearchParams())).toEqual({
      page: 1,
      pageSize: 24,
      query: "",
      genre: "",
      ids: [],
    });
  });

  it("clamps page and page size and bounds user text", () => {
    const query = parseMobileCatalogQuery(new URLSearchParams({
      page: "999999",
      pageSize: "500",
      q: "  Naruto  ",
      genre: "  Экшен  ",
    }));
    expect(query).toEqual({ page: 10_000, pageSize: 48, query: "Naruto", genre: "Экшен", ids: [] });
    expect(parseMobileCatalogQuery(new URLSearchParams({ q: "q".repeat(150) })).query).toHaveLength(120);
  });

  it("parses a bounded list of safe exact catalogue IDs", () => {
    expect(parseMobileCatalogQuery(new URLSearchParams({ ids: "wa-cinema-123,42,../bad" })).ids).toEqual(["wa-cinema-123", "42"]);
    expect(parseMobileCatalogQuery(new URLSearchParams({ ids: Array.from({ length: 60 }, (_, i) => String(i + 1)).join(",") })).ids).toHaveLength(48);
  });

  it("falls back safely for malformed numeric parameters", () => {
    expect(parseMobileCatalogQuery(new URLSearchParams({ page: "-2", pageSize: "1.5" }))).toMatchObject({
      page: 1,
      pageSize: 24,
    });
  });
});

describe("mobile catalog filtering and pagination", () => {
  it("filters by title, original title, and genre", () => {
    const all = filterMobileCatalog(ANIME, parseMobileCatalogQuery(new URLSearchParams({ q: "tsuki no yaiba" })));
    expect(all.map((anime) => anime.id)).toContain("a1");

    const genre = filterMobileCatalog(ANIME, parseMobileCatalogQuery(new URLSearchParams({ genre: "экшен" })));
    expect(genre.length).toBeGreaterThan(0);
    expect(genre.every((anime) => anime.genres.includes("Экшен"))).toBe(true);
  });

  it("filters by exact requested IDs without changing other catalogue records", () => {
    const first = { ...ANIME[0]!, id: "123" };
    const second = { ...ANIME[1]!, id: "456" };
    const selected = filterMobileCatalog([first, second], parseMobileCatalogQuery(new URLSearchParams({ ids: "123" })));
    expect(selected.map((anime) => anime.id)).toEqual([first.id]);
  });

  it("returns stable bounded page slices", () => {
    const items = Array.from({ length: 63 }, (_, index) => index + 1);
    expect(paginateMobileCatalog(items, 2, 24)).toEqual(Array.from({ length: 24 }, (_, index) => index + 25));
    expect(paginateMobileCatalog(items, 3, 24)).toEqual(Array.from({ length: 15 }, (_, index) => index + 49));
    expect(getMobileCatalogPageCount(63, 24)).toBe(3);
    expect(getMobileCatalogPageCount(0, 24)).toBe(1);
  });
});


describe("mobile catalog screenshot projection", () => {
  it("attaches R2 screenshot URLs without changing catalog items", () => {
    const item = { id: "a1", title: "Title" };
    const projected = attachMobileCatalogScreenshots([item], {
      a1: [{ originalUrl: "https://cdn.example/frame.webp", previewUrl: "https://cdn.example/frame-preview.webp", position: 0 }],
    });
    expect(projected[0]).toEqual({
      ...item,
      screenshots: [{ originalUrl: "https://cdn.example/frame.webp", previewUrl: "https://cdn.example/frame-preview.webp" }],
    });
  });

  it("returns an empty screenshot list for titles without frames", () => {
    expect(attachMobileCatalogScreenshots([{ id: "missing" }], {})[0]?.screenshots).toEqual([]);
  });
});
