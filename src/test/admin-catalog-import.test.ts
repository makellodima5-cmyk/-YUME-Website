import { buildKitsuMappingUrl, extractKitsuBanner, extractKitsuBannerFromAnime, extractKitsuMappingId, getKitsuBannerQuality, getKitsuShikimoriId, isSafeKitsuBannerUrl, normalizeKitsuBannerCatalogIds, normalizeKitsuMalId } from "@/data/kitsu-banners";
import { describe, expect, it } from "vitest";
import { adminCatalogImportNextResumeAt, adminCatalogImportPageOperationId, adminCatalogImportResumeCursor, adminCatalogImportShouldResumeCounters, chunkAdminCatalogIds, isCatalogMetadataIncomplete, mapAdminCatalogScreenshots, normalizeAdminCatalogIds, isValidAdminImportTarget, normalizeKodikCatalogResults, parseWorldArtAnimationId, parseWorldArtCinemaId, parseWorldArtReference, selectAdminShikimoriPosterUrl, selectAdminPosterRefreshTargets, getAdminPosterRefreshBatch, getAdminPosterRefreshPage, countAdminPosterRefreshTargets, normalizeAdminPosterRefreshIds, adminPosterRefreshCheckpointCovers, isRetryableShikimoriStatus, shouldRetryAdminCatalogImport, nextAdminCatalogImportConsecutiveErrors } from "@/data/admin-catalog-import.server";

describe("Shikimori transient failure handling", () => {
  it("retries rate limits and temporary upstream/server failures", () => {
    for (const status of [429, 500, 502, 503, 504]) {
      expect(isRetryableShikimoriStatus(status)).toBe(true);
    }
  });

  it("does not retry permanent client errors", () => {
    for (const status of [400, 401, 403, 404, 422]) {
      expect(isRetryableShikimoriStatus(status)).toBe(false);
    }
  });

  it("retries at most three consecutive transient failures", () => {
    expect(shouldRetryAdminCatalogImport(true, 1)).toBe(true);
    expect(shouldRetryAdminCatalogImport(true, 2)).toBe(true);
    expect(shouldRetryAdminCatalogImport(true, 3)).toBe(false);
    expect(shouldRetryAdminCatalogImport(false, 1)).toBe(false);
  });

  it("resets the retry streak after a successful imported page", () => {
    let failures = 0;
    failures = nextAdminCatalogImportConsecutiveErrors(failures, false);
    expect(shouldRetryAdminCatalogImport(true, failures)).toBe(true);
    failures = nextAdminCatalogImportConsecutiveErrors(failures, true);
    expect(failures).toBe(0);
    failures = nextAdminCatalogImportConsecutiveErrors(failures, false);
    failures = nextAdminCatalogImportConsecutiveErrors(failures, false);
    expect(shouldRetryAdminCatalogImport(true, failures)).toBe(true);
    failures = nextAdminCatalogImportConsecutiveErrors(failures, false);
    expect(shouldRetryAdminCatalogImport(true, failures)).toBe(false);
  });
});

