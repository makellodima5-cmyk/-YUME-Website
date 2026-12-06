import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { getMangaProviderJson } from "@/lib/manga-provider-cache.server";

const storage = new Map<string, string>();
const kv = {
  get: vi.fn(async (key: string) => storage.get(key) ?? null),
  put: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  storage.clear();
  delete (cloudflareEnv as Record<string, unknown>).YUME_PROVIDER_CACHE;
});

describe("manga provider shared cache", () => {
  it("reuses successful provider responses from KV across calls", async () => {
    Object.assign(cloudflareEnv, { YUME_PROVIDER_CACHE: kv });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "manga-1" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://api.cdnlibs.org/api/manga?q=example&limit=10";
    await expect(getMangaProviderJson(url)).resolves.toEqual({ data: [{ id: "manga-1" }] });
    await expect(getMangaProviderJson(url)).resolves.toEqual({ data: [{ id: "manga-1" }] });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });

  it("collapses simultaneous identical upstream requests", async () => {
    const fetchMock = vi.fn(async () => {
      await Promise.resolve();
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://api.mangadex.org/manga?title=example";
    const results = await Promise.all(Array.from({ length: 12 }, () => getMangaProviderJson(url)));

    expect(results).toHaveLength(12);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens a short shared cooldown after a provider returns 403", async () => {
    Object.assign(cloudflareEnv, { YUME_PROVIDER_CACHE: kv });
    const fetchMock = vi.fn(async () => new Response("blocked", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getMangaProviderJson("https://api.cdnlibs.org/api/manga?q=one")).rejects.toThrow("HTTP 403");
    await expect(getMangaProviderJson("https://api.cdnlibs.org/api/manga?q=two")).rejects.toThrow("временно ограничил");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledWith(expect.stringContaining("manga-provider-cooldown"), expect.any(String), expect.objectContaining({ expirationTtl: 90 }));
  });

  it("rejects hosts outside the manga provider allowlist", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(getMangaProviderJson("https://example.com/data")).rejects.toThrow("Недопустимый адрес");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
