import type { View } from "@/components/yume/Header";

export type RoutableSectionView = Exclude<View, "history" | "login" | "register">;
export type AppSectionPath = "/" | "/catalog" | "/my" | "/news" | "/profile";

export function getAppSectionPath(view: RoutableSectionView): AppSectionPath {
  if (view === "catalog" || view === "collections") return "/catalog";
  if (view === "my" || view === "favorites" || view === "watchlist" || view === "tracked-titles" || view === "notifications") return "/my";
  if (view === "news") return "/news";
  if (view === "profile" || view === "admin" || view === "privacy" || view === "privacy-policy" || view === "rules" || view === "rights") return "/profile";
  return "/";
}

export function getAppSectionQuery(view: RoutableSectionView): View | undefined {
  return view === "home" || view === "catalog" || view === "my" || view === "news" || view === "profile"
    ? undefined
    : view;
}

/**
 * A collection card updates local intent before TanStack Router finishes
 * committing both the destination path and search params. Keep the current
 * section while that navigation is in flight instead of briefly syncing to
 * the generic Catalog path.
 */
export function shouldDeferCollectionNavigationSync(
  pendingCollectionId: string | null,
  pathname: string,
  section: string | undefined,
  collectionId: string | undefined,
): boolean {
  if (pendingCollectionId === null) return false;
  return pathname !== "/catalog" || section !== "collections" || collectionId !== pendingCollectionId;
}
