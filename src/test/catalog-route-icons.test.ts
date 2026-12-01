import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("catalog route icon imports", () => {
  it("imports every Lucide icon used by the catalog UI", () => {
    const source = readFileSync("src/routes/index.tsx", "utf8");
    const imports = source.match(/import\\s*\\{([^}]+)\\}\\s*from\\s*["']lucide-react["']/s)?.[1] ?? "";
    const importedIcons = new Set(imports.split(",").map((name) => name.trim().split(/\\s+as\\s+/).pop()));
    const catalogStart = source.indexOf('view === "catalog" ? (');
    const catalogEnd = source.indexOf(') : view === "collections"', catalogStart);
    const catalogMarkup = source.slice(catalogStart, catalogEnd < 0 ? undefined : catalogEnd);
    const catalogIcons = ["Search", "SlidersHorizontal", "ArrowDownWideNarrow", "ChevronDown", "ChevronRight", "X"];
    expect(catalogStart).toBeGreaterThan(-1);
    expect(catalogMarkup).toContain("<SlidersHorizontal");
    for (const icon of catalogIcons) {
      expect(importedIcons.has(icon), `Missing Lucide import: ${icon}`).toBe(true);
    }
  });
});
