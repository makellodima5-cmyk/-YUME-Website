import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchLinkedAnimeTrailer } from "@/data/shikimori-trailer.shared";

beforeEach(() => {
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(new AbortController().signal);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Shikimori trailer lookup", () => {
  it("uses the linked anime PV player URL when a trailer is available", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [
        { kind: "op", name: "Opening", player_url: "https://www.youtube.com/embed/AAAAAAAAAAA" },
        { kind: "pv", name: "Official PV", player_url: "https://www.youtube.com/embed/dQw4w9WgXcQ" },
      ],
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchLinkedAnimeTrailer(123)).resolves.toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://shikimori.io/api/animes/123/videos",
      expect.objectContaining({ headers: expect.objectContaining({ Accept: "application/json" }) }),
    );
  });

  it("supports Rutube's player URL", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => [
        { kind: "pv", player_url: "https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef" },
      ],
    })));

    await expect(fetchLinkedAnimeTrailer(456)).resolves.toBe(
      "https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef",
    );
  });

  it("does not mistake openings or endings for trailers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => [
        { kind: "op", name: "Opening", player_url: "https://www.youtube.com/embed/AAAAAAAAAAA" },
        { kind: "ed", name: "Ending", player_url: "https://www.youtube.com/embed/BBBBBBBBBBB" },
      ],
    })));

    await expect(fetchLinkedAnimeTrailer(789)).resolves.toBeNull();
  });
});
