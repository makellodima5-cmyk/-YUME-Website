import { createFileRoute } from "@tanstack/react-router";
import { handleContinueWatching } from "@/data/telegram-auth.server";

export const Route = createFileRoute("/api/continue-watching")({
  server: {
    handlers: {
      GET: ({ request }) => handleContinueWatching(request),
      POST: ({ request }) => handleContinueWatching(request),
    },
  },
});
