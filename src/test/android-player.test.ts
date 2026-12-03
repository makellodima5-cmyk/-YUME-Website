import { describe, expect, it } from "vitest";
import { handleAndroidPlayerRequest, normalizeAndroidPlayerUrl, renderAndroidPlayerDocument, renderAndroidYoutubeDocument } from "@/data/android-player.server";

describe("Android Kodik player wrapper", () => {
  it("accepts HTTPS URLs on known Kodik domains and subdomains", () => {
    expect(normalizeAndroidPlayerUrl("https://kodik.info/serial/123")).toBe("https://kodik.info/serial/123");
    expect(normalizeAndroidPlayerUrl("https://player.kodikres.com/serial/123")).toBe("https://player.kodikres.com/serial/123");
  });

  it("rejects lookalike domains, unsafe schemes, credentials and nonstandard ports", () => {
    expect(normalizeAndroidPlayerUrl("https://kodik.info.attacker.example/serial/123")).toBeNull();
    expect(normalizeAndroidPlayerUrl("https://evil-kodik.com/serial/123")).toBeNull();
    expect(normalizeAndroidPlayerUrl("http://kodik.info/serial/123")).toBeNull();
    expect(normalizeAndroidPlayerUrl("https://user@kodik.info/serial/123")).toBeNull();
    expect(normalizeAndroidPlayerUrl("https://kodik.info:8443/serial/123")).toBeNull();
    expect(normalizeAndroidPlayerUrl("javascript:alert(1)")).toBeNull();
  });

  it("renders a same-origin iframe wrapper with the expected playback telemetry", () => {
    const html = renderAndroidPlayerDocument("https://kodik.info/serial/123");
    expect(html).toContain('referrerpolicy="origin"');
    expect(html).toContain("window.__yuberaKodikPlayback");
    expect(html).toContain("kodik_player_video_ended");
    expect(html).toContain("started:false");
    expect(html).toContain("window.__yuberaKodikPlayback.started = true");
    expect(html).toContain("window.__yuberaKodikFrameStatus");
  });

  it("renders YouTube embeds with a real same-origin referrer", () => {
    const html = renderAndroidYoutubeDocument("abc123DEF_9", "https://yume-website.example");
    expect(html).toContain("https://www.youtube-nocookie.com/embed/abc123DEF_9");
    expect(html).toContain("origin=https%3A%2F%2Fyume-website.example");
    expect(html).toContain('referrerpolicy="origin"');
  });

  it("serves only valid player URLs without caching", async () => {
    const valid = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?url=https%3A%2F%2Fkodik.info%2Fserial%2F123"));
    expect(valid.status).toBe(200);
    expect(valid.headers.get("Cache-Control")).toBe("no-store");
    expect(valid.headers.get("Referrer-Policy")).toBe("origin");
    const invalid = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?url=https%3A%2F%2Fevil.example%2F"));
    expect(invalid.status).toBe(400);
    const youtube = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?youtubeId=abc123DEF_9"));
    expect(youtube.status).toBe(200);
    expect(youtube.headers.get("Referrer-Policy")).toBe("origin");
    const invalidYoutube = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?youtubeId=bad"));
    expect(invalidYoutube.status).toBe(400);
  });
});
