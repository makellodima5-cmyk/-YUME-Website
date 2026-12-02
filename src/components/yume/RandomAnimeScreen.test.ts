import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import postcss from "postcss";

describe("random anime dice animation", () => {
  it("registers a valid keyframe that completes one full 360-degree turn", () => {
    const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
    const root = postcss.parse(css);
    const diceKeyframes = root.nodes.find(
      (node) => node.type === "atrule" && node.name === "keyframes" && node.params === "yubera-dice-roll",
    );

    expect(diceKeyframes).toBeDefined();
    expect(diceKeyframes?.nodes?.some(
      (node) => node.type === "rule" && node.nodes?.some(
        (declaration) => declaration.type === "decl" && declaration.prop === "transform" && declaration.value.includes("rotate(360deg)"),
      ),
    )).toBe(true);
  });
});
