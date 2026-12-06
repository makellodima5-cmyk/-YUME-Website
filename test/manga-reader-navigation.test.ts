import { describe, expect, it } from "vitest";
import { getMangaReaderNavigation } from "@/data/manga-reader-navigation";

const base = { pageIndex: 0, pageCount: 5, chapterIndex: 1, chapterCount: 3, ready: true };

describe("manga reader navigation", () => {
  it("does not advance while the next chapter is still loading", () => {
    expect(getMangaReaderNavigation({ ...base, pageIndex: 4, ready: false, direction: "next" })).toBeNull();
  });

  it("advances within a chapter before changing chapters", () => {
    expect(getMangaReaderNavigation({ ...base, pageIndex: 3, direction: "next" })).toEqual({ type: "page", pageIndex: 4 });
  });

  it("moves to the next chapter only after the final page", () => {
    expect(getMangaReaderNavigation({ ...base, pageIndex: 4, direction: "next" })).toEqual({ type: "chapter", chapterIndex: 2 });
  });

  it("moves back to the previous chapter from its first page", () => {
    expect(getMangaReaderNavigation({ ...base, direction: "previous" })).toEqual({ type: "chapter", chapterIndex: 0 });
  });

  it("does not move beyond the first or last chapter", () => {
    expect(getMangaReaderNavigation({ ...base, chapterIndex: 0, direction: "previous" })).toBeNull();
    expect(getMangaReaderNavigation({ ...base, chapterIndex: 2, pageIndex: 4, direction: "next" })).toBeNull();
  });
});
