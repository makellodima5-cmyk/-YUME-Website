import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { readMangaCatalogState } from "@/data/manga-catalog.server";

afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_READER;
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_READER_TOKEN;
  delete (cloudflareEnv as Record<string, unknown>).YUME_CATALOG_COORDINATOR;
  vi.clearAllMocks();
});

describe("manga catalogue coordinator fallback", () => {
  it("uses the coordinator when the private Reader is unavailable", async () => {
    const state = { schemaVersion: 1, revision: 4, updatedAt: "2026-12-05T00:00:00.000Z", items: [] };
    const reader = { fetch: vi.fn(async () => new Response("unavailable", { status: 503 })) };
    const coordinator = { fetch: vi.fn(async () => new Response(JSON.stringify(state), { status: 200 })) };
    Object.assign(cloudflareEnv, {
      YUME_CATALOG_READER: reader,
      YUME_CATALOG_READER_TOKEN: "private-reader-token",
      YUME_CATALOG_COORDINATOR: coordinator,
    });

    await expect(readMangaCatalogState()).resolves.toMatchObject({ revision: 4, items: [] });
    expect(coordinator.fetch).toHaveBeenCalledTimes(1);
  });
});
