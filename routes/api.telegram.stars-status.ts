import { env as cloudflareEnv } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";
import { validateTelegramInitData } from "@/data/telegram-init-data";
import { getAuthenticatedYumeUserId } from "@/data/telegram-auth.server";

type Env = { TELEGRAM_BOT_TOKEN?: string; YUME_DB?: unknown };
type DonationRow = { telegram_user_id: string; status: "pending" | "pre_checkout" | "paid" | "failed" };
type Db = { prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } } };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const BEARER_PATTERN = /^Bearer [A-Za-z0-9_-]{30,60}$/;

function environment(): Env {
  try {
    const native = cloudflareEnv as unknown as Env;
    if (native && typeof native === "object") return native;
  } catch { /* tests may inject an isolated environment */ }
  const injected = (globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__;
  return injected && typeof injected === "object" ? injected as Env : {};
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff", Vary: "Origin" },
  });
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

function sameOriginOrBearer(request: Request): boolean {
  return BEARER_PATTERN.test(request.headers.get("authorization") ?? "") || sameOrigin(request);
}

async function resolveTelegramUserId(request: Request, db: Db, initData: string, botToken: string): Promise<string | null> {
  if (initData) {
    if (!botToken) return null;
    const validation = await validateTelegramInitData(initData, botToken);
    return validation.ok ? String(validation.user.id) : null;
  }
  if (!BEARER_PATTERN.test(request.headers.get("authorization") ?? "")) return null;
  const accountId = await getAuthenticatedYumeUserId(request);
  if (!accountId) return null;
  const user = await db.prepare("SELECT telegram_user_id FROM yume_users WHERE id = ?")
    .bind(accountId).first<{ telegram_user_id: string }>();
  return user?.telegram_user_id?.trim() || null;
}

export async function handleTelegramStarsStatus(request: Request): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  if (!sameOriginOrBearer(request)) return json({ error: "cross_origin_request" }, 403);
  const payload = new URL(request.url).searchParams.get("payload") ?? "";
  if (!/^yubera_support:[0-9a-f-]{36}$/i.test(payload)) return json({ error: "invalid_payload" }, 400);

  const initData = request.headers.get("X-Telegram-Init-Data") ?? "";
  const env = environment();
  const botToken = typeof env.TELEGRAM_BOT_TOKEN === "string" ? env.TELEGRAM_BOT_TOKEN.trim() : "";
  const db = env.YUME_DB && typeof env.YUME_DB === "object" ? env.YUME_DB as Db : null;
  if (!db) return json({ error: "payments_not_configured" }, 503);
  const telegramUserId = await resolveTelegramUserId(request, db, initData, botToken);
  if (!telegramUserId) return json({ error: initData ? "telegram_auth_expired" : "authentication_required" }, 401);

  try {
    const row = await db.prepare("SELECT telegram_user_id, status FROM yume_stars_donations WHERE payload = ?")
      .bind(payload).first<DonationRow>();
    if (!row || row.telegram_user_id !== telegramUserId) return json({ error: "payment_not_found" }, 404);
    return json({ status: row.status });
  } catch (error) {
    console.error("[YUBERA][STARS] Could not read payment status.", error);
    return json({ error: "payment_status_unavailable" }, 503);
  }
}

export const Route = createFileRoute("/api/telegram/stars-status")({
  server: { handlers: { GET: ({ request }) => handleTelegramStarsStatus(request) } },
});
