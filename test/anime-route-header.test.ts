import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("anime detail shared header", () => {
  it("keeps the app shell as the only owner of the anime detail header", () => {
    const animeRoute = readFileSync("src/routes/_app.anime.$animeId.tsx", "utf8");
    const appRoute = readFileSync("src/routes/_app.tsx", "utf8");

    expect(animeRoute).not.toContain("<Header");
    expect(appRoute).toContain('variant={isAnimeDetailRoute ? "detail" : "app"}');
  });
});
