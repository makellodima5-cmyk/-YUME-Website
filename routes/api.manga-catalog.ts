import { createFileRoute } from "@tanstack/react-router";
import { handleAdminMangaImport } from "@/data/admin-manga-import.server";

export const Route = createFileRoute("/api/manga-catalog")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminMangaImport(request, true),
    },
  },
});
