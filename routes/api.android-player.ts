import { createFileRoute } from "@tanstack/react-router";
import { handleAndroidPlayerRequest } from "@/data/android-player.server";

export const Route = createFileRoute("/api/android-player")({
  server: {
    handlers: {
      GET: ({ request }) => handleAndroidPlayerRequest(request),
    },
  },
});