describe("admin catalog import target", () => {
  it("accepts targets above the old 500-title application cap", () => {
    expect(isValidAdminImportTarget(501)).toBe(true);
    expect(isValidAdminImportTarget(100_000)).toBe(true);
    expect(isValidAdminImportTarget(1)).toBe(true);
    expect(isValidAdminImportTarget(0)).toBe(false);
    expect(isValidAdminImportTarget(-1)).toBe(false);
    expect(isValidAdminImportTarget(1.5)).toBe(false);
    expect(isValidAdminImportTarget(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
  });
});

describe("admin catalog ID normalization", () => {
  it("accepts numeric IDs, removes duplicates, and ignores malformed IDs", () => {
    expect(normalizeAdminCatalogIds(["42", "42", "123", "../other-user", "x".repeat(21), 7, null]))
      .toEqual(["42", "123"]);
  });

  it("caps a request to 100 unique numeric IDs", () => {
    const input = Array.from({ length: 110 }, (_, index) => String(index + 1));
    expect(normalizeAdminCatalogIds(input)).toHaveLength(100);
    expect(normalizeAdminCatalogIds(input)[99]).toBe("100");
  });
});

describe("bounded Shikimori metadata lookup batches", () => {
  it("splits a 100-ID refresh page into requests below the upstream result cap", () => {
    const ids = Array.from({ length: 100 }, (_, index) => String(index + 1));
    const chunks = chunkAdminCatalogIds(ids);

    expect(chunks.map(chunk => chunk.length)).toEqual([40, 40, 20]);
    expect(chunks.flat()).toEqual(ids);
    expect(chunks.every(chunk => chunk.length <= 40)).toBe(true);
  });

  it("deduplicates and validates IDs before chunking", () => {
    expect(chunkAdminCatalogIds(["1", "1", "bad", "2"], 1)).toEqual([["1"], ["2"]]);
  });
});


describe("catalog metadata enrichment policy", () => {
  const completeRecord = {
    title: "Example", english_title: "Example", original_title: "Example",
    year: 2022, episodes: 12, rating: 8.2, genres_json: '["Драма"]',
    status: "Вышел", description: "A complete description",
    poster_url: "https://example.org/poster.jpg", banner_url: "https://example.org/banner.jpg",
    kind: "TV", age_rating: "12+", aired_on: "2022-01-01",
    studios_json: '["Studio"]', youtube_trailer_id: "dQw4w9WgXcQ",
  };

  it("skips fully populated rows instead of refetching them", () => {
    expect(isCatalogMetadataIncomplete(completeRecord)).toBe(false);
  });

  it("enriches a missing trailer without treating existing metadata as replaceable", () => {
    expect(isCatalogMetadataIncomplete({ ...completeRecord, youtube_trailer_id: null })).toBe(true);
  });

  it("treats announced anime with no episode count or air date as potentially complete", () => {
    expect(isCatalogMetadataIncomplete({
      ...completeRecord, status: "Анонс", episodes: 0, aired_on: null,
    })).toBe(false);
  });

  it("detects missing poster, description, and rating", () => {
    expect(isCatalogMetadataIncomplete({ ...completeRecord, poster_url: null })).toBe(true);
    expect(isCatalogMetadataIncomplete({ ...completeRecord, description: "" })).toBe(true);
    expect(isCatalogMetadataIncomplete({ ...completeRecord, rating: null })).toBe(true);
  });
});


describe("catalog import screenshot policy", () => {
  it("keeps at most five unique screenshots and prefers medium previews", () => {
    const screenshots = Array.from({ length: 8 }, (_, index) => ({
      originalUrl: `https://cdn.example.org/frame-${index + 1}.jpg`,
      x332Url: `https://cdn.example.org/preview-${index + 1}.jpg`,
      x166Url: `https://cdn.example.org/small-${index + 1}.jpg`,
    }));
    screenshots.splice(1, 0, { ...screenshots[0]! });
    expect(mapAdminCatalogScreenshots({ screenshots })).toEqual([
      { original: "https://cdn.example.org/frame-1.jpg", preview: "https://cdn.example.org/preview-1.jpg" },
      { original: "https://cdn.example.org/frame-2.jpg", preview: "https://cdn.example.org/preview-2.jpg" },
      { original: "https://cdn.example.org/frame-3.jpg", preview: "https://cdn.example.org/preview-3.jpg" },
      { original: "https://cdn.example.org/frame-4.jpg", preview: "https://cdn.example.org/preview-4.jpg" },
      { original: "https://cdn.example.org/frame-5.jpg", preview: "https://cdn.example.org/preview-5.jpg" },
    ]);
  });

  it("falls back to the original image when no preview URL is available", () => {
    expect(mapAdminCatalogScreenshots({ screenshots: [{ originalUrl: "https://cdn.example.org/frame.jpg" }] }))
      .toEqual([{ original: "https://cdn.example.org/frame.jpg", preview: "https://cdn.example.org/frame.jpg" }]);
  });
});

describe("bulk import page checkpoint timing", () => {
  it("uses the same next-page delay for concurrent retries of the same run and cursor", () => {
    const startedAt = String(Date.UTC(2026, 10, 9, 17, 0, 0));
    expect(adminCatalogImportNextResumeAt(startedAt, 34)).toBe(Number(startedAt) + 35 * 1500);
    expect(adminCatalogImportNextResumeAt(startedAt, 34)).toBe(adminCatalogImportNextResumeAt(startedAt, 34));
    expect(adminCatalogImportNextResumeAt(startedAt, 35)).toBe(Number(startedAt) + 36 * 1500);
  });
});

describe("bulk import idempotency keys", () => {
  it("uses the same operation ID for retries of the same run and page", () => {
    const first = adminCatalogImportPageOperationId("b4a90f8e-22d7-4a3b-93a7-0d9c40b17d51", 12);
    const retry = adminCatalogImportPageOperationId("b4a90f8e-22d7-4a3b-93a7-0d9c40b17d51", 12);
    expect(retry).toBe(first);
    expect(adminCatalogImportPageOperationId("b4a90f8e-22d7-4a3b-93a7-0d9c40b17d51", 13)).not.toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9_-]{12,80}$/);
  });

  it("uses a safe fallback for legacy runs and invalid cursors", () => {
    expect(adminCatalogImportPageOperationId("", 0)).toBe("importlegacy00000001");
  });
});

