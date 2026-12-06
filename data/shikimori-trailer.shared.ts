const UPSTREAM_TIMEOUT_MS = 8000;

type ShikimoriVideo = { url?: string | null; player_url?: string | null; hosting?: string | null; kind?: string | null; name?: string | null };

function youtubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim().startsWith("//") ? "https:" + value.trim() : value.trim());
    const host = url.hostname.toLowerCase().startsWith("www.") ? url.hostname.toLowerCase().slice(4) : url.hostname.toLowerCase();
    let id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    else if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      if (url.pathname === "/watch") id = url.searchParams.get("v") ?? "";
      else {
        const segments = url.pathname.split("/").filter(Boolean);
        if (["embed", "shorts", "live", "v"].includes(segments[0] ?? "")) id = segments[1] ?? "";
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

export function trailerEmbedUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim().startsWith("//") ? "https:" + value.trim() : value.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const youtubeId = youtubeVideoId(url.toString());
    if (youtubeId) return "https://www.youtube-nocookie.com/embed/" + youtubeId + "?rel=0";
    if (host === "rutube.ru" || host === "m.rutube.ru") {
      const match = /\/(?:video|play\/embed)\/([a-f0-9]+)/i.exec(url.pathname);
      const id = match ? match[1] : null;
      return id ? "https://rutube.ru/play/embed/" + id : null;
    }
    if (["vk.com", "vkvideo.ru", "vk.ru"].includes(host) && (url.pathname.includes("video_ext.php") || url.pathname.startsWith("/video"))) return url.toString();
    if (host === "player.vimeo.com" && /^\/video\/\d+/.test(url.pathname)) return url.toString();
    return null;
  } catch { return null; }
}

export async function fetchLinkedAnimeTrailer(animeId: number): Promise<string | null> {
  try {
    const response = await fetch("https://shikimori.io/api/animes/" + animeId + "/videos", {
      headers: { Accept: "application/json", "User-Agent": "YUBERA/1.0 (+https://yubera.app)" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const videos = await response.json() as ShikimoriVideo[];
    if (!Array.isArray(videos)) return null;
    const trailer = videos.find((video) => {
      const kind = (video.kind ?? "").toLowerCase();
      const name = (video.name ?? "").toLowerCase();
      return ["pv", "trailer", "teaser"].includes(kind)
        || ["pv", "trailer", "teaser"].some((label) => name.includes(label));
    });
    return trailerEmbedUrl(trailer?.player_url || trailer?.url);
  } catch { return null; }
}

