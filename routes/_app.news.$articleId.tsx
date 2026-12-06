import { createFileRoute } from "@tanstack/react-router";
import { canonicalUrl } from "@/data/seo";
import { getAppRouteLoaderDeps, loadAppRouteData } from "./_app";
export const Route = createFileRoute("/_app/news/$articleId")({ staleTime: 5 * 60 * 1000, loaderDeps: ({ search }) => getAppRouteLoaderDeps(search), loader: ({ deps }) => loadAppRouteData(deps, "news"), head: ({ params }) => { const canonical = canonicalUrl(`/news/${params.articleId}`); return { meta: [{ property: "og:url", content: canonical }], links: [{ rel: "canonical", href: canonical }] }; }, component: () => null });
