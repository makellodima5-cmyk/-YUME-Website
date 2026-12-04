import { describe, expect, it } from "vitest";
import { normalizeTelegramLibrarySyncItems, projectProgressToViewingHistory } from "@/data/telegram-library-sync.server";

describe("Telegram library sync item validation", () => {
  it("accepts versioned favorite, subscription and progress records", () => {
    const timestamp = Date.now() - 1000;
    expect(normalizeTelegramLibrarySyncItems([
      { itemType: "favorite", animeId: "20", payload: { saved: true }, updatedAtEpochMillis: timestamp, deleted: false, sourceId: "android-a" },
      { itemType: "watchlist", animeId: "wa-cinema-12345", payload: { saved: true }, updatedAtEpochMillis: timestamp + 3, deleted: false, sourceId: "web" },
      { itemType: "subscription", animeId: "42", payload: { notificationsEnabled: true }, updatedAtEpochMillis: timestamp + 1, deleted: false, sourceId: "android-a" },
      { itemType: "progress", animeId: "99", payload: { seasonNumber: null, episodeNumber: 3, positionMillis: 1200, durationMillis: 2400 }, updatedAtEpochMillis: timestamp + 2, deleted: false, sourceId: "android-a" },
    ])).toHaveLength(3);
  });
  it("projects Android episode progress into the backward-compatible viewing history shape", () => {
    const item = {
      itemType: "progress" as const,
      animeId: "99",
      payload: { seasonNumber: 2, episodeNumber: 7, positionMillis: 125_000, durationMillis: 1_400_000 },
      updatedAtEpochMillis: 1_800_000_000_000,
      deleted: false,
      sourceId: "android-a",
    };
    expect(projectProgressToViewingHistory(item)).toEqual({
      viewedAt: new Date(1_800_000_000_000).toISOString(),
      seasonNumber: 2,
      episodeNumber: 7,
      positionMillis: 125_000,
      durationMillis: 1_400_000,
      progressUpdatedAtEpochMillis: 1_800_000_000_000,
    });
    expect(projectProgressToViewingHistory({ ...item, deleted: true })).toBeNull();
  });

  it("rejects invalid IDs, item types and malformed progress", () => {
    expect(normalizeTelegramLibrarySyncItems([{ itemType: "favorite", animeId: "../other", payload: { saved: true }, updatedAtEpochMillis: 1, deleted: false, sourceId: "android-a" }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ itemType: "favorite", animeId: "wa-animation-123", payload: { saved: true }, updatedAtEpochMillis: 1, deleted: false, sourceId: "web" }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ itemType: "unknown", animeId: "20", payload: {}, updatedAtEpochMillis: 1, deleted: false, sourceId: "android-a" }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ itemType: "progress", animeId: "20", payload: { seasonNumber: null, episodeNumber: -1, positionMillis: 0, durationMillis: 1 }, updatedAtEpochMillis: 1, deleted: false, sourceId: "android-a" }])).toBeNull();
  });
  it("bounds batches and rejects unsafe source identifiers", () => {
    const item = { itemType: "favorite", animeId: "20", payload: { saved: true }, updatedAtEpochMillis: Date.now(), deleted: false, sourceId: "android-a" };
    expect(normalizeTelegramLibrarySyncItems(Array.from({ length: 501 }, () => item))).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ ...item, sourceId: "android device" }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ ...item, updatedAtEpochMillis: Date.now() + 600_000 }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ ...item, deleted: true }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{
      itemType: "progress", animeId: "20",
      payload: { seasonNumber: null, episodeNumber: 4, positionMillis: 0, durationMillis: 1200 },
      updatedAtEpochMillis: Date.now(), deleted: true, sourceId: "web",
    }])).toHaveLength(1);
  });

  it("accepts selected voice-over data and rejects malformed source fields", () => {
    const base = { itemType: "subscription", animeId: "123", updatedAtEpochMillis: Date.now(), deleted: false, sourceId: "web" };
    expect(normalizeTelegramLibrarySyncItems([{ ...base, payload: { notificationsEnabled: true, translationId: "voice-a", translationTitle: "Voice A" } }])).not.toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ ...base, payload: { notificationsEnabled: true, translationId: "../bad", translationTitle: "Voice A" } }])).toBeNull();
    expect(normalizeTelegramLibrarySyncItems([{ ...base, payload: { notificationsEnabled: true, translationId: "voice-a", translationTitle: "" } }])).toBeNull();
  });

  it("continues accepting old subscription payloads", () => {
    const base = { itemType: "subscription", animeId: "123", updatedAtEpochMillis: Date.now(), deleted: false, sourceId: "web" };
    expect(normalizeTelegramLibrarySyncItems([{ ...base, payload: { notificationsEnabled: true } }])).not.toBeNull();
  });

});
