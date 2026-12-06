import { env as cloudflareEnv } from "cloudflare:workers";

type KVBinding = { get(key: string, type?: "text"): Promise<string | null>; put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> };
type RuntimeEnv = { YUME_PROVIDER_CACHE?: KVBinding };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const ALLOWED_PROVIDER_HOSTS = new Set(["api.cdnlibs.org", "api.remanga.org", "api.mangadex.org", "api.comick.dev"]);
const localCache = new Map<string, { value: unknown; expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();
const localCooldown = new Map<string, number>();
function environment(): RuntimeEnv { try { return cloudflareEnv as unknown as RuntimeEnv; } catch { return ((globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__ ?? {}) as RuntimeEnv; } }
function trimCache(): void { while (localCache.size > 300) { const oldest = localCache.keys().next().value; if (oldest === undefined) break; localCache.delete(oldest); } }
async function digest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function retryAfterSeconds(response: Response, fallback: number): number {
  const value = response.headers.get("Retry-After");
  if (!value) return fallback;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(10, Math.min(180, Math.ceil(seconds)));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(10, Math.min(180, Math.ceil((date - Date.now()) / 1000))) : fallback;
}
async function setCooldown(host: string, seconds: number): Promise<void> {
  const until = Date.now() + seconds * 1000;
  localCooldown.set(host, until);
  try { await environment().YUME_PROVIDER_CACHE?.put("manga-provider-cooldown:v1:" + host, String(until), { expirationTtl: seconds }); } catch { /* Local fallback remains active. */ }
}
async function cooldownUntil(host: string): Promise<number> {
  const local = localCooldown.get(host) ?? 0;
  if (local > Date.now()) return local;
  try {
    const value = await environment().YUME_PROVIDER_CACHE?.get("manga-provider-cooldown:v1:" + host);
    const parsed = Number(value ?? 0);
    if (Number.isFinite(parsed) && parsed > Date.now()) { localCooldown.set(host, parsed); return parsed; }
  } catch { /* Cache outages must not block source access. */ }
  return 0;
}
async function readJson(response: Response, maxBytes: number): Promise<unknown> {
  if (!response.body) throw new Error("Источник вернул пустой ответ.");
  const length = Number(response.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(length) && length > maxBytes) { await response.body.cancel().catch(() => undefined); throw new Error("Ответ источника превышает допустимый размер."); }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let total = 0, raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel().catch(() => undefined); throw new Error("Ответ источника превышает допустимый размер."); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
  try { return JSON.parse(raw) as unknown; } catch { throw new Error("Источник вернул некорректный JSON."); }
}
export async function getMangaProviderJson(url: string, headers: Record<string, string> = {}, options: { ttlSeconds?: number; maxBytes?: number } = {}): Promise<unknown> {
  const parsedUrl = new URL(url), host = parsedUrl.hostname.toLowerCase();
  if (parsedUrl.protocol !== "https:" || !ALLOWED_PROVIDER_HOSTS.has(host)) throw new Error("Недопустимый адрес источника манги.");
  const requestHeaders = Object.entries(headers).sort(([a], [b]) => a.localeCompare(b));
  const key = "manga-provider-json:v1:" + await digest(url + "|" + JSON.stringify(requestHeaders));
  const now = Date.now(), cached = localCache.get(key);
  if (cached && cached.expiresAt > now) return cached.value;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const task = (async () => {
    const ttlSeconds = Math.max(30, Math.min(3600, options.ttlSeconds ?? 300));
    const maxBytes = options.maxBytes ?? 2_500_000, kv = environment().YUME_PROVIDER_CACHE;
    if (kv) {
      try {
        const stored = await kv.get(key);
        if (stored) {
          const value = JSON.parse(stored) as unknown;
          localCache.set(key, { value, expiresAt: Date.now() + Math.min(ttlSeconds, 300) * 1000 });
          trimCache();
          return value;
        }
      } catch { /* Fall through to origin. */ }
    }
    const blockedUntil = await cooldownUntil(host);
    if (blockedUntil > Date.now()) throw new Error("Источник временно ограничил запросы. Повтори через " + Math.ceil((blockedUntil - Date.now()) / 1000) + " сек.");
    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (manga catalogue)", ...headers }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(12000) });
      if (response.status === 403 || response.status === 429) {
        const seconds = retryAfterSeconds(response, response.status === 403 ? 90 : 45);
        await response.body?.cancel().catch(() => undefined);
        await setCooldown(host, seconds);
        throw new Error("Источник временно ограничил запросы (HTTP " + response.status + "). Повтори позже.");
      }
      if (response.status >= 500 && attempt === 0) {
        await response.body?.cancel().catch(() => undefined);
        await new Promise(resolve => setTimeout(resolve, 250));
        continue;
      }
      break;
    }
    if (!response || !response.ok || response.status >= 300) {
      const status = response?.status ?? 502;
      await response?.body?.cancel().catch(() => undefined);
      throw new Error("HTTP " + status);
    }
    const value = await readJson(response, maxBytes), serialized = JSON.stringify(value);
    localCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    trimCache();
    if (kv && serialized.length <= 1_000_000) {
      try { await kv.put(key, serialized, { expirationTtl: ttlSeconds }); } catch { /* Local cache remains useful. */ }
    }
    return value;
  })();
  inFlight.set(key, task);
  try { return await task; } finally { if (inFlight.get(key) === task) inFlight.delete(key); }
}
