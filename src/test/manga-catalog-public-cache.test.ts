import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { handleAdminMangaImport } from "@/data/admin-manga-import.server";

vi.mock("@/data/manga-catalog.server", () => ({
  readMangaCatalogState: vi.fn(async () => ({
    schemaVersion: 1,
    revision: 3,
    updatedAt: "2026-12-05T00:00:00.000Z",
    items: [],
  })),
  saveMangaImport: vi.fn(),
  deleteMangaImport: vi.fn(),
}));
vi.mock("@/data/admin-password.server", () => ({
  hasTelegramAdminIdentity: vi.fn(async () => false),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => "allowed"),
}));

afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).KODIK_RATE_LIMITER;
  vi.clearAllMocks();
});

describe("public manga catalogue cache policy", () => {
  it("allows a short public edge cache only for the public catalogue response", async () => {
    Object.assign(cloudflareEnv, { KODIK_RATE_LIMITER: {} });
    const request = new Request("https://yubera.test/api/manga-catalog", {
      headers: { Origin: "https://yubera.test" },
    });

    const response = await handleAdminMangaImport(request, true);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=15, stale-while-revalidate=30");
  });

  it("does not cache an admin-only catalogue response publicly", async () => {
    Object.assign(cloudflareEnv, { KODIK_RATE_LIMITER: {} });
    const request = new Request("https://yubera.test/api/manga-catalog?includeAnime=1", {
      headers: { Origin: "https://yubera.test" },
    });

    const response = await handleAdminMangaImport(request, true);

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
