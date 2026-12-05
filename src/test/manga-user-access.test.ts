import { afterEach, describe, expect, it, vi } from "vitest";
import { env as cloudflareEnv } from "cloudflare:workers";
import { handleMangaProgress } from "@/data/manga-progress.server";
import { handleMangaRatings } from "@/data/manga-ratings.server";

vi.mock("@/data/manga-catalog.server", () => ({
  readMangaCatalogState: vi.fn(async () => ({
    schemaVersion: 1,
    revision: 1,
    updatedAt: "2026-12-05T00:00:00.000Z",
    items: [{ id: "mangalib:7965" }],
  })),
}));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => "allowed") }));
vi.mock("@/lib/request-security", () => ({ isSameOriginRequest: vi.fn(() => true) }));

const SESSION_SECRET = "manga-user-session-secret-with-more-than-32-characters";
const SESSION_TOKEN = "manga-session-token-12345678901234567890";

class MangaStatement {
  private values: unknown[] = [];
  constructor(private readonly sql: string, private readonly executed: string[], private readonly bindings: Array<{ sql: string; values: unknown[] }>) {}
  bind(...values: unknown[]) { this.values = values; this.bindings.push({ sql: this.sql, values }); return this; }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    if (this.sql.includes("FROM yume_sessions s JOIN yume_users u")) {
      return { user_id: "ordinary-user", expires_at: Date.now() + 60_000 } as T;
    }
    if (this.sql.includes("FROM yume_manga_rating_summary")) {
      return { rating_sum: 8, vote_count: 1, my_rating: 8 } as T;
    }
    return null;
  }
  async all<T = Record<string, unknown>>() {
    this.executed.push(this.sql);
    return { results: [] as T[], meta: { rows_read: 0, rows_written: 0 } };
  }
  async run() {
    this.executed.push(this.sql);
    return { meta: { changes: 1 } };
  }
}

class MangaDatabase {
  executed: string[] = [];
  bindings: Array<{ sql: string; values: unknown[] }> = [];
  prepare(sql: string) { return new MangaStatement(sql, this.executed, this.bindings); }
}

function configure(db: MangaDatabase) {
  Object.assign(cloudflareEnv, {
    YUME_DB: db,
    YUME_AUTH_SESSION_SECRET: SESSION_SECRET,
    KODIK_RATE_LIMITER: {},
  });
}
function request(path: string, method: "GET" | "POST" = "GET", body?: unknown) {
  return new Request("https://yubera.test" + path, {
    method,
    headers: {
      Cookie: "__Host-yume-session=" + SESSION_TOKEN,
      Origin: "https://yubera.test",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

afterEach(() => {
  delete (cloudflareEnv as Record<string, unknown>).YUME_DB;
  delete (cloudflareEnv as Record<string, unknown>).YUME_AUTH_SESSION_SECRET;
  delete (cloudflareEnv as Record<string, unknown>).KODIK_RATE_LIMITER;
  vi.clearAllMocks();
});

describe("manga user-owned data authorization", () => {
  it("allows an ordinary Telegram session to read its own progress without admin identity", async () => {
    const db = new MangaDatabase();
    configure(db);
    const response = await handleMangaProgress(request("/api/manga-progress?mangaId=mangalib%3A7965"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ progress: null });
  });

  it("allows an ordinary Telegram session to save progress for the authenticated account", async () => {
    const db = new MangaDatabase();
    configure(db);
    const response = await handleMangaProgress(request("/api/manga-progress", "POST", {
      mangaId: "mangalib:7965",
      chapterId: "branch:1:",
      chapterIndex: 1,
      pageIndex: 4,
      scrollY: 0,
      userId: "attacker-controlled-user",
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ saved: true });
    expect(db.executed.some((sql) => sql.includes("INSERT INTO yume_manga_reading_progress") && sql.includes("ON CONFLICT(manga_id,user_id)"))).toBe(true);
    expect(db.bindings.some((entry) => entry.sql.includes("INSERT INTO yume_manga_reading_progress") && entry.values.includes("ordinary-user") && !entry.values.includes("attacker-controlled-user"))).toBe(true);
  });

  it("allows public aggregate reads and returns the signed-in user's own rating", async () => {
    const db = new MangaDatabase();
    configure(db);
    const response = await handleMangaRatings(request("/api/manga-ratings?ids=mangalib%3A7965"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ authenticated: true, items: [] });
  });

  it("allows an ordinary Telegram session to create or update its own rating", async () => {
    const db = new MangaDatabase();
    configure(db);
    const response = await handleMangaRatings(request("/api/manga-ratings", "POST", {
      mangaId: "mangalib:7965",
      rating: 8,
      userId: "attacker-controlled-user",
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: "mangalib:7965", myRating: 8 });
    expect(db.executed.some((sql) => sql.includes("INSERT INTO yume_manga_ratings") && sql.includes("ON CONFLICT(manga_id,user_id)"))).toBe(true);
    expect(db.bindings.some((entry) => entry.sql.includes("INSERT INTO yume_manga_ratings") && entry.values.includes("ordinary-user") && !entry.values.includes("attacker-controlled-user"))).toBe(true);
  });
});
