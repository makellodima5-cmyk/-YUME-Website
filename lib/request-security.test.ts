import { describe, expect, it } from "vitest";
import { normalizeNotificationTarget, normalizeInternalRedirect } from "./request-security";

describe("normalizeNotificationTarget", () => {
  it("keeps accepting safe internal paths", () => {
    expect(normalizeNotificationTarget("/catalog?genre=action#top")).toBe("/catalog?genre=action#top");
  });

  it("accepts absolute HTTPS links such as Telegram", () => {
    expect(normalizeNotificationTarget("https://t.me/Yubera_fandom")).toBe("https://t.me/Yubera_fandom");
  });

  it("normalizes HTTPS URLs", () => {
    expect(normalizeNotificationTarget("https://example.com")).toBe("https://example.com/");
  });

  it.each([
    "http://example.com",
    "javascript:alert(1)",
    "//evil.example/path",
    "https://user:password@example.com",
    " https://example.com",
    "https://example.com/path with spaces",
    "https://",
  ])("rejects unsafe or malformed destinations: %s", value => {
    expect(normalizeNotificationTarget(value)).toBeNull();
  });
});

describe("normalizeInternalRedirect", () => {
  it("continues rejecting external URLs", () => {
    expect(normalizeInternalRedirect("https://t.me/Yubera_fandom")).toBeNull();
  });
});
