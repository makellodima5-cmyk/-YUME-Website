import { createFileRoute } from "@tanstack/react-router";
import { handleMangaProgress } from "@/data/manga-progress.server";
export const Route = createFileRoute("/api/manga-progress")({
 server:{handlers:{GET:({request})=>handleMangaProgress(request),POST:({request})=>handleMangaProgress(request)}},
});
