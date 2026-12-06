import { createFileRoute } from "@tanstack/react-router";
import { handleAdminMangaImport } from "@/data/admin-manga-import.server";

export const Route = createFileRoute("/api/admin/manga-import")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminMangaImport(request),
      POST: ({ request }) => handleAdminMangaImport(request),
    },
  },
});
