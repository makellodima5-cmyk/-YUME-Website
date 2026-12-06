export type MangaReaderDirection = "next" | "previous";

export type MangaReaderNavigation = { type: "page"; pageIndex: number } | { type: "chapter"; chapterIndex: number };

export function getMangaReaderNavigation(input: {
  direction: MangaReaderDirection;
  pageIndex: number;
  pageCount: number;
  chapterIndex: number;
  chapterCount: number;
  ready: boolean;
}): MangaReaderNavigation | null {
  const { direction, pageIndex, pageCount, chapterIndex, chapterCount, ready } = input;
  if (!ready || pageCount <= 0 || pageIndex < 0 || pageIndex >= pageCount || chapterIndex < 0 || chapterIndex >= chapterCount) return null;

  if (direction === "next") {
    if (pageIndex < pageCount - 1) return { type: "page", pageIndex: pageIndex + 1 };
    if (chapterIndex < chapterCount - 1) return { type: "chapter", chapterIndex: chapterIndex + 1 };
    return null;
  }

  if (pageIndex > 0) return { type: "page", pageIndex: pageIndex - 1 };
  if (chapterIndex > 0) return { type: "chapter", chapterIndex: chapterIndex - 1 };
  return null;
}
