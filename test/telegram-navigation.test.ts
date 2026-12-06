import { describe, expect, it } from "vitest";
import { isTelegramHomeRoute, shouldShowTelegramBackButton } from "@/data/telegram-navigation";

describe("Telegram BackButton route visibility", () => {
  it("hides the BackButton only on the home route", () => {
    expect(isTelegramHomeRoute("/", "")).toBe(true);
    expect(isTelegramHomeRoute("/", "?section=home")).toBe(true);
    expect(shouldShowTelegramBackButton("/", "")).toBe(false);
    expect(shouldShowTelegramBackButton("/", "?section=home")).toBe(false);
  });

  it("shows the BackButton on catalog, personal sections and title routes", () => {
    for (const pathname of ["/catalog", "/my", "/profile", "/anime/123", "/manga/456"]) {
      expect(shouldShowTelegramBackButton(pathname)).toBe(true);
    }
  });

  it("keeps local support and random screens back-navigable on the home route", () => {
    expect(shouldShowTelegramBackButton("/", "", true)).toBe(true);
    expect(shouldShowTelegramBackButton("/", "?section=home", true)).toBe(true);
  });

  it("does not mistake unrelated query parameters for a non-home section", () => {
    expect(isTelegramHomeRoute("/", "?q=anime&page=2")).toBe(true);
    expect(shouldShowTelegramBackButton("/", "?q=anime&page=2")).toBe(false);
  });
});