describe("bulk import page checkpoint resume", () => {
  it("resumes at the next saved page when the filter is unchanged", () => {
    expect(adminCatalogImportResumeCursor({admin_import_cursor:"21",admin_import_status_filter:""}, "")).toBe(21);
    expect(adminCatalogImportResumeCursor({admin_import_cursor:"8",admin_import_status_filter:"ongoing"}, "ongoing")).toBe(8);
  });

  it("starts from page one when no checkpoint exists or the source filter changes", () => {
    expect(adminCatalogImportResumeCursor({}, "")).toBe(1);
    expect(adminCatalogImportResumeCursor({admin_import_cursor:"21",admin_import_status_filter:"ongoing"}, "released")).toBe(1);
    expect(adminCatalogImportResumeCursor({admin_import_cursor:"0",admin_import_status_filter:""}, "")).toBe(1);
  });
});

describe("bulk import resume counters", () => {
  it("preserves accumulated counts for a paused or partial run with the same filter", () => {
    expect(adminCatalogImportShouldResumeCounters({admin_import_cursor:"12",admin_import_status_filter:"",admin_import_state:"paused"}, "")).toBe(true);
    expect(adminCatalogImportShouldResumeCounters({admin_import_cursor:"8",admin_import_status_filter:"ongoing",admin_import_state:"partial"}, "ongoing")).toBe(true);
  });

  it("resets counters for completed runs, changed filters, or missing checkpoints", () => {
    expect(adminCatalogImportShouldResumeCounters({admin_import_cursor:"12",admin_import_status_filter:"",admin_import_state:"completed"}, "")).toBe(false);
    expect(adminCatalogImportShouldResumeCounters({admin_import_cursor:"12",admin_import_status_filter:"ongoing",admin_import_state:"paused"}, "released")).toBe(false);
    expect(adminCatalogImportShouldResumeCounters({admin_import_cursor:"1",admin_import_status_filter:"",admin_import_state:"paused"}, "")).toBe(false);
  });
});

describe("Kodik catalogue title search mapping", () => {
  const kodikMaterial = {
    id: 98765,
    title: "Fullmetal Alchemist: Brotherhood",
    title_orig: "Hagane no Renkinjutsushi",
    year: 2009,
    shikimori_id: 5114,
    screenshots: ["https://cdn.example.org/shot-1.jpg"],
    material_data: {
      anime_title: "Стальной алхимик: Братство",
      anime_title_en: "Fullmetal Alchemist: Brotherhood",
      anime_title_jp: "鋼の錬金術師",
      anime_description: "Two brothers search for the Philosopher's Stone.",
      anime_poster_url: "https://cdn.example.org/poster.jpg",
      anime_genres: ["Приключения", "Фэнтези"],
      anime_kind: "tv",
      anime_status: "released",
      episodes_total: 64,
      episodes_aired: 64,
      shikimori_rating: 9.1,
      anime_studios: ["Bones"],
      rating_mpaa: "PG-13",
    },
  };

  it("maps Kodik material_data into the shared catalogue identity and metadata", () => {
    const results = normalizeKodikCatalogResults([kodikMaterial], []);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "5114", kodikId: "98765", title: "Стальной алхимик: Братство",
      englishTitle: "Fullmetal Alchemist: Brotherhood", originalTitle: "Hagane no Renkinjutsushi",
      year: 2009, kind: "TV", status: "Вышел", posterUrl: "https://cdn.example.org/poster.jpg",
      description: "Two brothers search for the Philosopher's Stone.",
      genres: ["Приключения", "Фэнтези"], episodes:64, episodesAired:64, rating:9.1, studios:["Bones"], alreadyInCatalog: false,
    });
  });

  it("groups multiple Kodik voice-over records by Shikimori ID and marks existing catalogue titles", () => {
    const secondVoice = { ...kodikMaterial, id: 98766, material_data: { ...kodikMaterial.material_data, anime_poster_url: null } };
    const results = normalizeKodikCatalogResults([secondVoice, kodikMaterial], ["5114"]);
    expect(results).toHaveLength(1);
    expect(results[0]?.kodikId).toBe("98765");
    expect(results[0]?.alreadyInCatalog).toBe(true);
  });

  it("ignores results without a valid Shikimori identity or Kodik material ID", () => {
    expect(normalizeKodikCatalogResults([
      { ...kodikMaterial, shikimori_id: null },
      { ...kodikMaterial, id: "bad/id" },
    ], [])).toEqual([]);
  });
});

