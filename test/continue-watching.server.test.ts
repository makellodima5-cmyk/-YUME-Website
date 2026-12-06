import { afterEach, describe, expect, it } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { handleContinueWatching } from "@/data/telegram-auth.server";

const SESSION_SECRET = "test-session-secret-with-at-least-32-characters";
const SESSION_TOKEN = "continue-watching-test-session-token-123456";

type StatementRecord = { sql: string; values: unknown[] };

class ContinueWatchingStatement {
  private values: unknown[] = [];
  constructor(private readonly db: ContinueWatchingDatabase, private readonly sql: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    if (this.sql.includes("FROM yume_sessions s JOIN yume_users u")) {
      return { user_id: "user-continue-test", expires_at: Date.now() + 60_000 } as T;
    }
    return null;
  }
  async run() {
    this.db.executed.push({ sql: this.sql, values: this.values });
    return { meta: { changes: 1 } };
  }
  async all<T = Record<string, unknown>>() {
    this.db.executed.push({ sql: this.sql, values: this.values });
    return { results: [] as T[] };
  }
}
class ContinueWatchingDatabase {
  executed: StatementRecord[] = [];
  prepare(sql: string) { return new ContinueWatchingStatement(this, sql); }
  async batch(_statements: unknown[]) { return []; }
}
function configureDatabase(db: ContinueWatchingDatabase) {
  Object.assign(cloudflareEnv, { YUME_DB: db, YUME_AUTH_SESSION_SECRET: SESSION_SECRET });
}
afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).YUME_DB;
  delete (cloudflareEnv as Record<string, unknown>).YUME_AUTH_SESSION_SECRET;
});

describe("Continue Watching legacy history recovery", () => {
  it("backfills confirmed unfinished episode progress before reading the account list", async () => {
    const db = new ContinueWatchingDatabase();
    configureDatabase(db);
    const response = await handleContinueWatching(new Request("https://yume.test/api/continue-watching", {
      method: "GET",
      headers: { Cookie: "__Host-yume-session=" + SESSION_TOKEN },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: true, items: [] });
    const backfill = db.executed.find(entry => entry.sql.includes("INSERT INTO yume_continue_watching"));
    expect(backfill).toBeDefined();
    expect(backfill?.values).toEqual(["user-continue-test"]);
    expect(backfill?.sql).toContain("FROM yume_view_history");
    expect(backfill?.sql).toContain("ROW_NUMBER() OVER");
    expect(backfill?.sql).toContain("history.history_rank = 1");
    expect(backfill?.sql).toContain("NOT EXISTS");
    expect(backfill?.sql).toContain("position_millis >= 5000");
    expect(backfill?.sql).toContain("duration_millis * 0.95 THEN 1 ELSE 0 END");
    expect(backfill?.sql).toContain("'translationId', ''");
    expect(backfill?.sql).toContain("ON CONFLICT(user_id, anime_id) DO UPDATE");
    expect(backfill?.sql).toContain("json_extract(yume_continue_watching.payload_json");
    expect(db.executed.findIndex(entry => entry.sql.includes("INSERT INTO yume_continue_watching")))
      .toBeLessThan(db.executed.findIndex(entry => entry.sql.includes("SELECT anime_id AS animeId")));
  });
});
