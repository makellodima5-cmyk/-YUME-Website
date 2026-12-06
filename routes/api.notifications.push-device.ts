import { createFileRoute } from "@tanstack/react-router";
import { handlePushDevice } from "@/data/push-devices.server";

export const Route = createFileRoute("/api/notifications/push-device")({
  server: {
    handlers: {
      POST: ({ request }) => handlePushDevice(request),
      DELETE: ({ request }) => handlePushDevice(request),
    },
  },
});
