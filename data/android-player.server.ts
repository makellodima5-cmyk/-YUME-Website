const KODIK_HOSTS = [
  "kodik.info",
  "kodik.biz",
  "kodik.cc",
  "kodik.online",
  "kodikplayer.com",
  "kodikres.com",
] as const;

const trustedHostsJson = JSON.stringify(KODIK_HOSTS);

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function normalizeAndroidPlayerUrl(raw: string | null): string | null {
  if (!raw || raw.length > 4096) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const trusted = KODIK_HOSTS.some((domain) => host === domain || host.endsWith("." + domain));
  if (
    !trusted ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port !== "" && url.port !== "443")
  ) return null;
  return url.toString();
}

export function renderAndroidPlayerDocument(playerUrl: string): string {
  const safeUrl = escapeHtmlAttribute(playerUrl);
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="origin">
<title>Yubera player</title>
<style>
html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}
iframe{display:block;width:100%;height:100%;border:0}
#fallback{display:none;position:absolute;inset:0;box-sizing:border-box;padding:24px;background:#000;color:#fff;font:16px sans-serif;text-align:center;align-content:center}
</style>
</head>
<body>
<iframe id="kodik" src="${safeUrl}" title="Kodik video player"
 allow="autoplay; fullscreen; encrypted-media; picture-in-picture; gyroscope; accelerometer"
 allowfullscreen referrerpolicy="origin"></iframe>
<div id="fallback">Не удалось загрузить видеоплеер. Проверьте соединение и попробуйте перезагрузить.</div>
<script>
window.__yuberaKodikFrameStatus = "loading";
window.__yuberaKodikPlayback = {time:0,duration:0,ended:false,forceSave:false,started:false};
const frame = document.getElementById("kodik");
const fallback = document.getElementById("fallback");
const trustedHosts = ${trustedHostsJson};
function trustedOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" &&
      (url.port === "" || url.port === "443") &&
      trustedHosts.some((host) => url.hostname === host || url.hostname.endsWith("." + host));
  } catch (_) { return false; }
}
frame.addEventListener("load", () => {
  window.__yuberaKodikFrameStatus = "loaded";
  fallback.style.display = "none";
});
frame.addEventListener("error", () => {
  window.__yuberaKodikFrameStatus = "error";
  fallback.style.display = "block";
});
setTimeout(() => {
  if (window.__yuberaKodikFrameStatus === "loading") {
    window.__yuberaKodikFrameStatus = "timeout";
    fallback.style.display = "block";
  }
}, 25000);
window.addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow || !trustedOrigin(event.origin)) return;
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.key !== "string") return;
  const value = data.value;
  switch (data.key) {
    case "kodik_player_time_update":
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        window.__yuberaKodikPlayback.time = value;
        window.__yuberaKodikPlayback.forceSave = false;
      }
      break;
    case "kodik_player_duration_update":
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) window.__yuberaKodikPlayback.duration = value;
      break;
    case "kodik_player_seek":
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        window.__yuberaKodikPlayback.time = value;
        window.__yuberaKodikPlayback.forceSave = true;
      }
      break;
    case "kodik_player_pause": window.__yuberaKodikPlayback.forceSave = true; break;
    case "kodik_player_video_started":
      window.__yuberaKodikPlayback.started = true;
      window.__yuberaKodikPlayback.ended = false;
      window.__yuberaKodikPlayback.forceSave = false;
      break;
    case "kodik_player_video_ended":
      window.__yuberaKodikPlayback.started = true;
      window.__yuberaKodikPlayback.ended = true;
      window.__yuberaKodikPlayback.forceSave = true;
      if (window.__yuberaKodikPlayback.duration > 0) window.__yuberaKodikPlayback.time = window.__yuberaKodikPlayback.duration;
      break;
  }
});
</script>
</body>
</html>`;
}

export function renderAndroidYoutubeDocument(videoId: string, origin: string): string {
  const src = "https://www.youtube-nocookie.com/embed/" + videoId +
    "?playsinline=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(origin);
  const safeSrc = escapeHtmlAttribute(src);
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="origin">
<title>Yubera trailer</title>
<style>
html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}
iframe{display:block;width:100%;height:100%;border:0}
#fallback{display:none;position:absolute;inset:0;box-sizing:border-box;padding:24px;background:#000;color:#fff;font:16px sans-serif;text-align:center;align-content:center}
</style>
</head>
<body>
<iframe id="youtube" src="${safeSrc}" title="YouTube trailer"
 allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
 allowfullscreen referrerpolicy="origin"></iframe>
<div id="fallback">Не удалось загрузить трейлер. Проверьте соединение и попробуйте позже.</div>
<script>
window.__yuberaYoutubeFrameStatus = "loading";
const frame = document.getElementById("youtube");
const fallback = document.getElementById("fallback");
frame.addEventListener("load", () => {
  window.__yuberaYoutubeFrameStatus = "loaded";
  fallback.style.display = "none";
});
frame.addEventListener("error", () => {
  window.__yuberaYoutubeFrameStatus = "error";
  fallback.style.display = "block";
});
setTimeout(() => {
  if (window.__yuberaYoutubeFrameStatus === "loading") {
    window.__yuberaYoutubeFrameStatus = "timeout";
    fallback.style.display = "block";
  }
}, 25000);
</script>
</body>
</html>`;
}

export function handleAndroidPlayerRequest(request: Request): Response {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const url = new URL(request.url);
  const youtubeId = url.searchParams.get("youtubeId");
  if (youtubeId !== null) {
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) return new Response("Invalid YouTube video ID", { status: 400 });
    return new Response(renderAndroidYoutubeDocument(youtubeId, url.origin), {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; frame-src https:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; media-src https: blob:; connect-src https: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const playerUrl = normalizeAndroidPlayerUrl(url.searchParams.get("url"));
  if (!playerUrl) return new Response("Invalid player URL", { status: 400 });
  return new Response(renderAndroidPlayerDocument(playerUrl), {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; frame-src https:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; media-src https: blob:; connect-src https: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
