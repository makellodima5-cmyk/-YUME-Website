import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("floating bottom navigation", () => {
  const navigationStyles = styles.slice(styles.lastIndexOf("/* Floating glass bottom navigation"));

  it("uses a compact floating glass surface with screen-edge spacing", () => {
    expect(navigationStyles).toContain("inset-inline: max(12px");
    expect(navigationStyles).toContain("bottom: calc(10px + max(");
    expect(navigationStyles).toContain("border-radius: 22px");
    expect(navigationStyles).toContain("background: rgba(22, 22, 27, 0.76)");
    expect(navigationStyles).toContain("backdrop-filter: blur(22px)");
    expect(navigationStyles).toContain("min-height: 68px");
  });

  it("keeps the active destination orange and reserves space below page content", () => {
    expect(styles).toContain(".yubera-bottom-nav button[aria-current=\"page\"]");
    expect(styles).toContain("color: #FF5738 !important");
    expect(navigationStyles).toContain("padding-bottom: calc(6.7rem + max(");
  });

  it("provides a matching translucent surface in light theme", () => {
    expect(navigationStyles).toContain("html[data-theme=\"light\"] .yubera-bottom-nav");
    expect(navigationStyles).toContain("background: rgba(250, 248, 252, 0.80)");
  });
});
