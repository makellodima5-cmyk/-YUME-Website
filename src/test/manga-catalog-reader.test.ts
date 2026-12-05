import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { readMangaCatalogState } from "@/data/manga-catalog.server";

afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_READER;
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_READER_TOKEN;
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_COORDINATOR;
});

describe("manga catalogue read path", () => {
  it("uses the private R2 Reader snapshot before falling back to the coordinator", async () => {
    const state = {
      schemaVersion: 1,
      revision: 7,
      updatedAt: "2026-12-05T00:00:00.000Z",
      items: [],
    };
    const reader = {
      fetch: vi.fn(async () => new Response(JSON.stringify(state), { status: 200 })),
    };
    const coordinator = {
      fetch: vi.fn(async () => new Response(JSON.stringify({ ...state, revision: 6 }), { status: 200 })),
    };
    Object.assign(cloudflareEnv, {
      YUME_CATALOG_READER: reader,
      YUME_CATALOG_READER_TOKEN: "private-reader-token",
      YUME_CATALOG_COORDINATOR: coordinator,
    });

    await expect(readMangaCatalogState()).resolves.toMatchObject({ revision: 7, items: [] });
    const concurrentReads = await Promise.all(Array.from({ length: 50 }, () => readMangaCatalogState()));
    expect(concurrentReads).toHaveLength(50);
    expect(concurrentReads.every((value) => value.revision === 7)).toBe(true);
    expect(reader.fetch).toHaveBeenCalledTimes(1);
    expect(reader.fetch).toHaveBeenCalledWith(
      "https://catalog-reader.internal/v1/manga-state",
      expect.objectContaining({
        method: "GET",
        headers: { "X-Yume-Reader-Token": "private-reader-token" },
      }),
    );
    expect(coordinator.fetch).not.toHaveBeenCalled();
  });
});
