import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { handleAdminMangaReader } from "@/data/admin-manga-reader.server";

const SECRET = "manga-reader-image-test-secret-with-at-least-32-characters";

afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).YUME_AUTH_SESSION_SECRET;
  vi.unstubAllGlobals();
});

async function signSource(source: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("yubera-manga-image:v1:" + source),
  ));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

describe("manga reader image proxy", () => {
  it("uses Cloudflare edge cache options without forcing an unsupported fetch cache mode", async () => {
    Object.assign(cloudflareEnv, { YUME_AUTH_SESSION_SECRET: SECRET });
    const source = "https://uploads.mangadex.org/data/0123456789/page-1.jpg";
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const signature = await signSource(source);
    const request = new Request(
      "https://yume.test/api/manga-reader?action=image&source=" + encodeURIComponent(source) + "&sig=" + signature,
      { headers: { Origin: "https://yume.test" } },
    );
    const response = await handleAdminMangaReader(request, true);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit & { cf?: Record<string, unknown> };
    expect(init).toMatchObject({
      redirect: "manual",
      cf: {
        cacheEverything: true,
        cacheTtl: 86400,
        cacheTtlByStatus: { "200-299": 86400, "404": 60, "500-599": 0 },
      },
    });
    expect(init).not.toHaveProperty("cache");
  });
});
