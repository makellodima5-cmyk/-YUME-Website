import { createFileRoute } from "@tanstack/react-router";
import { canonicalUrl } from "@/data/seo";
import { getAppRouteLoaderDeps, loadAppRouteData } from "./_app";
export const Route = createFileRoute("/_app/")({ staleTime: 5 * 60 * 1000, loaderDeps: ({ search }) => getAppRouteLoaderDeps(search), loader: ({ deps }) => loadAppRouteData(deps, "home"), head: () => ({ meta: [{ property: "og:url", content: canonicalUrl("/") }], links: [{ rel: "canonical", href: canonicalUrl("/") }] }), component: () => null });
