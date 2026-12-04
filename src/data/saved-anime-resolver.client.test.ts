import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveSavedAnimeByIds } from "@/data/saved-anime-resolver.client";

vi.mock("@/data/shikimori", () => ({
  getShikimoriAnimes: vi.fn().mockResolvedValue({ items: [], error: null }),
}));

afterEach(() => vi.unstubAllGlobals());

describe("saved anime resolution", () => {
  it("resolves numeric and namespaced World Art titles from the published catalogue", async () => {
    const items = [
      { id: "wa-cinema-123", title: "World Art film" },
      { id: "456", title: "World Art animation" },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items }) }));
    const result = await resolveSavedAnimeByIds(["wa-cinema-123", "456"]);
    expect(result.items.map((item) => item.id)).toEqual(["wa-cinema-123", "456"]);
    expect(result.error).toBe(false);
  });

  it("falls back to Shikimori for numeric titles absent from the published catalogue", async () => {
    const shikimori = await import("@/data/shikimori");
    vi.mocked(shikimori.getShikimoriAnimes).mockResolvedValue({ items: [{ id: "42", title: "Legacy title" } as never], error: null });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [] }) }));
    const result = await resolveSavedAnimeByIds(["42"]);
    expect(result.items.map((item) => item.id)).toEqual(["42"]);
    expect(result.error).toBe(false);
  });
});
