import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseKodikPlaybackMessage } from "@/data/kodik-playback-events";

describe("Kodik iframe playback messages", () => {
  it("parses the underscore event format already used by older embeds", () => {
    expect(parseKodikPlaybackMessage({
      type: "kodik_player_time_update",
      value: 42.5,
      duration: 1400,
    })).toEqual({ type: "timeupdate", currentTime: 42.5, durationSeconds: 1400 });
  });

  it("parses the standard player.js timeupdate payload", () => {
    expect(parseKodikPlaybackMessage(JSON.stringify({
      event: "timeupdate",
      value: { seconds: 73, duration: 1440 },
    }))).toEqual({ type: "timeupdate", currentTime: 73, durationSeconds: 1440 });
  });

  it("parses nested data payloads and camel-case event names", () => {
    expect(parseKodikPlaybackMessage({
      type: "TimeUpdate",
      data: { currentTime: "91.2", durationSeconds: "1400" },
    })).toEqual({ type: "timeupdate", currentTime: 91.2, durationSeconds: 1400 });
  });

  it("parses PlayerJS scalar time information", () => {
    expect(parseKodikPlaybackMessage({ event: "time", info: 120 })).toEqual({
      type: "timeupdate",
      currentTime: 120,
      durationSeconds: null,
    });
  });

  it("recognizes player completion events", () => {
    expect(parseKodikPlaybackMessage({ event: "video_end" })).toEqual({ type: "ended" });
    expect(parseKodikPlaybackMessage({ type: "ended" })).toEqual({ type: "ended" });
  });

  it("ignores unrelated messages and malformed times", () => {
    expect(parseKodikPlaybackMessage({ event: "play", time: 10 })).toBeNull();
    expect(parseKodikPlaybackMessage({ event: "timeupdate", time: -1 })).toBeNull();
    expect(parseKodikPlaybackMessage("not-json")).toBeNull();
  });
  it("binds accepted player messages to the actual iframe window", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/_app.anime.$animeId.tsx"), "utf8");
    expect(source).toContain("event.source !== playerFrame.contentWindow");
  });
  
  it("keeps poster and completion state resilient to transient image/player data", () => {
    const home = readFileSync(resolve(process.cwd(), "src/components/yume/HomeExperience.tsx"), "utf8");
    const progress = readFileSync(resolve(process.cwd(), "src/data/playback-progress.ts"), "utf8");
    expect(home).toContain("<PosterArt anime={anime} className=\"h-full w-full\" />");
    expect(home).toContain("const completed = item.completed;");
    expect(progress).toContain("completed: item.completed === true");
    expect(progress).not.toContain("inferredCompleted");
  });
  it("does not infer completion from an iframe's startup timeupdate", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/_app.anime.$animeId.tsx"), "utf8");
    expect(source).toContain("let playbackProgressObserved = false");
    expect(source).toContain("if (reachedCompletionThreshold && !playbackProgressObserved) return;");
    expect(source).toContain("const completed = reachedCompletionThreshold && playbackProgressObserved");
  });
  it("restores the player from Continue Watching links and persists the actual season in history", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/_app.anime.$animeId.tsx"), "utf8");
    expect(source).toContain('params.get("watch") === "1"');
    expect(source).toContain('playerSectionRef.current?.scrollIntoView');
    expect(source).toContain('seasonNumber: kodikSeason');
  });

});