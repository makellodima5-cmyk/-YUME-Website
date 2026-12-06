import { describe, expect, it } from "vitest";
import { validateCatalogSearch } from "@/data/catalog-search";
import { getAppSectionPath, getAppSectionQuery } from "@/data/section-routes";

describe("App routing", () => {
  it("accepts private nested views and rejects removed authentication URLs", () => {
    expect(validateCatalogSearch({ section: "admin" }).section).toBe("admin");
    expect(validateCatalogSearch({ section: "privacy-policy" }).section).toBe("privacy-policy");
    expect(validateCatalogSearch({ section: "tracked-titles" }).section).toBe("tracked-titles");
    expect(validateCatalogSearch({ section: "watchlist" }).section).toBe("watchlist");
    expect(validateCatalogSearch({ section: "profile" }).section).toBe("profile");
    expect(validateCatalogSearch({ section: "login" }).section).toBeUndefined();
    expect(validateCatalogSearch({ section: "register" }).section).toBeUndefined();
  });

  it("maps primary destinations to their dedicated paths", () => {
    expect(getAppSectionPath("home")).toBe("/");
    expect(getAppSectionPath("catalog")).toBe("/catalog");
    expect(getAppSectionPath("my")).toBe("/my");
    expect(getAppSectionPath("news")).toBe("/news");
    expect(getAppSectionPath("profile")).toBe("/profile");
    expect(getAppSectionQuery("home")).toBeUndefined();
    expect(getAppSectionQuery("catalog")).toBeUndefined();
    expect(getAppSectionQuery("my")).toBeUndefined();
    expect(getAppSectionQuery("news")).toBeUndefined();
    expect(getAppSectionQuery("profile")).toBeUndefined();
  });
});
