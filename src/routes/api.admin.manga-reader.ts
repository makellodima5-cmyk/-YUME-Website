import { createFileRoute } from "@tanstack/react-router";
import { handleAdminMangaReader } from "@/data/admin-manga-reader.server";

export const Route = createFileRoute("/api/admin/manga-reader")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminMangaReader(request),
    },
  },
});