describe("Kodik World Art catalogue import", () => {
  it("extracts only a valid World Art animation ID from an animation detail URL", () => {
    expect(parseWorldArtAnimationId("http://www.world-art.ru/animation/animation.php?id=11464")).toBe("11464");
    expect(parseWorldArtAnimationId("https://world-art.ru/animation/")).toBeNull();
    expect(parseWorldArtAnimationId("https://example.org/animation/animation.php?id=11464")).toBeNull();
    expect(parseWorldArtAnimationId("https://www.world-art.ru/animation/animation.php?id=../x")).toBeNull();
  });

  it("recognizes the independent World Art Cinema ID namespace", () => {
    expect(parseWorldArtCinemaId("http://www.world-art.ru/cinema/cinema.php?id=73880")).toBe("73880");
    expect(parseWorldArtAnimationId("http://www.world-art.ru/cinema/cinema.php?id=73880")).toBeNull();
    expect(parseWorldArtReference("https://www.world-art.ru/cinema/cinema.php?id=73880")).toEqual({ id: "73880", type: "cinema" });
  });

  it("maps a cinema-section Kodik result without a Shikimori ID into the shared catalogue", () => {
    const [item] = normalizeKodikCatalogResults([{
      id: "movie-73880",
      title: "Castlevania",
      title_orig: "Castlevania",
      worldart_cinema_id: 73880,
      worldart_link: "http://www.world-art.ru/cinema/cinema.php?id=73880",
      material_data: {
        title: "Кастлвания", title_en: "Castlevania",
        description: "A vampire hunter battles Dracula.",
        poster_url: "https://cdn.example.org/castlevania.jpg",
        genres: ["Анимация", "Фэнтези"], kind: "cartoon-serial", status: "released", year: 2017,
      },
    }], []);
    expect(item).toMatchObject({
      id: "wa-cinema-73880", kodikId: "movie-73880", worldArtId: "73880", worldArtType: "cinema",
      title: "Кастлвания", englishTitle: "Castlevania",
      description: "A vampire hunter battles Dracula.",
      posterUrl: "https://cdn.example.org/castlevania.jpg",
      genres: ["Анимация", "Фэнтези"], kind: "cartoon-serial", year: 2017,
    });
  });

  it("keeps a Kodik title without a Shikimori ID when World Art identifies it", () => {
    const [item] = normalizeKodikCatalogResults([{
      id: "serial-6647",
      title: "Naruto",
      title_orig: "Naruto",
      year: 2002,
      worldart_link: "http://www.world-art.ru/animation/animation.php?id=262",
      material_data: {
        anime_title: "Наруто",
        anime_title_en: "Naruto",
        anime_description: "История ниндзя.",
        anime_poster_url: "https://cdn.example.org/naruto.jpg",
        anime_genres: ["Экшен", "Приключения"],
        anime_kind: "tv",
        anime_status: "released",
      },
    }], []);
    expect(item).toMatchObject({
      id: "262",
      kodikId: "serial-6647",
      shikimoriId: null,
      worldArtId: "262",
      title: "Наруто",
      alreadyInCatalog: false,
    });
  });

  it("marks World Art-backed duplicates even when their canonical catalog ID differs", () => {
    const [item] = normalizeKodikCatalogResults([{
      id: "serial-6647",
      title: "Naruto",
      worldart_animation_id: 262,
      material_data: { anime_title: "Наруто" },
    }], ["20"], ["animation:262"]);
    expect(item?.alreadyInCatalog).toBe(true);
  });
});

