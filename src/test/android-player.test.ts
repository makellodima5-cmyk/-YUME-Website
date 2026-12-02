import { describe, expect, it } from "vitest";
import { handleAndroidPlayerRequest, normalizeAndroidPlayerUrl, renderAndroidPlayerDocument } from "@/data/android-player.server";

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
    expect(html).toContain("window.__yuberaKodikFrameStatus");
  });

  it("serves only valid player URLs without caching", async () => {
    const valid = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?url=https%3A%2F%2Fkodik.info%2Fserial%2F123"));
    expect(valid.status).toBe(200);
    expect(valid.headers.get("Cache-Control")).toBe("no-store");
    expect(valid.headers.get("Referrer-Policy")).toBe("origin");
    const invalid = handleAndroidPlayerRequest(new Request("https://example.test/api/android-player?url=https%3A%2F%2Fevil.example%2F"));
    expect(invalid.status).toBe(400);
  });
});
