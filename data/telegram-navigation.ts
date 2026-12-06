/**
 * Shared Telegram BackButton visibility policy for route-level and local screens.
 * The root route owns the actual BackButton click handler; local screens can
 * temporarily claim the back action without replacing the global handler.
 */
export function isTelegramHomeRoute(pathname: string, searchStr = ""): boolean {
  const search = new URLSearchParams(searchStr.startsWith("?") ? searchStr.slice(1) : searchStr);
  const section = search.get("section");
  return pathname === "/" && (!section || section === "home");
}

export function shouldShowTelegramBackButton(
  pathname: string,
  searchStr = "",
  hasLocalBackAction = false,
): boolean {
  return hasLocalBackAction || !isTelegramHomeRoute(pathname, searchStr);
}
