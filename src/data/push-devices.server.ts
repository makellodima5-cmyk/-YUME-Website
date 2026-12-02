import { env as cloudflareEnv } from "cloudflare:workers";
import { isSameOriginRequest } from "@/lib/request-security";
import { encryptPushToken, hashPushToken } from "@/data/push-token-crypto.server";

type Environment = Record<string, unknown> & {
  YUME_DB?: unknown;
  YUME_AUTH_SESSION_SECRET?: string;
  YUME_PUSH_TOKEN_ENCRYPTION_KEY?: string;
};
type Statement = {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
};
type Database = { prepare(sql: string): Statement };

type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const SESSION_COOKIE = "__Host-yume-session";
const encoder = new TextEncoder();

function environment(): Environment {
  try {
    const native = cloudflareEnv as unknown as Environment;
    if (native && typeof native === "object" && (native.YUME_DB || native.YUME_AUTH_SESSION_SECRET)) return native;
  } catch {
    // Tests may inject an isolated Worker environment.
  }
  const injected = (globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__;
  return injected && typeof injected === "object" ? injected as Environment : {};
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function readSessionToken(request: Request): string | null {
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer ([A-Za-z0-9_-]{30,60})$/.exec(authorization);
  if (bearer) return bearer[1]!;
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === SESSION_COOKIE) return part.slice(index + 1).trim() || null;
  }
  return null;
}

async function sessionHash(token: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(token)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function authenticatedUserId(request: Request, db: Database, secret: string): Promise<string | null> {
  const token = readSessionToken(request);
  if (!token) return null;
  const row = await db.prepare(
    "SELECT user_id,expires_at FROM yume_sessions WHERE token_hash=?",
  ).bind(await sessionHash(token, secret)).first<{ user_id: string; expires_at: number }>();
  return row && row.expires_at > Date.now() ? row.user_id : null;
}

function validToken(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 32 || value.length > 4096) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return false;
  }
  return true;
}

export async function handlePushDevice(request: Request): Promise<Response> {
  if (request.method !== "POST" && request.method !== "DELETE") return json({ error: "method_not_allowed" }, 405);
  const authorization = request.headers.get("authorization") ?? "";
  const bearerRequest = /^Bearer [A-Za-z0-9_-]{30,60}$/.test(authorization);
  if (!bearerRequest && !isSameOriginRequest(request)) return json({ error: "cross_origin_request" }, 403);

  const env = environment();
  const db = env.YUME_DB as Database | undefined;
  const sessionSecret = typeof env.YUME_AUTH_SESSION_SECRET === "string" ? env.YUME_AUTH_SESSION_SECRET : "";
  const encryptionSecret = typeof env.YUME_PUSH_TOKEN_ENCRYPTION_KEY === "string" ? env.YUME_PUSH_TOKEN_ENCRYPTION_KEY : "";
  if (!db || typeof db.prepare !== "function" || sessionSecret.length < 32 || encryptionSecret.length < 32) {
    return json({ error: "push_registration_unavailable" }, 503);
  }

  try {
    const userId = await authenticatedUserId(request, db, sessionSecret);
    if (!userId) return json({ error: "unauthorized" }, 401);

    const raw = await request.text();
    if (raw.length > 8192) return json({ error: "request_too_large" }, 413);
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { return json({ error: "invalid_request" }, 400); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "invalid_request" }, 400);
    const token = (payload as { token?: unknown }).token;
    if (!validToken(token)) return json({ error: "invalid_push_token" }, 400);

    const tokenHash = await hashPushToken(token);
    if (request.method === "DELETE") {
      await db.prepare(
        "DELETE FROM yume_push_devices WHERE token_hash=? AND user_id=?",
      ).bind(tokenHash, userId).run();
      return json({ ok: true });
    }

    const platform = (payload as { platform?: unknown }).platform;
    if (platform !== undefined && platform !== "android") return json({ error: "unsupported_platform" }, 400);
    const encryptedToken = await encryptPushToken(token, encryptionSecret);
    await db.prepare(
      "INSERT INTO yume_push_devices(token_hash,user_id,token_ciphertext,platform,created_at,updated_at,last_seen_at,revoked_at) " +
      "VALUES(?,?,?,'android',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,NULL) " +
      "ON CONFLICT(token_hash) DO UPDATE SET user_id=excluded.user_id,token_ciphertext=excluded.token_ciphertext," +
      "platform='android',updated_at=CURRENT_TIMESTAMP,last_seen_at=CURRENT_TIMESTAMP,revoked_at=NULL",
    ).bind(tokenHash, userId, encryptedToken).run();
    return json({ ok: true });
  } catch (error) {
    console.error("[YUME][PUSH_DEVICE] Device registration failed.", error);
    return json({ error: "push_registration_failed" }, 503);
  }
}
