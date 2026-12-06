import { normalizeNotificationTarget } from "@/lib/request-security";
import { decryptPushToken } from "@/data/push-token-crypto.server";

type Statement = {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
type Database = { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown[]> };
type PushQueueProducer = {
  send(message: AdminPushJob, options?: { contentType?: "json" }): Promise<void>;
};
type Environment = Record<string, unknown> & {
  YUME_DB?: unknown;
  YUME_ANDROID_PUSH_TASKS?: PushQueueProducer;
  YUME_PUSH_TOKEN_ENCRYPTION_KEY?: string;
  FCM_SERVICE_ACCOUNT_JSON?: string;
};
type QueueMessage = { body: unknown; ack(): void; retry(options?: { delaySeconds?: number }): void };
type QueueBatch = { messages: QueueMessage[] };
type FanoutJob = { type: "admin_notification_push_fanout"; notificationId: string };
type DeliveryJob = { type: "admin_notification_push_delivery"; notificationId: string; tokenHash: string };
export type AdminPushJob = FanoutJob | DeliveryJob;

const PAGE_SIZE = 100;
const RETRY_SECONDS = 30;
const LEASE_SECONDS = 90;
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

let cachedAccessToken: { token: string; expiresAt: number; projectId: string } | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function database(env: Environment): Database {
  if (!env.YUME_DB || typeof env.YUME_DB !== "object") throw new Error("YUME_DB binding is unavailable");
  return env.YUME_DB as Database;
}
function isQueueProducer(value: unknown): value is PushQueueProducer {
  return isRecord(value) && typeof value.send === "function";
}
export function isAdminPushNotificationJob(value: unknown): value is AdminPushJob {
  if (!isRecord(value) || typeof value.notificationId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(value.notificationId)) return false;
  if (value.type === "admin_notification_push_fanout") return true;
  return value.type === "admin_notification_push_delivery" &&
    typeof value.tokenHash === "string" && /^[a-f0-9]{64}$/.test(value.tokenHash);
}
export async function enqueueAdminPushNotification(env: Environment, notificationId: string): Promise<void> {
  if (!isQueueProducer(env.YUME_ANDROID_PUSH_TASKS)) throw new Error("YUME_ANDROID_PUSH_TASKS Queue binding is unavailable");
  await env.YUME_ANDROID_PUSH_TASKS.send({ type: "admin_notification_push_fanout", notificationId }, { contentType: "json" });
}

function toBase64Url(value: string | Uint8Array): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
function serviceAccount(env: Environment): { projectId: string; clientEmail: string; privateKey: string } {
  const raw = typeof env.FCM_SERVICE_ACCOUNT_JSON === "string" ? env.FCM_SERVICE_ACCOUNT_JSON : "";
  if (!raw) throw new Error("FCM_SERVICE_ACCOUNT_JSON is not configured on the Queue Worker");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("FCM_SERVICE_ACCOUNT_JSON is invalid JSON"); }
  if (!isRecord(value) || typeof value.project_id !== "string" ||
      typeof value.client_email !== "string" || typeof value.private_key !== "string") {
    throw new Error("FCM service account JSON is missing project_id, client_email or private_key");
  }
  if (!/^[a-z0-9-]{3,128}$/.test(value.project_id) || !value.client_email.includes("@") ||
      !value.private_key.includes("BEGIN PRIVATE KEY")) {
    throw new Error("FCM service account credentials are invalid");
  }
  return { projectId: value.project_id, clientEmail: value.client_email, privateKey: value.private_key };
}