describe("bulk poster refresh idempotency recovery", () => {
  it("recognizes a batch committed by another runner for the same refresh run", () => {
    expect(adminPosterRefreshCheckpointCovers({
      admin_poster_refresh_run_id: "run-a",
      admin_poster_refresh_cursor: "80",
    }, "run-a", 40)).toBe(true);
  });

  it("does not mistake another run or an unadvanced checkpoint for a committed batch", () => {
    expect(adminPosterRefreshCheckpointCovers({
      admin_poster_refresh_run_id: "run-b",
      admin_poster_refresh_cursor: "80",
    }, "run-a", 40)).toBe(false);
    expect(adminPosterRefreshCheckpointCovers({
      admin_poster_refresh_run_id: "run-a",
      admin_poster_refresh_cursor: "20",
    }, "run-a", 40)).toBe(false);
    expect(adminPosterRefreshCheckpointCovers({
      admin_poster_refresh_run_id: "run-a",
      admin_poster_refresh_cursor: "invalid",
    }, "run-a", 40)).toBe(false);
  });
});

describe("high-resolution Shikimori poster selection", () => {
  it("prefers 2x main variants and falls back safely to standard images", () => {
    expect(selectAdminShikimoriPosterUrl({ main2xUrl: "https://cdn.example/main-2x.webp", mainAlt2xUrl: "https://cdn.example/main-alt-2x.webp", mainUrl: "https://cdn.example/main.webp", originalUrl: "https://cdn.example/original.jpg" })).toBe("https://cdn.example/main-2x.webp");
    expect(selectAdminShikimoriPosterUrl({ main2xUrl: "javascript:alert(1)", mainAlt2xUrl: "https://cdn.example/main-alt-2x.webp", mainUrl: "https://cdn.example/main.webp" })).toBe("https://cdn.example/main-alt-2x.webp");
    expect(selectAdminShikimoriPosterUrl({ mainUrl: "https://cdn.example/main.webp" })).toBe("https://cdn.example/main.webp");
  });

  it("separates Shikimori and World Art imports and excludes World Art-only records without a Shikimori link", () => {
    const items = [
      { id: "10", title: "Shiki", original: "Shiki", year: 2020, episodes: 12, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "S" },
      { id: "wa-cinema-20", title: "World Art linked", original: "World Art linked", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "W", catalogSource: "kodik" as const, worldArtId: "20", worldArtType: "cinema" as const, shikimoriId: "200" },
      { id: "30", title: "World Art only", original: "World Art only", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "O", catalogSource: "kodik" as const, worldArtId: "30", worldArtType: "animation" as const },
    ];
    expect(selectAdminPosterRefreshTargets(items, "shikimori").targets.map(item => item.id)).toEqual(["10"]);
    expect(selectAdminPosterRefreshTargets(items, "worldart").targets.map(item => item.id)).toEqual(["wa-cinema-20"]);
    expect(selectAdminPosterRefreshTargets(items, "worldart").notRefreshable).toBe(1);
    expect(normalizeAdminPosterRefreshIds(["10", "wa-cinema-20", "30", "999"], items, "worldart").map(item => item.id)).toEqual(["wa-cinema-20"]);
  });

  it("walks the catalogue in resumable batches of at most 50 eligible records", () => {
    const items = Array.from({ length: 105 }, (_, index) => ({
      id: String(index + 1), title: "Title " + index, original: "Title " + index, year: 2020,
      episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "T",
    }));
    const first = getAdminPosterRefreshBatch(items, "all", 0);
    const second = getAdminPosterRefreshBatch(items, "all", first.nextCursor);
    const third = getAdminPosterRefreshBatch(items, "all", second.nextCursor);
    expect(first.targets).toHaveLength(50);
    expect(first.nextCursor).toBe(50);
    expect(second.targets).toHaveLength(50);
    expect(second.nextCursor).toBe(100);
    expect(third.targets).toHaveLength(5);
    expect(third.done).toBe(true);
    expect(new Set([...first.targets, ...second.targets, ...third.targets].map(item => item.id)).size).toBe(105);
  });

  it("counts and pages poster targets without materializing the full candidate list", () => {
    const items = [
      { id: "1", title: "One", original: "One", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "O" },
      { id: "wa-cinema-10", title: "World Art only", original: "World Art only", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "W", catalogSource: "kodik" as const, worldArtId: "10", worldArtType: "cinema" as const },
      { id: "wa-cinema-20", title: "World Art linked", original: "World Art linked", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "W", catalogSource: "kodik" as const, worldArtId: "20", worldArtType: "cinema" as const, shikimoriId: "200" },
    ];
    expect(countAdminPosterRefreshTargets(items, "all")).toEqual({ total: 2, notRefreshable: 1 });
    const page = getAdminPosterRefreshPage(items, "all", 1, 1);
    expect(page.targets.map(item => item.id)).toEqual(["wa-cinema-20"]);
    expect(page).toMatchObject({ total: 2, notRefreshable: 1 });
  });

  it("skips World Art-only records that have no Shikimori identity without losing cursor progress", () => {
    const items = [
      { id: "wa-cinema-10", title: "World Art only", original: "World Art only", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "W", catalogSource: "kodik" as const, worldArtId: "10", worldArtType: "cinema" as const },
      { id: "wa-cinema-20", title: "World Art linked", original: "World Art linked", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "W", catalogSource: "kodik" as const, worldArtId: "20", worldArtType: "cinema" as const, shikimoriId: "200" },
    ];
    const batch = getAdminPosterRefreshBatch(items, "worldart", 0);
    expect(batch.targets.map(item => item.id)).toEqual(["wa-cinema-20"]);
    expect(batch.nextCursor).toBe(2);
    expect(batch.done).toBe(true);
  });

  it("limits poster refresh selections to 100 unique catalogue records", () => {
    const items = Array.from({ length: 110 }, (_, index) => ({ id: String(index + 1), title: "Title", original: "Title", year: 2020, episodes: 1, rating: 8, genres: [], status: "Вышел" as const, description: "", hue: 0, glyph: "T" }));
    expect(normalizeAdminPosterRefreshIds(items.map(item => item.id), items)).toHaveLength(100);
  });
});

