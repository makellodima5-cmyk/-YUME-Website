const SHIKIMORI_IMAGE_HOSTS = new Set(["shikimori.io", "shikimori.one"]);
const KITSU_IMAGE_HOSTS = new Set(["media.kitsu.app", "media.kitsu.io", "static.hummingbird.me"]);
const SHIKIMORI_IMAGE_PATH_PATTERN = /^\/(?:system|uploads)\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+\.(?:avif|gif|jpe?g|png|webp)$/i;
const KITSU_IMAGE_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~-]+\/)*cover_images\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+\.(?:avif|gif|jpe?g|png|webp)$/i;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_KITSU_IMAGE_BYTES = 16 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/avif", "image/gif", "image/jpeg", "image/png", "image/webp"]);

function parseAllowedSource(value: string | null | undefined, allowedHosts: Set<string>, imagePathPattern: RegExp): URL | null {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" || !allowedHosts.has(url.hostname.toLowerCase()) ||
      (url.port && url.port !== "443") || url.username || url.password || url.search || url.hash ||
      !imagePathPattern.test(url.pathname) || /%(?:2f|5c)/i.test(url.pathname) ||
      url.pathname.split("/").some(segment => segment === "." || segment === "..")
    ) return null;
    return url;
  } catch {
    return null;
  }
}
function parseShikimoriSource(value: string | null | undefined): URL | null {
  return parseAllowedSource(value, SHIKIMORI_IMAGE_HOSTS, SHIKIMORI_IMAGE_PATH_PATTERN);
}
function parseKitsuSource(value: string | null | undefined): URL | null {
  return parseAllowedSource(value, KITSU_IMAGE_HOSTS, KITSU_IMAGE_PATH_PATTERN);
}
export type ShikimoriImagePair = { originalUrl: string; previewUrl: string };
export function toSameOriginShikimoriScreenshot(value: ShikimoriImagePair): ShikimoriImagePair | null {
  const rewrite = (input: string): string | undefined => {
    try {
      const source = new URL(input);
      if (source.protocol !== "https:" || !SHIKIMORI_IMAGE_HOSTS.has(source.hostname.toLowerCase())) return undefined;
      return toSameOriginShikimoriImage(source);
    } catch {
      return undefined;
    }
  };
  const originalUrl = rewrite(value.originalUrl);
  const previewUrl = rewrite(value.previewUrl);
  return originalUrl && previewUrl ? { ...value, originalUrl, previewUrl } : null;
}
export function toSameOriginShikimoriImage(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let source: URL;
  try { source = new URL(value); } catch { return value; }
  if (!SHIKIMORI_IMAGE_HOSTS.has(source.hostname.toLowerCase())) return value;
  source.search = "";
  source.hash = "";
  const url = parseShikimoriSource(source.toString());
  if (!url) return undefined;
  return `/api/media/shikimori?src=${encodeURIComponent(url.origin + url.pathname)}`;
}
export function toSameOriginKitsuImage(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let source: URL;
  try { source = new URL(value); } catch { return value; }
  if (!KITSU_IMAGE_HOSTS.has(source.hostname.toLowerCase())) return value;
  source.search = "";
  source.hash = "";
  const url = parseKitsuSource(source.toString());
  if (!url) return undefined;
  return `/api/media/kitsu?src=${encodeURIComponent(url.origin + url.pathname)}`;
}
async function serveValidatedImage(url: URL | null, maxImageBytes = MAX_IMAGE_BYTES): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
  if (!url) return new Response("Invalid image source.", { status: 400, headers });
  let upstream: Response;
  try {
    upstream = await fetch(url.toString(), {
      method: "GET", redirect: "manual",
      headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif" },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return new Response("Image unavailable.", { status: 502, headers });
  }
  if (upstream.status !== 200 || upstream.headers.has("Location")) {
    await upstream.body?.cancel().catch(() => undefined);
    return new Response("Image unavailable.", { status: 502, headers });
  }
  const contentType = (upstream.headers.get("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase();
  const contentLength = Number(upstream.headers.get("Content-Length") ?? "0");
  if (!ALLOWED_IMAGE_TYPES.has(contentType) || contentLength > maxImageBytes) {
    await upstream.body?.cancel().catch(() => undefined);
    return new Response("Unsupported image.", { status: 502, headers });
  }
  const reader = upstream.body?.getReader();
  if (!reader) return new Response("Image unavailable.", { status: 502, headers });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxImageBytes) {
        await reader.cancel().catch(() => undefined);
        return new Response("Image too large.", { status: 502, headers });
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return new Response("Image unavailable.", { status: 502, headers });
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": contentType, "Content-Length": String(total),
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
export async function handleShikimoriImageProxy(source: string | null): Promise<Response> {
  return serveValidatedImage(parseShikimoriSource(source));
}
export async function handleKitsuImageProxy(source: string | null): Promise<Response> {
  return serveValidatedImage(parseKitsuSource(source), MAX_KITSU_IMAGE_BYTES);
}
