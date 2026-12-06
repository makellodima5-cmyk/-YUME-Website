import { describe, expect, it } from "vitest";
import { shouldDeferCollectionNavigationSync } from "@/data/section-routes";

describe("collection route transition state", () => {
  it("holds the intended collection while the source route is still active", () => {
    expect(shouldDeferCollectionNavigationSync("c1", "/", "home", undefined)).toBe(true);
  });

  it("holds the intended collection when the path changes before search params", () => {
    expect(shouldDeferCollectionNavigationSync("c1", "/catalog", "catalog", undefined)).toBe(true);
  });

  it("releases the hold only after the matching collection URL is committed", () => {
    expect(shouldDeferCollectionNavigationSync("c1", "/catalog", "collections", "c1")).toBe(false);
  });

  it("does not interfere with ordinary section navigation", () => {
    expect(shouldDeferCollectionNavigationSync(null, "/catalog", "catalog", undefined)).toBe(false);
  });
});
