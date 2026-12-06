import { createFileRoute } from "@tanstack/react-router";
import { handleMangaRatings } from "@/data/manga-ratings.server";
export const Route = createFileRoute("/api/manga-ratings")({ server: { handlers: { GET: ({ request }) => handleMangaRatings(request), POST: ({ request }) => handleMangaRatings(request) } } });
