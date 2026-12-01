import { describe, expect, it } from "vitest";
import {
  parseCatalogReturnState,
  serializeCatalogReturnState,
  validateCatalogSearch,
} from "@/data/catalog-search";
import { getCatalogPageCount, paginateCatalog } from "@/data/catalog-utils";

describe("catalog URL search validation", () => {
  it("accepts supported state and normalizes bounded numeric values", () => {
    expect(validateCatalogSearch({
      section: "catalog",
      q: "  Naruto  ",
      page: "12",
      sort: "newest",
      genres: "Экшен,Фэнтези",
      status: "Онгоинг",
      from: "1800",
      to: "2200",
      rating: "10",
      kind: "TV",
      age: "12+",
      lang: "en",
      collection: "c3",
    })).toEqual({
      section: "catalog",
      collection: "c3",
      q: "  Naruto  ",
      page: 12,
      sort: "newest",
      genres: "Экшен,Фэнтези",
      status: "Онгоинг",
      from: 1900,
      to: 2100,
      rating: 10,
      kind: "TV",
      age: "12+",
      lang: "en",
    });
  });

  it("accepts the support screen as a directly addressable app section", () => {
    expect(validateCatalogSearch({ section: "support" }).section).toBe("support");
  });

  it("accepts all public legal document destinations from footer and registration links", () => {
    for (const section of ["privacy-policy", "rules", "rights"] as const) {
      expect(validateCatalogSearch({ section }).section).toBe(section);
    }
  });

  it("rejects unsupported values and malformed numbers", () => {
    expect(validateCatalogSearch({
      section: "not-a-section",
      page: "1.5",
      sort: "random",
      status: "unknown",
      from: "2020.5",
      rating: "NaN",
    })).toEqual({
      section: undefined,
      q: undefined,
      page: undefined,
      sort: undefined,
      genres: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
      rating: undefined,
      kind: undefined,
      age: undefined,
      lang: undefined,
      collection: undefined,
    });
  });

  it("caps page numbers and string lengths", () => {
    const result = validateCatalogSearch({
      page: 20000,
      q: "q".repeat(200),
      genres: "g".repeat(700),
      kind: "k".repeat(100),
      age: "a".repeat(40),
      lang: "fr",
    });
    expect(result.page).toBe(10000);
    expect(result.q).toHaveLength(120);
    expect(result.genres).toHaveLength(500);
    expect(result.kind).toHaveLength(80);
    expect(result.age).toHaveLength(30);
  });
});


describe("server catalog pagination contract", () => {
  it("returns only the requested 20-item slice and preserves stable page boundaries", () => {
    const all = Array.from({ length: 63 }, (_, index) => ({ id: index + 1 }));
    expect(paginateCatalog(all, 2, 20).map((item) => item.id)).toEqual(Array.from({ length: 20 }, (_, index) => index + 21));
    expect(getCatalogPageCount(all.length, 20)).toBe(4);
    expect(paginateCatalog(all, 4, 20).map((item) => item.id)).toEqual([61, 62, 63]);
  });
});


describe("catalog return position", () => {
  it("preserves the catalog page, filters, sorting, and scroll position when opening a title", () => {
    const raw = serializeCatalogReturnState({
      section: "catalog",
      page: 50,
      q: "naruto",
      sort: "newest",
      genres: "Экшен,Фэнтези",
      status: "Онгоинг",
      from: 2020,
      to: 2026,
      rating: 7,
      kind: "TV",
      age: "16+",
      lang: "ru",
    }, 1842.8);

    expect(parseCatalogReturnState(raw)).toEqual({
      search: {
        section: "catalog",
        page: 50,
        q: "naruto",
        sort: "newest",
        genres: "Экшен,Фэнтези",
        status: "Онгоинг",
        from: 2020,
        to: 2026,
        rating: 7,
        kind: "TV",
        age: "16+",
        lang: "ru",
      },
      scrollY: 1842,
    });
  });

  it("rejects malformed or non-catalog return state", () => {
    expect(parseCatalogReturnState(null)).toBeNull();
    expect(parseCatalogReturnState("{broken")).toBeNull();
    expect(parseCatalogReturnState(JSON.stringify({ search: { section: "home" }, scrollY: 300 }))).toBeNull();
  });
});
  it("accepts random anime as a directly addressable section", () => {
    expect(validateCatalogSearch({ section: "random-anime" }).section).toBe("random-anime");
  });

