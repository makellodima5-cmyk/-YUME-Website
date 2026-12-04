export const MANGA_CATALOG_KEY = "manga/v1/current.json";

export type MangaProvider = "mangalib" | "remanga" | "comick" | "mangadex";
export type MangaKind = "manga" | "manhwa" | "manhua" | "comic" | "unknown";

export type MangaImportRecord = {
  id: string;
  provider: MangaProvider;
  externalId: string;
  title: string;
  alternativeTitles: string[];
  description: string;
  coverUrl: string | null;
  year: number | null;
  kind: MangaKind;
  status: string | null;
  genres: string[];
  authors: string[];
  ageRating: string | null;
  language: "ru";
  chapterCount: number;
  latestChapter: string | null;
  sourceUrl: string;
  importedAt: string;
  sourceUpdatedAt: string | null;
};

export type MangaCatalogState = {
  schemaVersion: 1;
  revision: number;
  updatedAt: string;
  items: MangaImportRecord[];
};

export type MangaSearchItem = Omit<MangaImportRecord, "importedAt"> & {
  imported: boolean;
};

export function emptyMangaCatalogState(): MangaCatalogState {
  return { schemaVersion: 1, revision: 0, updatedAt: new Date(0).toISOString(), items: [] };
}

export function isMangaProvider(value: unknown): value is MangaProvider {
  return value === "mangalib" || value === "remanga" || value === "comick" || value === "mangadex";
}

export function normalizeMangaCoverUrl(value: unknown, provider: MangaProvider): string | null {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 2048) return null;
  const baseByProvider: Record<MangaProvider, string> = {
    mangalib: "https://mangalib.me/",
    remanga: "https://remanga.org/",
    comick: "https://meo.comick.pictures/",
    mangadex: "https://uploads.mangadex.org/",
  };
  try {
    const url = new URL(value.trim(), baseByProvider[provider]);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function isMangaKind(value: unknown): value is MangaKind {
  return value === "manga" || value === "manhwa" || value === "manhua" || value === "comic" || value === "unknown";
}

export function normalizeMangaImportRecord(value: unknown): MangaImportRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Partial<MangaImportRecord>;
  if (!isMangaProvider(item.provider) || typeof item.externalId !== "string" ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(item.externalId) || item.id !== item.provider + ":" + item.externalId ||
      typeof item.title !== "string" || item.title.trim().length < 2 || item.title.length > 300 ||
      typeof item.description !== "string" || item.description.length > 12000 ||
      !isMangaKind(item.kind) || item.language !== "ru" ||
      !Number.isSafeInteger(item.chapterCount) || (item.chapterCount ?? 0) < 1 ||
      !Array.isArray(item.alternativeTitles) || item.alternativeTitles.length > 30 ||
      !Array.isArray(item.genres) || item.genres.length > 40 ||
      !Array.isArray(item.authors) || item.authors.length > 30 ||
      typeof item.sourceUrl !== "string" || item.sourceUrl.length > 2048 ||
      typeof item.importedAt !== "string") return null;
  const sourceHosts: Record<MangaProvider, string[]> = {
    mangalib: ["mangalib.me", "mangalib.org"],
    remanga: ["remanga.org"],
    comick: ["comick.dev", "comick.io"],
    mangadex: ["mangadex.org"],
  };
  let source: URL;
  try {
    source = new URL(item.sourceUrl);
    if (source.protocol !== "https:" || !sourceHosts[item.provider].includes(source.hostname.toLowerCase())) return null;
  } catch { return null; }
  const coverUrl = typeof item.coverUrl === "string" ? item.coverUrl : null;
  if (coverUrl) {
    try { const cover = new URL(coverUrl); if (cover.protocol !== "https:") return null; } catch { return null; }
  }
  return {
    id: item.id, provider: item.provider, externalId: item.externalId, title: item.title.trim(),
    alternativeTitles: item.alternativeTitles.filter((v): v is string => typeof v === "string").map(v => v.slice(0, 300)).slice(0, 30),
    description: item.description, coverUrl, year: Number.isSafeInteger(item.year) ? item.year! : null,
    kind: item.kind, status: typeof item.status === "string" ? item.status.slice(0, 100) : null,
    genres: item.genres.filter((v): v is string => typeof v === "string").map(v => v.slice(0, 100)).slice(0, 40),
    authors: item.authors.filter((v): v is string => typeof v === "string").map(v => v.slice(0, 200)).slice(0, 30),
    ageRating: typeof item.ageRating === "string" ? item.ageRating.slice(0, 50) : null,
    language: "ru", chapterCount: item.chapterCount, latestChapter: typeof item.latestChapter === "string" ? item.latestChapter.slice(0, 100) : null,
    sourceUrl: source.toString(), importedAt: item.importedAt,
    sourceUpdatedAt: typeof item.sourceUpdatedAt === "string" ? item.sourceUpdatedAt.slice(0, 80) : null,
  };
}

export function applyMangaCatalogMutation(
  state: MangaCatalogState,
  mutation: { type: "upsert"; item: MangaImportRecord } | { type: "delete"; id: string },
  now = new Date().toISOString(),
): MangaCatalogState {
  const items = state.items.slice();
  if (mutation.type === "upsert") {
    const index = items.findIndex(item => item.id === mutation.item.id);
    if (index >= 0) items[index] = mutation.item;
    else items.unshift(mutation.item);
  } else {
    return { ...state, revision: state.revision + 1, updatedAt: now, items: items.filter(item => item.id !== mutation.id) };
  }
  return { ...state, revision: state.revision + 1, updatedAt: now, items };
}