describe("Kitsu wide banner mapping", () => {
  it("uses a validated MAL ID as the Kitsu external ID", () => { expect(normalizeKitsuMalId(1535)).toBe("1535"); expect(normalizeKitsuMalId(" 1535 ")).toBe("1535"); expect(normalizeKitsuMalId("0")).toBeNull(); expect(normalizeKitsuMalId("abc")).toBeNull(); const url = new URL(buildKitsuMappingUrl("1535")); expect(url.searchParams.get("filter[externalSite]")).toBe("myanimelist/anime"); expect(url.searchParams.get("filter[externalId]")).toBe("1535"); expect(url.searchParams.get("include")).toBe("item"); expect(() => buildKitsuMappingUrl("abc")).toThrow(); });
  it("requires poster and Kitsu wide banner only for titles with a Shikimori ID", () => {
    const worldArtOnly = getKitsuBannerQuality({ id: "200", worldArtId: "200", catalogSource: "kodik" });
    expect(worldArtOnly).toEqual({ requiresShikimoriArtwork: false, missingPoster: false, missingBanner: false });
    const shikimoriWithoutArtwork = getKitsuBannerQuality({ id: "1535", posterUrl: "", bannerUrl: "https://cdn.example.org/opengraph.jpg" });
    expect(shikimoriWithoutArtwork).toEqual({ requiresShikimoriArtwork: true, missingPoster: true, missingBanner: true });
    const complete = getKitsuBannerQuality({ id: "1535", posterUrl: "https://cdn.example.org/poster.jpg", bannerUrl: "https://media.kitsu.app/anime/cover_images/1/original.jpg" });
    expect(complete).toEqual({ requiresShikimoriArtwork: true, missingPoster: false, missingBanner: false });
  });
  it("extracts a cover only from the matching anime mapping", () => {
    const payload = { data: [{ attributes: { externalSite: "myanimelist/anime", externalId: "1535" }, relationships: { item: { data: { type: "anime", id: "1376" } } } }], included: [{ id: "1376", type: "anime", attributes: { coverImage: { original: "https://media.kitsu.app/anime/cover_images/1376/original.jpg" } } }] };
    expect(extractKitsuBanner(payload, "1535")).toEqual({ kitsuId: "1376", bannerUrl: "https://media.kitsu.app/anime/cover_images/1376/original.jpg" });
  });
  it("rejects mismatched IDs and untrusted image hosts", () => {
    const payload = { data: [{ attributes: { externalSite: "myanimelist/anime", externalId: "20" }, relationships: { item: { data: { type: "anime", id: "11" } } } }], included: [{ id: "11", type: "anime", attributes: { coverImage: { original: "https://evil.example/banner.jpg" } } }] };
    expect(extractKitsuBanner(payload, "2")).toBeNull(); expect(extractKitsuBanner(payload, "20")).toBeNull(); expect(isSafeKitsuBannerUrl("http://media.kitsu.io/banner.jpg")).toBe(false);
  });
  it("accepts only a unique exact mapping and can recover a missing included cover", () => {
    const mapping = {
      data: [{ attributes: { externalSite: "myanimelist/anime", externalId: "1535" }, relationships: { item: { data: { type: "anime", id: "1376" } } } }],
    };
    expect(extractKitsuMappingId(mapping, "1535")).toBe("1376");
    expect(extractKitsuBannerFromAnime({
      data: { id: "1376", type: "anime", attributes: { coverImage: { large: "https://media.kitsu.app/anime/cover_images/1376/large.jpg" } } },
    }, "1376")).toEqual({ kitsuId: "1376", bannerUrl: "https://media.kitsu.app/anime/cover_images/1376/large.jpg" });
    expect(extractKitsuBannerFromAnime({
      data: { id: "wrong", type: "anime", attributes: { coverImage: { original: "https://media.kitsu.app/anime/cover_images/1376/original.jpg" } } },
    }, "1376")).toBeNull();
    expect(extractKitsuMappingId({
      data: [
        { attributes: { externalSite: "myanimelist/anime", externalId: "1535" }, relationships: { item: { data: { type: "anime", id: "1376" } } } },
        { attributes: { externalSite: "myanimelist/anime", externalId: "1535" }, relationships: { item: { data: { type: "anime", id: "9999" } } } },
      ],
    }, "1535")).toBeNull();
  });
  it("prefers the large cover variant to avoid unnecessarily large original images", () => { expect(extractKitsuBannerFromAnime({ data: { id: "1376", type: "anime", attributes: { coverImage: { original: "https://media.kitsu.app/anime/cover_images/1376/original.jpg", large: "https://media.kitsu.app/anime/cover_images/1376/large.jpg" } } } }, "1376")).toEqual({ kitsuId: "1376", bannerUrl: "https://media.kitsu.app/anime/cover_images/1376/large.jpg" }); });
  it("uses a valid large cover when the original URL is malformed", () => {
    expect(extractKitsuBannerFromAnime({
      data: { id: "1376", type: "anime", attributes: { coverImage: {
        original: "https://evil.example/cover_images/1376/original.jpg",
        large: "https://media.kitsu.app/anime/cover_images/1376/large.jpg",
      } } },
    }, "1376")).toEqual({ kitsuId: "1376", bannerUrl: "https://media.kitsu.app/anime/cover_images/1376/large.jpg" });
  });
  it("rejects poster paths when validating Kitsu wide banners", () => {
    expect(isSafeKitsuBannerUrl("https://media.kitsu.io/anime/poster_images/1/original.jpg")).toBe(false);
    expect(isSafeKitsuBannerUrl("https://media.kitsu.io/anime/cover_images/1/original.jpg")).toBe(true);
    expect(isSafeKitsuBannerUrl("https://media.kitsu.app/anime/cover_images/7442/large.jpg")).toBe(true);
  });
  it("requires explicit Shikimori ID for World Art/Kodik titles", () => {
    expect(getKitsuShikimoriId({ id: "wa-cinema-10", catalogSource: "kodik", shikimoriId: "200" })).toBe("200");
    expect(getKitsuShikimoriId({ id: "wa-cinema-10", catalogSource: "kodik" })).toBeNull();
    expect(getKitsuShikimoriId({ id: "200", catalogSource: "kodik" })).toBeNull();
    expect(getKitsuShikimoriId({ id: "200", worldArtId: "200", catalogSource: "kodik" })).toBeNull();
    expect(getKitsuShikimoriId({ id: "200", worldArtId: "200" })).toBeNull();
    expect(getKitsuShikimoriId({ id: "wa-cinema-10", worldArtId: "10", shikimoriId: "200", catalogSource: "kodik" })).toBe("200");
    expect(normalizeKitsuBannerCatalogIds(["1535", "wa-cinema-10", "bad/id", "1535"])).toEqual(["1535", "wa-cinema-10"]);
    expect(getKitsuShikimoriId({ id: "1535" })).toBe("1535");
  });
});
