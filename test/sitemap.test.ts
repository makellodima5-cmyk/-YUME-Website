import { describe, expect, it } from "vitest";
import { buildSitemapXml } from "@/data/sitemap";

describe("sitemap generation", () => {
  it("includes every unique numeric anime ID without an arbitrary 1000-title cap", () => {
    const ids = Array.from({ length: 1050 }, (_, index) => String(index + 1));
    const xml = buildSitemapXml([...ids, "1", "not-an-id", ""]);

    expect(xml.match(/<loc>/g)).toHaveLength(1051);
    expect(xml).toContain("/anime/1050");
    expect(xml).not.toContain("not-an-id");
  });

  it("includes unique public manga detail URLs and excludes malformed source IDs", () => {
    const xml = buildSitemapXml(["123"], ["mangalib:7965", "mangadex:123e4567-e89b-12d3-a456-426614174000", "mangalib:7965", "unknown:1"]);
    expect(xml).toContain("/anime/123");
    expect(xml).toContain("/manga/mangalib%3A7965");
    expect(xml).toContain("/manga/mangadex%3A123e4567-e89b-12d3-a456-426614174000");
    expect(xml.match(/mangalib%3A7965/g)).toHaveLength(1);
    expect(xml).not.toContain("unknown%3A1");
  });
  it("always includes the homepage", () => {
    const xml = buildSitemapXml([]);

    expect(xml.match(/<loc>/g)).toHaveLength(1);
    expect(xml).toContain("https://yume-website.yumesupport833.workers.dev/");
    expect(xml).toContain("<urlset");
  });
});
