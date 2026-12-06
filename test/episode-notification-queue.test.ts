import { describe, expect, it } from "vitest";
import {
  buildEpisodeNotificationCopy,
  enqueueEpisodeNotification,
  handleEpisodeNotificationQueue,
  isEpisodeNotificationJob,
} from "@/data/episode-notification-queue.server";

const validJob = {
  type: "episode_notification_fanout",
  notificationId: "episode-123-7",
  animeId: "123",
  episodeNumber: 7,
  animeTitle: "Тестовое аниме",
};

function createDatabase(options: { failRun?: boolean } = {}) {
  const statements: string[] = [];
  const database = {
    prepare(sql: string) {
      statements.push(sql);
      const statement = {
        bind() { return statement; },
        async run() {
          if (options.failRun) throw new Error("temporary D1 failure");
          return {};
        },
        async first<T>() {
          if (sql.includes("SELECT d.chat_id,d.status,t.bot_active")) {
            return ({ chat_id: "123456", status: "pending", bot_active: 0 } as T);
          }
          return ({ id: "episode-123-7" } as T);
        },
        async all<T>() { return ({ results: [{ user_id: "user-1" }] } as T); },
      };
      return statement;
    },
    async batch() { return []; },
  };
  return { database, statements };
}

describe("episode notification copy", () => {
  it("uses the approved Yubera copy with an optional voice-over phrase", () => {
    expect(buildEpisodeNotificationCopy({
      animeTitle: "Магическая битва",
      episodeNumber: 12,
      translationTitle: "AniLibria",
    })).toEqual({
      title: "Yubera — продолжение уже здесь!",
      body: "Для аниме «Магическая битва» вышла 12-я серия. Новая серия в озвучке «AniLibria» уже доступна — история продолжается!",
      telegramCaption: "Yubera — продолжение уже здесь!\n\nДля аниме «Магическая битва» вышла 12-я серия. Новая серия в озвучке «AniLibria» уже доступна — история продолжается!",
    });
    expect(buildEpisodeNotificationCopy({
      animeTitle: "Магическая битва",
      episodeNumber: 12,
    }).body).toBe("Для аниме «Магическая битва» вышла 12-я серия. Новая серия уже доступна — история продолжается!");
  });
});

describe("episode notification Queue", () => {
  it("validates and enqueues stable idempotency keys", async () => {
    expect(isEpisodeNotificationJob(validJob)).toBe(true);
    expect(isEpisodeNotificationJob({ ...validJob, notificationId: "episode-123-8" })).toBe(false);
    let sent: unknown;
    let contentType: string | undefined;
    await enqueueEpisodeNotification({
      YUME_WEB_TASKS: { async send(message, options) { sent = message; contentType = options?.contentType; } },
    }, "123", 7, "Тестовое аниме");
    expect(sent).toEqual(validJob);
    expect(contentType).toBe("json");
    await enqueueEpisodeNotification({ YUME_WEB_TASKS: { async send(message) { sent = message; } } }, "123", 8, "Тестовое аниме", undefined, "voice-a", "Озвучка A");
    expect(sent).toMatchObject({ notificationId: "episode-123-voice-a-8", translationId: "voice-a", translationTitle: "Озвучка A" });
  });

  it("filters fanout by selected voice-over and per-user baseline", async () => {
    const { database, statements } = createDatabase();
    let acknowledged = false;
    await handleEpisodeNotificationQueue({ messages: [{ body: { type:"episode_notification_fanout", notificationId:"episode-123-a-7", animeId:"123", episodeNumber:7, animeTitle:"Anime", translationId:"a", translationTitle:"Voice A" }, ack(){acknowledged=true}, retry(){} }] }, { YUME_DB: database });
    expect(acknowledged).toBe(true);
    expect(statements.some(sql => sql.includes("translation_id=?") && sql.includes("baseline_episode<?"))).toBe(true);
  });

  it("keeps legacy fanout limited to subscriptions without a selected voice-over", async () => {
    const { database, statements } = createDatabase();
    let acknowledged = false;
    await handleEpisodeNotificationQueue({
      messages: [{ body: validJob, ack() { acknowledged = true; }, retry() {} }],
    }, { YUME_DB: database });
    expect(acknowledged).toBe(true);
    expect(statements.some(sql => sql.includes("translation_id IS NULL") && sql.includes("baseline_episode<?"))).toBe(true);
  });

  it("acknowledges completed fanout after creating site notification targets", async () => {
    const { database, statements } = createDatabase();
    let acknowledged = false;
    let retried = false;
    await handleEpisodeNotificationQueue({
      messages: [{ body: validJob, ack() { acknowledged = true; }, retry() { retried = true; } }],
    }, { YUME_DB: database });
    expect(acknowledged).toBe(true);
    expect(retried).toBe(false);
    expect(statements.some(sql => sql.includes("INSERT INTO yume_notifications") && sql.includes("poster_url") && sql.includes("ON CONFLICT(id) DO UPDATE") && sql.includes("active) VALUES"))).toBe(true);
    expect(statements.some(sql => sql.includes("INSERT OR IGNORE INTO yume_notification_targets"))).toBe(true);
    expect(statements.some(sql => sql.includes("UPDATE yume_notifications SET active=1"))).toBe(true);
    expect(statements.some(sql => sql.includes("SELECT user_id FROM yume_anime_subscriptions"))).toBe(true);
  });

  it("marks episode deliveries blocked when the Telegram bot is inactive", async () => {
    const { database, statements } = createDatabase();
    let acknowledged = false;
    let retried = false;
    await handleEpisodeNotificationQueue({
      messages: [{
        body: {
          type: "telegram_episode_delivery",
          notificationId: "episode-123-7",
          userId: "user-1",
          animeId: "123",
          episodeNumber: 7,
          animeTitle: "Тестовое аниме",
        },
        ack() { acknowledged = true; },
        retry() { retried = true; },
      }],
    }, {
      YUME_DB: database,
      TELEGRAM_BOT_TOKEN: "test-token",
    });
    expect(acknowledged).toBe(true);
    expect(retried).toBe(false);
    expect(statements.some(sql =>
      sql.includes("UPDATE yume_telegram_episode_deliveries SET status='blocked'") &&
      sql.includes("Telegram bot is inactive"),
    )).toBe(true);
  });

  it("retries failed D1 operations instead of acknowledging the queue message", async () => {
    const { database } = createDatabase({ failRun: true });
    let retryDelay: number | undefined;
    let acknowledged = false;
    await handleEpisodeNotificationQueue({
      messages: [{
        body: validJob,
        ack() { acknowledged = true; },
        retry(options) { retryDelay = options?.delaySeconds; },
      }],
    }, { YUME_DB: database });
    expect(acknowledged).toBe(false);
    expect(retryDelay).toBe(30);
  });
});