async function fcmAccessToken(env: Environment): Promise<{ token: string; projectId: string }> {
  const account = serviceAccount(env);
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.projectId === account.projectId && cachedAccessToken.expiresAt > now + 60) {
    return { token: cachedAccessToken.token, projectId: account.projectId };
  }
  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = toBase64Url(JSON.stringify({
    iss: account.clientEmail,
    scope: FCM_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claims;
  const pem = account.privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    fromBase64(pem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const assertion = unsigned + "." + toBase64Url(signature);
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || typeof payload.access_token !== "string") {
    throw new Error("Google OAuth token request failed: " + (payload.error ?? response.status));
  }
  const expiresIn = Number.isFinite(payload.expires_in) ? Number(payload.expires_in) : 3600;
  cachedAccessToken = { token: payload.access_token, projectId: account.projectId, expiresAt: now + expiresIn };
  return { token: payload.access_token, projectId: account.projectId };
}

export async function dispatchPendingAdminPushNotifications(input: unknown): Promise<void> {
  const env = isRecord(input) ? input as Environment : {};
  if (!env.YUME_DB || !isQueueProducer(env.YUME_ANDROID_PUSH_TASKS)) return;
  const db = database(env);
  const queue = env.YUME_ANDROID_PUSH_TASKS;
  try {
    const outbox = await db.prepare(
      "SELECT notification_id FROM yume_push_admin_outbox " +
      "WHERE status='pending' OR (status='queued' AND updated_at < datetime('now','-10 minutes')) " +
      "ORDER BY created_at LIMIT 50",
    ).all<{ notification_id: string }>();
    for (const row of outbox.results) {
      await queue.send({ type: "admin_notification_push_fanout", notificationId: row.notification_id }, { contentType: "json" });
      await db.prepare(
        "UPDATE yume_push_admin_outbox SET status='queued',updated_at=CURRENT_TIMESTAMP,last_error=NULL WHERE notification_id=? AND status<>'done'",
      ).bind(row.notification_id).run();
    }

    const deliveries = await db.prepare(
      "SELECT notification_id,token_hash FROM yume_push_notification_deliveries " +
      "WHERE (status='pending' AND updated_at < datetime('now','-10 minutes')) " +
      "OR (status='sending' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?) " +
      "ORDER BY updated_at LIMIT 100",
    ).bind(Math.floor(Date.now() / 1000)).all<{ notification_id: string; token_hash: string }>();
    for (const delivery of deliveries.results) {
      await queue.send({
        type: "admin_notification_push_delivery",
        notificationId: delivery.notification_id,
        tokenHash: delivery.token_hash,
      }, { contentType: "json" });
      await db.prepare(
        "UPDATE yume_push_notification_deliveries SET updated_at=CURRENT_TIMESTAMP " +
        "WHERE notification_id=? AND token_hash=? AND status IN ('pending','sending')",
      ).bind(delivery.notification_id, delivery.token_hash).run();
    }
  } catch (error) {
    // The website can be deployed before the owner applies migration 0016.
    // Missing push tables must never break the existing Telegram/in-app pipeline.
    console.error("[YUME][ANDROID_PUSH] Recovery skipped; push migration may not be applied.", error);
  }
}

async function processFanout(db: Database, env: Environment, job: FanoutJob): Promise<void> {
  const notice = await db.prepare(
    "SELECT id FROM yume_notifications WHERE id=? AND active=1",
  ).bind(job.notificationId).first<{ id: string }>();
  if (!notice) {
    await db.prepare("UPDATE yume_push_admin_outbox SET status='done',updated_at=CURRENT_TIMESTAMP WHERE notification_id=?")
      .bind(job.notificationId).run();
    return;
  }
  const queue = env.YUME_ANDROID_PUSH_TASKS;
  if (!isQueueProducer(queue)) throw new Error("YUME_ANDROID_PUSH_TASKS Queue binding is unavailable");
  let cursor = "";
  for (;;) {
    const page = await db.prepare(
      "SELECT d.token_hash FROM yume_notification_targets t " +
      "JOIN yume_push_devices d ON d.user_id=t.user_id " +
      "WHERE t.notification_id=? AND d.platform='android' AND d.revoked_at IS NULL AND d.token_hash>? " +
      "ORDER BY d.token_hash LIMIT ?",
    ).bind(job.notificationId, cursor, PAGE_SIZE).all<{ token_hash: string }>();
    if (page.results.length === 0) break;
    await db.batch(page.results.map((row) => db.prepare(
      "INSERT OR IGNORE INTO yume_push_notification_deliveries(notification_id,token_hash) VALUES(?,?)",
    ).bind(job.notificationId, row.token_hash)));
    for (const row of page.results) {
      await queue.send({
        type: "admin_notification_push_delivery",
        notificationId: job.notificationId,
        tokenHash: row.token_hash,
      }, { contentType: "json" });
    }
    cursor = page.results[page.results.length - 1]!.token_hash;
    if (page.results.length < PAGE_SIZE) break;
  }
  await db.prepare(
    "UPDATE yume_push_admin_outbox SET status='done',updated_at=CURRENT_TIMESTAMP,last_error=NULL WHERE notification_id=?",
  ).bind(job.notificationId).run();
}

async function processDelivery(db: Database, env: Environment, job: DeliveryJob): Promise<void> {
  const row = await db.prepare(
    "SELECT d.status,p.token_ciphertext,p.revoked_at,n.title,n.body,n.target_url " +
    "FROM yume_push_notification_deliveries d " +
    "LEFT JOIN yume_push_devices p ON p.token_hash=d.token_hash " +
    "JOIN yume_notifications n ON n.id=d.notification_id " +
    "WHERE d.notification_id=? AND d.token_hash=?",
  ).bind(job.notificationId, job.tokenHash).first<{
    status: string; token_ciphertext: string | null; revoked_at: string | null;
    title: string; body: string; target_url: string | null;
  }>();
  if (!row || row.status === "sent" || row.status === "invalid" || row.status === "blocked") return;
  if (!row.token_ciphertext || row.revoked_at) {
    await db.prepare(
      "UPDATE yume_push_notification_deliveries SET status='blocked',lease_expires_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE notification_id=? AND token_hash=?",
    ).bind(job.notificationId, job.tokenHash).run();
    return;
  }
  const now = Math.floor(Date.now() / 1000);
  const lease = await db.prepare(
    "UPDATE yume_push_notification_deliveries SET status='sending',attempts=attempts+1,lease_expires_at=?,updated_at=CURRENT_TIMESTAMP " +
    "WHERE notification_id=? AND token_hash=? AND status IN ('pending','sending') AND (lease_expires_at IS NULL OR lease_expires_at<?)",
  ).bind(now + LEASE_SECONDS, job.notificationId, job.tokenHash, now).run();
  if (Number(lease.meta?.changes ?? 0) !== 1) return;

  try {
    const secret = typeof env.YUME_PUSH_TOKEN_ENCRYPTION_KEY === "string" ? env.YUME_PUSH_TOKEN_ENCRYPTION_KEY : "";
    if (secret.length < 32) throw new Error("YUME_PUSH_TOKEN_ENCRYPTION_KEY is unavailable for token decryption");
    const token = await decryptPushToken(row.token_ciphertext, secret);
    const auth = await fcmAccessToken(env);
    const targetUrl = normalizeNotificationTarget(row.target_url) ?? "";
    const response = await fetch(
      "https://fcm.googleapis.com/v1/projects/" + auth.projectId + "/messages:send",
      {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + auth.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token,
            data: {
              title: row.title.slice(0, 120),
              body: row.body.slice(0, 1400),
              targetUrl: targetUrl.slice(0, 1000),
              notificationId: job.notificationId,
            },
            android: { priority: "HIGH", ttl: "86400s" },
          },
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
    const payload = await response.json().catch(() => ({})) as {
      name?: string;
      error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> };
    };
    const fcmStatus = payload.error?.status ?? "";
    const unregistered = response.status === 404 || fcmStatus === "UNREGISTERED" ||
      payload.error?.details?.some((detail) => detail.errorCode === "UNREGISTERED") === true;
    if (unregistered) {
      await db.batch([
        db.prepare("UPDATE yume_push_devices SET revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE token_hash=?")
          .bind(job.tokenHash),
        db.prepare("UPDATE yume_push_notification_deliveries SET status='invalid',lease_expires_at=NULL,last_error='FCM token is unregistered',updated_at=CURRENT_TIMESTAMP WHERE notification_id=? AND token_hash=?")
          .bind(job.notificationId, job.tokenHash),
      ]);
      return;
    }
    if (!response.ok || typeof payload.name !== "string") {
      throw new Error("FCM delivery failed: " + (payload.error?.message ?? fcmStatus ?? response.status));
    }
    await db.prepare(
      "UPDATE yume_push_notification_deliveries SET status='sent',sent_at=CURRENT_TIMESTAMP,lease_expires_at=NULL,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE notification_id=? AND token_hash=?",
    ).bind(job.notificationId, job.tokenHash).run();
  } catch (error) {
    await db.prepare(
      "UPDATE yume_push_notification_deliveries SET status='pending',lease_expires_at=NULL,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE notification_id=? AND token_hash=?",
    ).bind(String(error).slice(0, 500), job.notificationId, job.tokenHash).run();
    throw error;
  }
}

export async function handleAdminPushNotificationQueue(batch: QueueBatch, input: unknown): Promise<void> {
  const env = isRecord(input) ? input as Environment : {};
  const db = database(env);
  for (const message of batch.messages) {
    try {
      if (!isAdminPushNotificationJob(message.body)) {
        console.error("[YUME][ANDROID_PUSH] Discarding invalid push Queue message");
        message.ack();
        continue;
      }
      if (message.body.type === "admin_notification_push_fanout") {
        await processFanout(db, env, message.body);
      } else {
        await processDelivery(db, env, message.body);
      }
      message.ack();
    } catch (error) {
      console.error("[YUME][ANDROID_PUSH] Queue job failed; message will retry.", error);
      message.retry({ delaySeconds: RETRY_SECONDS });
    }
  }
}
