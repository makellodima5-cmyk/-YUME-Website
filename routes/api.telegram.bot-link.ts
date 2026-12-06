import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

type TelegramGetMeResponse = {
  ok?: boolean;
  result?: { username?: string };
};

let cachedBotUrl: { url: string; expiresAt: number } | null = null;

async function getTelegramBotLink(): Promise<Response> {
  if (cachedBotUrl && cachedBotUrl.expiresAt > Date.now()) {
    return Response.json({ url: cachedBotUrl.url }, {
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  }

  const token = (env as unknown as { TELEGRAM_BOT_TOKEN?: string }).TELEGRAM_BOT_TOKEN;
  if (!token) {
    return Response.json({ error: "Telegram bot is not configured." }, { status: 503 });
  }

  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/getMe", {
      signal: AbortSignal.timeout(5000),
    });
    const payload = await response.json().catch(() => null) as TelegramGetMeResponse | null;
    const username = payload?.ok === true ? payload.result?.username : undefined;
    if (!response.ok || !username || !/^[A-Za-z0-9_]{5,32}$/.test(username)) {
      return Response.json({ error: "Telegram bot link is unavailable." }, { status: 503 });
    }

    const url = "https://t.me/" + username + "?start=support";
    cachedBotUrl = { url, expiresAt: Date.now() + 60 * 60 * 1000 };
    return Response.json({ url }, {
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  } catch {
    return Response.json({ error: "Telegram bot link is temporarily unavailable." }, { status: 503 });
  }
}

export const Route = createFileRoute("/api/telegram/bot-link")({
  server: {
    handlers: {
      GET: () => getTelegramBotLink(),
    },
  },
});
