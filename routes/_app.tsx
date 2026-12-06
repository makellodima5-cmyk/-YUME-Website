import { createFileRoute, redirect, useNavigate, useRouter, useRouterState, Outlet } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownWideNarrow, Search, SlidersHorizontal, ChevronDown, ChevronRight, X, UserRound, ShieldCheck, Play, CircleCheck, Download, Database, Settings, History, Bell, CheckCheck, Sparkles, Home, LayoutGrid, Bookmark, Newspaper, ArrowLeft, Layers, Film, BookOpen } from "lucide-react";
import { COLLECTIONS, normalizeAnimeAgeRating, type Anime } from "@/data/anime";
import { getShikimoriCatalog, getShikimoriAnimes } from "@/data/shikimori";
import { getExactReleaseDate, isNewRelease, isUpcomingAnnouncement } from "@/data/anime-sections";
import { Header, type View } from "@/components/yume/Header";
import { getAppSectionPath, getAppSectionQuery, shouldDeferCollectionNavigationSync } from "@/data/section-routes";
import { shouldShowTelegramBackButton } from "@/data/telegram-navigation";
import { HomeExperience } from "@/components/yume/HomeExperience";
import { RandomAnimeScreen } from "@/components/yume/RandomAnimeScreen";
import { SupportPage } from "@/components/yume/SupportPage";
import { YuberaPlusAdminPanel } from "@/components/yume/YuberaPlusAdminPanel";
import { CatalogPosterRefreshPanel } from "@/components/yume/CatalogPosterRefreshPanel";
import { MangaImportAdminPanel } from "@/components/yume/MangaImportAdminPanel";
import { MangaCatalog } from "@/components/yume/MangaCatalog";
import { AuthPage } from "@/components/yume/AuthPage";
import { CollectionsGrid, Grid, SectionBanner } from "@/components/yume/Sections";
import { CatalogFilters, EMPTY_CATALOG_FILTERS, type CatalogFiltersValue } from "@/components/yume/CatalogFilters";
import { Profile } from "@/components/yume/Profile";
import { MyHub } from "@/components/yume/MyHub";
import { TrackedTitlesPage } from "@/components/yume/TrackedTitlesPage";
import { News } from "@/components/yume/News";
import { useYumePreferences, displayGenre, type TranslationKey } from "@/data/preferences";
import { filterAndSortCatalog, getCatalogPageCount, getCollectionAnime, matchesCollectionGenres, paginateCatalog } from "@/data/catalog-utils";
import {
  CATALOG_RETURN_STORAGE_KEY,
  CATALOG_SCROLL_RESTORE_STORAGE_KEY,
  parseCatalogReturnState,
  serializeCatalogReturnState,
  validateCatalogSearch,
} from "@/data/catalog-search";
const homeSocialImage = "/images/yubera/yubera_banner.webp";
import { absoluteImageUrl, canonicalUrl } from "@/data/seo";
import { getTelegramWebApp, telegramHapticImpact } from "@/lib/telegram-mini-app";
import { canReturnToAnimeOrigin, clearAnimeNavigationOrigin, markAnimeNavigationOrigin } from "@/data/anime-navigation";
import { setProfileStorageAuthenticated, syncTelegramLibrary } from "@/data/profile-storage";
import { USER_NOTIFICATIONS } from "@/data/notifications.shared";
import { runAdminTrailerUpdate, type AdminTrailerStats } from "@/data/admin-trailer-update";
import { hasAdminSession } from "@/lib/admin-access";
import { normalizeNotificationTarget } from "@/lib/request-security";
import "@/admin-panel.css";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const NOTIFICATION_STORAGE_KEY = "yume-user-notifications-read-v1";
const NOTIFICATION_DISMISSED_STORAGE_KEY = "yume-user-notifications-dismissed-v1";

function readLocalNotificationIds(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(NOTIFICATION_STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string =>
      typeof id === "string" && USER_NOTIFICATIONS.some((item) => item.id === id),
    ) : [];
  } catch {
    return [];
  }
}

function readLocalDismissedNotificationIds(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(NOTIFICATION_DISMISSED_STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string =>
      typeof id === "string" && USER_NOTIFICATIONS.some((item) => item.id === id),
    ) : [];
  } catch {
    return [];
  }
}

function saveLocalDismissedNotificationIds(ids: string[]): boolean {
  try {
    window.localStorage.setItem(NOTIFICATION_DISMISSED_STORAGE_KEY, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

function saveLocalNotificationIds(ids: string[]): boolean {
  try {
    window.localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

type MetadataCatalogStats = { total:number; incomplete:number; complete:number; announced:number; missingTrailer:number; hasTrailer:number; savedScreenshotUrls:number; screenshotDone:number; screenshotRetry:number; screenshotFailed:number };

const validateSupportSearch = (search: Record<string, unknown>) => ({
  ...validateCatalogSearch(search),
  targetLevel: typeof search.targetLevel === "string" && /^[1-5]$/.test(search.targetLevel) ? search.targetLevel : undefined,
  targetStars: typeof search.targetStars === "string" && /^\d{1,6}$/.test(search.targetStars) ? search.targetStars : undefined,
});

export function getAppRouteLoaderDeps(search: ReturnType<typeof validateSupportSearch>) {
    // Catalog search, filters, sorting and pagination are handled in the browser.
    // Keep those URL changes out of loader dependencies so they do not re-read R2
    // or re-run the full-catalog server pipeline on every interaction.
    const usesSharedCatalog = !search.section || search.section === "home" || search.section === "catalog" || search.section === "collections";
    return {
      section: usesSharedCatalog ? "catalog-data" : search.section,
      collection: undefined,
      q: usesSharedCatalog ? undefined : search.q,
      page: usesSharedCatalog ? undefined : search.page,
      sort: usesSharedCatalog ? undefined : search.sort,
      genres: usesSharedCatalog ? undefined : search.genres,
      status: usesSharedCatalog ? undefined : search.status,
      from: usesSharedCatalog ? undefined : search.from,
      to: usesSharedCatalog ? undefined : search.to,
      rating: usesSharedCatalog ? undefined : search.rating,
      kind: usesSharedCatalog ? undefined : search.kind,
      age: usesSharedCatalog ? undefined : search.age,
      lang: usesSharedCatalog ? undefined : search.lang,
      targetLevel: search.targetLevel,
      targetStars: search.targetStars,
    };
}

export async function loadAppRouteData(deps: ReturnType<typeof getAppRouteLoaderDeps>, routeSection?: string) {
  const section = deps.section === "catalog-data" && routeSection ? routeSection : deps.section;
    if (section === "history") {
      throw redirect({ to: "/history" });
    }
    // Personal screens do not need the entire catalogue. Avoid an unnecessary R2 read
    // every time a user opens Favorites, Watch Later, History, Profile or News.
    // This also prevents a transient catalogue-store failure from breaking navigation
    // into account-owned lists.
    const catalogueIndependentSections = new Set(["admin", "my", "profile", "favorites", "watchlist", "history", "tracked-titles", "notifications", "privacy", "privacy-policy", "rules", "rights", "news", "support"]);
    if (section && catalogueIndependentSections.has(section)) {
      return {
        catalogMode: "paged",
        anime: [],
        popular: [],
        sectionFeeds: { airing: [], newReleases: [], announcements: [] },
        catalogTotal: 0,
        catalogPage: 1,
        catalogFacets: null,
        apiError: null,
        catalogProgress: { status: "ready" as const, imported: 0, target: 0 },
      };
    }

    let catalog: Awaited<ReturnType<typeof getShikimoriCatalog>>;
    try {
      catalog = await getShikimoriCatalog({ data: {} });
    } catch (error) {
      console.error("[YUBERA] Catalogue loader failed:", error);
      return {
        catalogMode: "paged", anime: [], popular: [],
        sectionFeeds: { airing: [], newReleases: [], announcements: [] },
        catalogTotal: 0, catalogPage: 1, catalogFacets: null,
        apiError: "Каталог временно недоступен. Попробуйте загрузить его ещё раз.",
        catalogProgress: { status: "partial" as const, imported: 0, target: null },
      };
    }
    if (section === "catalog-data" || section === "home" || section === "catalog" || section === "collections") {
      // Home, Catalog and curated collections share one catalogue snapshot.
      // Collection switching and pagination are derived client-side, avoiding
      // another full catalogue read and preventing stale titles/counters flashing.
      return {
        catalogMode: "full",
        anime: catalog.items,
        popular: [],
        sectionFeeds: null,
        catalogTotal: catalog.items.length,
        catalogPage: 1,
        catalogFacets: null,
        apiError: catalog.error,
        catalogProgress: catalog.progress,
      };
    }

    const refreshedItems = catalog.items;
    // Keep the catalogue as the single serialized source of truth. Sending
    // several overlapping, fully-sorted copies of the same catalogue through
    // the server-function payload costs CPU and memory on every cold request.
    // The UI derives these views once with useMemo from the catalogue itself.
    return {
      anime: refreshedItems,
      popular: [],
      sectionFeeds: null,
      apiError: catalog.error,
      catalogProgress: catalog.progress,
      catalogMode: "full", catalogTotal: refreshedItems.length, catalogPage: 1, catalogFacets: null,
    };
}

export type AppRouteData = Awaited<ReturnType<typeof loadAppRouteData>>;
const EMPTY_APP_ROUTE_DATA: AppRouteData = { catalogMode: "paged", anime: [], popular: [], sectionFeeds: { airing: [], newReleases: [], announcements: [] }, catalogTotal: 0, catalogPage: 1, catalogFacets: null, apiError: null, catalogProgress: { status: "ready", imported: 0, target: 0 } };
export const Route = createFileRoute("/_app")({ staleTime: 5 * 60 * 1000, head: ({ search }) => { const image = absoluteImageUrl(homeSocialImage); const privateSections = new Set(["admin", "my", "profile", "favorites", "watchlist", "history", "tracked-titles", "notifications", "privacy"]); const noindex = Boolean(search.section && privateSections.has(search.section)); return { meta: [{ title: "Yubera — смотри аниме онлайн" }, { name: "description", content: "Yubera — каталог аниме с рейтингами, новинками и тематическими подборками." }, { property: "og:title", content: "Yubera — больше чем аниме" }, { property: "og:description", content: "Открой свой мир в Yubera: популярное, новинки и подборки." }, { property: "og:type", content: "website" }, ...(image ? [{ property: "og:image", content: image }, { name: "twitter:image", content: image }] : []), { name: "twitter:card", content: "summary_large_image" }, ...(noindex ? [{ name: "robots", content: "noindex, nofollow" }] : [])] }; }, validateSearch: validateSupportSearch, component: Index });


function SeeAll({ onClick }: { onClick: () => void }) {
  const { t } = useYumePreferences();
  return (
    <button onClick={onClick} className="flex items-center text-sm text-muted-foreground hover:text-primary">
      {t("footer.seeAll")} <ChevronRight className="h-4 w-4" />
    </button>
  );
}

function CatalogSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="animate-pulse">
          <div className="aspect-[2/3] rounded-xl bg-white/5" />
          <div className="mt-3 h-3 w-3/4 rounded bg-white/5" />
          <div className="mt-2 h-3 w-1/2 rounded bg-white/5" />
        </div>
      ))}
    </div>
  );
}

function PageNavigation({
  page,
  totalPages,
  onPageChange,
  ariaLabel,
  previousLabel,
  nextLabel,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  ariaLabel: string;
  previousLabel: string;
  nextLabel: string;
}) {
  if (totalPages <= 1) return null;

  const changePage = (nextPage: number) => {
    onPageChange(nextPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const visiblePages = Array.from({ length: totalPages }, (_, index) => index + 1)
    .filter((candidate) => candidate === 1 || candidate === totalPages || Math.abs(candidate - page) <= 1)
    .reduce<(number | "ellipsis")[]>((pages, candidate, index, visible) => {
      if (index > 0 && candidate - visible[index - 1]! > 1) pages.push("ellipsis");
      pages.push(candidate);
      return pages;
    }, []);

  return (
    <nav aria-label={ariaLabel} className="mt-8 flex flex-wrap items-center justify-center gap-1.5">
      <button type="button" disabled={page === 1} onClick={() => changePage(Math.max(1, page - 1))} className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35">{previousLabel}</button>
      {visiblePages.map((candidate, index) => candidate === "ellipsis"
        ? <span key={"ellipsis-" + index} className="px-1 text-muted-foreground">…</span>
        : <button key={candidate} type="button" aria-current={page === candidate ? "page" : undefined} onClick={() => changePage(candidate)} className={"h-9 min-w-9 rounded-lg border px-3 text-sm transition " + (page === candidate ? "border-primary/70 bg-primary/20 text-foreground" : "border-border hover:bg-accent")}>{candidate}</button>)}
      <button type="button" disabled={page === totalPages} onClick={() => changePage(Math.min(totalPages, page + 1))} className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35">{nextLabel}</button>
    </nav>
  );
}
function Index() {
  const { t, language } = useYumePreferences();
  const navigate = useNavigate();
  const routeLocation = useRouterState({ select: (state) => state.location });
  const routeData = useRouterState({ select: (state) => [...state.matches].reverse().find((match) => { const data = match.loaderData; return Boolean(data && typeof data === "object" && "catalogMode" in data); })?.loaderData as AppRouteData | undefined }) ?? EMPTY_APP_ROUTE_DATA;
  const pathSection: View = routeLocation.pathname === "/catalog" ? "catalog" : routeLocation.pathname === "/my" ? "my" : routeLocation.pathname === "/news" || routeLocation.pathname.startsWith("/news/") ? "news" : routeLocation.pathname === "/profile" ? "profile" : "home";
  useEffect(() => {
    const metadata = language === "en"
      ? {
          title: "Yubera — watch anime online",
          description: "Yubera — an anime catalog with themed collections and top-rated titles.",
          ogTitle: "Yubera — more than anime",
          ogDescription: "Discover your world in Yubera: popular anime, new releases and collections.",
        }
      : {
          title: "Yubera — смотри аниме онлайн",
          description: "Yubera — каталог аниме, тематические подборки и рейтинг лучших тайтлов.",
          ogTitle: "Yubera — больше чем аниме",
          ogDescription: "Открой свой мир в Yubera: популярное, новинки и подборки.",
        };
    document.title = metadata.title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", metadata.description);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", metadata.ogTitle);
    document.querySelector('meta[property="og:description"]')?.setAttribute("content", metadata.ogDescription);
  }, [language]);
  const { section: searchSection, collection: urlCollection, q: urlQuery, page: urlPage, sort: urlSort, genres: urlGenres, status: urlStatus, from: urlFrom, to: urlTo, rating: urlRating, kind: urlKind, age: urlAge, lang: urlLang, targetLevel, targetStars } = Route.useSearch();
  const section = searchSection ?? pathSection;
  const articleId = routeLocation.pathname.startsWith("/news/") ? routeLocation.pathname.slice("/news/".length) : undefined;
  const {
    anime: loadedAnime,
    popular: initialPopularAnime,
    sectionFeeds: initialSectionFeeds,
    apiError,
    catalogProgress: initialCatalogProgress, catalogMode, catalogTotal: initialCatalogTotal, catalogPage: loadedCatalogPage, catalogFacets,
  } = routeData;
  const [catalogAnime, setCatalogAnime] = useState<Anime[]>(loadedAnime);
  const [popularAnime, setPopularAnime] = useState<Anime[]>(initialPopularAnime);
  const [catalogProgress, setCatalogProgress] = useState(initialCatalogProgress);
  const [sectionFeeds, setSectionFeeds] = useState(initialSectionFeeds);
  const catalogAnimeRef = useRef(catalogAnime);
  const ANIME = catalogAnime;
  // Initialize view before effects that read it during server-side rendering.
  const [view, setViewRaw] = useState<View>(section ?? "home");
  const [randomAnime, setRandomAnime] = useState<Anime | null>(null);
  const [adminUserId, setAdminUserId] = useState<string | null>(null);
  const [newsDetailOpen, setNewsDetailOpen] = useState(false);
  const [catalogContentMode, setCatalogContentMode] = useState<"anime" | "manga">(() => { try { const saved = window.sessionStorage.getItem("yubera-catalog-content-mode"); window.sessionStorage.removeItem("yubera-catalog-content-mode"); return saved === "manga" ? "manga" : "anime"; } catch { return "anime"; } });
  useIsomorphicLayoutEffect(() => {
    if (section !== "catalog") return;
    try {
      if (window.sessionStorage.getItem("yubera-catalog-content-mode") === "manga") {
        window.sessionStorage.removeItem("yubera-catalog-content-mode");
        setCatalogContentMode("manga");
      }
    } catch { /* Optional navigation hint. */ }
  }, [routeLocation.pathname, section]);


  useEffect(() => {
    // Only a full catalogue loader result is authoritative. Personal sections
    // deliberately return an empty paged payload; adopting it during a section
    // transition used to erase the retained catalogue for one render.
    if (catalogMode !== "full") return;
    setCatalogAnime(loadedAnime);
    catalogAnimeRef.current = loadedAnime;
    setPopularAnime(initialPopularAnime);
    setSectionFeeds(initialSectionFeeds);
    setCatalogProgress(initialCatalogProgress);
  }, [loadedAnime, initialPopularAnime, initialSectionFeeds, initialCatalogProgress, catalogMode]);
  useEffect(() => { catalogAnimeRef.current = catalogAnime; }, [catalogAnime]);

  const [catalogLoadState, setCatalogLoadState] = useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);

  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(false);
  const [telegramDetectionComplete, setTelegramDetectionComplete] = useState(false);
  const [telegramConsentRequired, setTelegramConsentRequired] = useState(false);
  const [telegramConsentPending, setTelegramConsentPending] = useState(false);
  const [telegramConsentSubmitting, setTelegramConsentSubmitting] = useState(false);
  const [telegramAuthError, setTelegramAuthError] = useState("");
  const [telegramAuthReady, setTelegramAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPasswordConfirmed, setAdminPasswordConfirmed] = useState(false);
  const [adminPasswordRequired, setAdminPasswordRequired] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminPasswordBusy, setAdminPasswordBusy] = useState(false);
  const [adminPasswordError, setAdminPasswordError] = useState("");
  const [adminCheckComplete, setAdminCheckComplete] = useState(false);
  const [adminStats, setAdminStats] = useState<AdminTrailerStats | null>(null);
  const [adminRunning, setAdminRunning] = useState(false);
  const [adminMessage, setAdminMessage] = useState("");
  const [notificationDraftTitle, setNotificationDraftTitle] = useState("");
  const [notificationDraftBody, setNotificationDraftBody] = useState("");
  const [notificationDraftTarget, setNotificationDraftTarget] = useState("");
  const [notificationRecipientMode, setNotificationRecipientMode] = useState<"all" | "individual">("all");
  const [notificationUsernameQuery, setNotificationUsernameQuery] = useState("");
  const [notificationSearchBusy, setNotificationSearchBusy] = useState(false);
  const [notificationSearchResults, setNotificationSearchResults] = useState<Array<{id:string;username:string|null;displayName:string}>>([]);
  const [notificationSelectedRecipient, setNotificationSelectedRecipient] = useState<{id:string;username:string|null;displayName:string}|null>(null);
  const [notificationPublishBusy, setNotificationPublishBusy] = useState(false);
  const [notificationItems, setNotificationItems] = useState<Array<{id:string;publishedAt:string;title:{ru:string;en:string};description:{ru:string;en:string};targetUrl?:string|null;posterUrl?:string|null;dynamic?:boolean}>>([...USER_NOTIFICATIONS]);
  const [notificationReadIds, setNotificationReadIds] = useState<string[]>([]);
  const [notificationDismissedIds, setNotificationDismissedIds] = useState<string[]>([]);
  const notificationPointerStart = useRef<{ id: string; x: number; y: number; pointerId: number; startOffset: number } | null>(null);
  const [notificationSwipe, setNotificationSwipe] = useState<{ id: string; offset: number; dragging: boolean } | null>(null);
  const [expandedNotificationIds, setExpandedNotificationIds] = useState<string[]>([]);
  const [notificationStateLoaded, setNotificationStateLoaded] = useState(false);
  const [notificationRemoteAccount, setNotificationRemoteAccount] = useState(false);
  const [notificationActionBusy, setNotificationActionBusy] = useState(false);
  const [notificationActionMessage, setNotificationActionMessage] = useState("");
  const [adminImportTarget, setAdminImportTarget] = useState("50");
  const [adminImportStatusFilter, setAdminImportStatusFilter] = useState("");
  const [adminBulkBlock18Plus, setAdminBulkBlock18Plus] = useState(true);
  const [adminBulkFilterBusy, setAdminBulkFilterBusy] = useState(false);
  const [adminDeleteQuery, setAdminDeleteQuery] = useState("");
  const [adminDeleteResults, setAdminDeleteResults] = useState<Array<{id:string;title:string;englishTitle:string|null;originalTitle:string;year:number;posterUrl:string|null;genres:string[];ageRating:string|null}>>([]);
  const [adminDeleteSearchBusy, setAdminDeleteSearchBusy] = useState(false);
  const [adminDeleteBusy, setAdminDeleteBusy] = useState<string|null>(null);
  const [adminDeleteMessage, setAdminDeleteMessage] = useState("");
  const [adminImportRunning, setAdminImportRunning] = useState(false);
  const [adminImport, setAdminImport] = useState<{target:number;cursor:number;added:number;skipped:number;incomplete:number;errors:number;state:string;delayMs?:number;statusFilter?:string}>({target:0,cursor:1,added:0,skipped:0,incomplete:0,errors:0,state:"idle",statusFilter:""});
  const [adminImportMessage, setAdminImportMessage] = useState("");
  const [adminImportTitleQuery, setAdminImportTitleQuery] = useState("");
  const [adminTitleImportSource, setAdminTitleImportSource] = useState<"shikimori" | "kodik">("shikimori");
  const [adminTitleSearchResults, setAdminTitleSearchResults] = useState<Array<{id:string;title:string;englishTitle:string;originalTitle:string;year:number;kind:string|null;status:string;posterUrl:string|null;genres:string[];ageRating:string|null;alreadyInCatalog:boolean;kodikId?:string;shikimoriId?:string|null;worldArtId?:string|null}>>([]);
  const [adminTitleSearchBusy, setAdminTitleSearchBusy] = useState(false);
  const [adminTitleImportBusy, setAdminTitleImportBusy] = useState<string | null>(null);
  const [adminTitleSearchMessage, setAdminTitleSearchMessage] = useState("");
  const [metadataRefreshRunning, setMetadataRefreshRunning] = useState(false);
  const [sectionMetadataTarget, setSectionMetadataTarget] = useState<"ongoing" | "announcements">("ongoing");
  const [sectionMetadataBusy, setSectionMetadataBusy] = useState(false);
  const [metadataAutoBusy, setMetadataAutoBusy] = useState(false);
  const manualMetadataStopRef = useRef(false);
  const [metadataRefreshProgress, setMetadataRefreshProgress] = useState({ offset: 0, total: 0, updated: 0, screenshotsSaved: 0, bannersFound: 0, bannersMatched: 0, bannersSaved: 0, bannersAdded: 0, bannerErrors: 0, bannersStored: 0, phase: "metadata", metadataOffset: 0, screenshotOffset: 0, screenshotFailures: 0, screenshotRetries: 0 });
  const [metadataRefreshMessage, setMetadataRefreshMessage] = useState("");
  const [metadataCatalogStats, setMetadataCatalogStats] = useState<MetadataCatalogStats | null>(null);
  const [catalogQuality, setCatalogQuality] = useState<{id:string;title:string;year:number;missingYear:boolean;missingPoster:boolean;missingDescription:boolean;missingBanner:boolean}[]>([]);
  const [catalogQualityOffset, setCatalogQualityOffset] = useState(0);
  const [catalogQualityHasMore, setCatalogQualityHasMore] = useState(false);
  const [catalogQualitySummary, setCatalogQualitySummary] = useState({total:0,incomplete:0,missingYear:0,missingPoster:0,missingDescription:0,missingBanner:0});
  const [catalogFilter, setCatalogFilter] = useState<"all"|"year"|"poster"|"description"|"banner">("all");
  const [catalogSelected, setCatalogSelected] = useState<string[]>([]);
  const [catalogQualityBusy, setCatalogQualityBusy] = useState(false);
  const [adminAuditLog, setAdminAuditLog] = useState<{id:number;action:string;status:string;details:Record<string,unknown>;created_at:string}[]>([]);
  const [posterRefreshJobStatus, setPosterRefreshJobStatus] = useState("idle");
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [expandedAdminSections, setExpandedAdminSections] = useState({import:false,deletion:false,metadata:false,quality:false,maintenance:false,audit:false,trailers:false,notifications:false,sectionRefresh:false});
  useEffect(() => {
    const detectTelegramMiniApp = () => {
      setIsTelegramMiniApp(Boolean(getTelegramWebApp()?.initData));
      setTelegramDetectionComplete(true);
    };
    detectTelegramMiniApp();
    window.addEventListener("yume-telegram-webapp-ready", detectTelegramMiniApp);
    return () => window.removeEventListener("yume-telegram-webapp-ready", detectTelegramMiniApp);
  }, []);

  useEffect(() => {
    if (view !== "admin") return;
    setExpandedAdminSections({import:false,deletion:false,metadata:false,quality:false,maintenance:false,audit:false,trailers:false,notifications:false,sectionRefresh:false});
  }, [view]);

  useEffect(() => {
    if (!telegramDetectionComplete) return;
    if (isTelegramMiniApp && !telegramAuthReady && !telegramConsentRequired && !telegramAuthError) return;
    let cancelled = false;
    setNotificationStateLoaded(false);
    const loadNotificationState = async () => {
      try {
        const response = await fetch("/api/notifications", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Notification state unavailable");
        const payload = await response.json() as { authenticated?: boolean; readIds?: unknown; dismissedIds?: unknown; notifications?: unknown };
        if (cancelled) return;
        const ids = Array.isArray(payload.readIds)
          ? payload.readIds.filter((id): id is string => typeof id === "string")
          : [];
        if (payload.authenticated === true) {
          if (Array.isArray(payload.notifications)) setNotificationItems(payload.notifications.filter((item): item is {id:string;publishedAt:string;title:{ru:string;en:string};description:{ru:string;en:string};targetUrl?:string|null;posterUrl?:string|null;dynamic?:boolean} => Boolean(item && typeof item === "object" && typeof (item as {id?:unknown}).id === "string" && typeof (item as {title?:unknown}).title === "object" && typeof (item as {description?:unknown}).description === "object")));
          setNotificationReadIds(ids);
          setNotificationDismissedIds(Array.isArray(payload.dismissedIds) ? payload.dismissedIds.filter((id): id is string => typeof id === "string") : []);
          setNotificationRemoteAccount(true);
        } else {
          setNotificationItems([...USER_NOTIFICATIONS]);
          setNotificationReadIds([]);
          setNotificationDismissedIds([]);
          setNotificationRemoteAccount(false);
        }
        setNotificationStateLoaded(true);
      } catch {
        if (cancelled) return;
        setNotificationItems([...USER_NOTIFICATIONS]);
        setNotificationReadIds([]);
        setNotificationDismissedIds([]);
        setNotificationRemoteAccount(false);
        setNotificationStateLoaded(true);
      }
    };
    void loadNotificationState();
    return () => { cancelled = true; };
  }, [isTelegramMiniApp, telegramAuthReady, telegramDetectionComplete, telegramConsentRequired, telegramAuthError]);

  useEffect(() => {
    if (!telegramDetectionComplete) return;
    let cancelled = false;
    // Check an existing session only. Opening the Mini App as a guest must not create an account.
    fetch("/api/telegram/init-data", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({})) as {
          authenticated?: boolean;
          user?: { id?: string };
        };
        if (cancelled) return;
        if (!response.ok || result.authenticated !== true || !result.user?.id) {
          setTelegramAuthReady(false);
          setProfileStorageAuthenticated(false);
          setTelegramAuthError("");
          return;
        }
        try {
          await syncTelegramLibrary(result.user.id);
        } catch {
          if (cancelled) return;
          setTelegramAuthReady(false);
          setProfileStorageAuthenticated(false);
          setTelegramAuthError(language === "ru"
            ? "Не удалось загрузить данные аккаунта. Проверь соединение и войди заново."
            : "Could not load account data. Check the connection and sign in again.");
          return;
        }
        if (cancelled) return;
        setProfileStorageAuthenticated(true);
        setTelegramAuthError("");
        setTelegramConsentPending(false);
        setTelegramConsentRequired(false);
        setTelegramAuthReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setTelegramAuthReady(false);
          setProfileStorageAuthenticated(false);
          setTelegramAuthError("");
        }
      });
    return () => { cancelled = true; };
  }, [telegramDetectionComplete, language]);

  useEffect(() => {
    if (!telegramAuthReady || telegramConsentRequired || telegramConsentPending) {
      setIsAdmin(false);
      setAdminPasswordConfirmed(false);
      setAdminPasswordRequired(false);
      setAdminCheckComplete(false);
      return;
    }
    let cancelled = false;
    setAdminCheckComplete(false);
    setIsAdmin(false);
    setAdminPasswordConfirmed(false);
    setAdminPasswordRequired(false);
    setAdminPasswordError("");
    setAdminStats(null);
    fetch("/api/admin/password", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const gate = await response.json().catch(() => ({})) as { isAdmin?: boolean; confirmed?: boolean; error?: string };
        if (cancelled) return;
        if (gate.error === "admin_password_not_configured") {
          setAdminPasswordRequired(true);
          setAdminPasswordError(language === "ru"
            ? "Дополнительный пароль ещё не настроен. Добавь секрет пароля администратора в Cloudflare Workers."
            : "The extra password is not configured. Add the administrator password secret in Cloudflare Workers.");
          setAdminCheckComplete(true);
          return;
        }
        if (!response.ok || gate.isAdmin !== true) {
          setIsAdmin(false);
          setAdminCheckComplete(true);
          return;
        }
        // The Telegram administrator must be able to open the panel before
        // entering the additional Cloudflare-secret password. The password
        // challenge belongs inside the panel, not in the menu visibility gate.
        setIsAdmin(true);
        if (gate.confirmed !== true) {
          setAdminPasswordRequired(true);
          setAdminCheckComplete(true);
          return;
        }
        setAdminPasswordConfirmed(true);
        const trailerResponse = await fetch("/api/admin/trailers", { credentials: "same-origin", cache: "no-store" });
        const result = await trailerResponse.json().catch(() => ({})) as {
          isAdmin?: boolean; total?: number; pending?: number; checked?: number; found?: number;
          missing?: number; catalogTotal?: number; catalogWithTrailer?: number;
          auto?: {enabled?:boolean;running?:boolean;nextRunAt?:number|null;lastRunAt?:number|null;retryAt?:number|null;lastError?:string};
          error?: string;
        };
        if (cancelled) return;
        if (result.error === "admin_password_required") {
          setAdminPasswordRequired(true);
          setAdminCheckComplete(true);
          return;
        }
        if (result.isAdmin !== true) {
          setAdminCheckComplete(true);
          return;
        }
        setIsAdmin(true);
        if (!trailerResponse.ok) {
          setAdminStats(null);
          setAdminMessage(language === "ru"
            ? "Доступ администратора подтверждён, но каталог временно недоступен. Панель сохранена, состояние будет проверено повторно."
            : "Administrator access is confirmed, but the catalogue is temporarily unavailable. The panel remains available and status will be retried.");
          setAdminCheckComplete(true);
          return;
        }
        setAdminMessage("");
        if (result.auto) setTrailerAuto({enabled:result.auto.enabled===true,running:result.auto.running===true,nextRunAt:result.auto.nextRunAt ?? null,lastRunAt:result.auto.lastRunAt ?? null,retryAt:result.auto.retryAt ?? null,lastError:result.auto.lastError ?? ""});
        setAdminStats({
          total: Number(result.catalogTotal ?? 0),
          pending: Number(result.pending ?? 0),
          checked: Number(result.checked ?? 0),
          found: Number(result.catalogWithTrailer ?? 0),
          missing: Number(result.missing ?? 0),
        });
        setAdminCheckComplete(true);
      })
      .catch(() => {
        if (!cancelled) {
          setIsAdmin(false);
          setAdminStats(null);
          setAdminCheckComplete(true);
        }
      });
    return () => { cancelled = true; };
  }, [isTelegramMiniApp, telegramAuthReady, telegramConsentRequired, telegramConsentPending]);


  useEffect(() => {
    if (isTelegramMiniApp && telegramConsentPending && view !== "privacy-policy") {
      setTelegramConsentRequired(true);
    }
  }, [isTelegramMiniApp, telegramConsentPending, view]);

  const acceptTelegramConsent = () => {
    // Legacy consent prompt must never create an account outside the current registration form.
    setTelegramConsentRequired(false);
    setTelegramConsentPending(false);
    setView("register");
  };

  const dismissNotification = async (notificationId: string) => {
    if (notificationActionBusy || notificationDismissedIds.includes(notificationId)) return;
    const next = [...notificationDismissedIds, notificationId];
    setNotificationActionMessage("");
    try {
      if (notificationRemoteAccount) {
        const response = await fetch("/api/notifications", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "dismiss-one", notificationId }),
        });
        if (response.status === 401) {
          setNotificationRemoteAccount(false);
        } else if (!response.ok) {
          throw new Error("Could not dismiss notification");
        } else {
          const payload = await response.json() as { dismissedIds?: unknown };
          const ids = Array.isArray(payload.dismissedIds)
            ? payload.dismissedIds.filter((id): id is string => typeof id === "string")
            : next;
          setNotificationDismissedIds(ids);
          setNotificationReadIds((current) => current.includes(notificationId) ? current : [...current, notificationId]);
          return;
        }
      }
      if (!saveLocalDismissedNotificationIds(next)) {
        setNotificationActionMessage(language === "ru" ? "Не удалось сохранить удаление. Попробуй ещё раз." : "Could not save this dismissal. Please try again.");
        return;
      }
      setNotificationDismissedIds(next);
      setNotificationReadIds((current) => current.includes(notificationId) ? current : [...current, notificationId]);
    } catch {
      setNotificationActionMessage(language === "ru" ? "Не удалось удалить уведомление. Попробуй ещё раз." : "Could not dismiss notification. Please try again.");
    }
  };

  const handleNotificationPointerDown = (notificationId: string, event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" || !event.isPrimary || notificationActionBusy) return;
    const startOffset = notificationSwipe?.id === notificationId ? notificationSwipe.offset : 0;
    notificationPointerStart.current = {
      id: notificationId,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      startOffset,
    };
  };

  const handleNotificationPointerMove = (notificationId: string, event: React.PointerEvent<HTMLElement>) => {
    const start = notificationPointerStart.current;
    if (!start || start.id !== notificationId || start.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 5 || Math.abs(deltaX) < Math.abs(deltaY) * 1.15) return;
    const offset = Math.max(-112, Math.min(0, start.startOffset + deltaX));
    setNotificationSwipe({ id: notificationId, offset, dragging: true });
  };

  const handleNotificationPointerUp = (notificationId: string, event: React.PointerEvent<HTMLElement>) => {
    const start = notificationPointerStart.current;
    notificationPointerStart.current = null;
    if (!start || start.id !== notificationId || start.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) > Math.abs(deltaY) * 1.15 && deltaX < -8) {
      const offset = notificationSwipe?.id === notificationId
        ? notificationSwipe.offset
        : Math.max(-112, start.startOffset + deltaX);
      setNotificationSwipe(offset <= -78 ? { id: notificationId, offset: -112, dragging: false } : null);
    } else if (start.startOffset < 0) {
      setNotificationSwipe(null);
    }
  };

  const toggleNotificationExpanded = (notificationId: string) => {
    const isExpanded = expandedNotificationIds.includes(notificationId);
    setExpandedNotificationIds((current) => current.includes(notificationId)
      ? current.filter((id) => id !== notificationId)
      : [...current, notificationId]);
    if (isExpanded || notificationReadIds.includes(notificationId)) return;

    const localIds = Array.from(new Set([...readLocalNotificationIds(), notificationId]));
    if (!notificationRemoteAccount) {
      setNotificationReadIds(localIds);
      if (!saveLocalNotificationIds(localIds)) {
        setNotificationActionMessage(language === "ru" ? "Не удалось сохранить отметку о прочтении." : "Could not save the read status.");
      }
      return;
    }

    // Mark an opened message read on the server as well, so its unread badge stays cleared after reloads.
    setNotificationReadIds((current) => current.includes(notificationId) ? current : [...current, notificationId]);
    void fetch("/api/notifications", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read-one", notificationId }),
    }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { authenticated?: boolean; readIds?: unknown };
      if (response.status === 401) {
        setNotificationRemoteAccount(false);
        const ids = Array.from(new Set([...readLocalNotificationIds(), notificationId]));
        saveLocalNotificationIds(ids);
        setNotificationReadIds(ids);
        return;
      }
      if (!response.ok || payload.authenticated !== true) throw new Error("Notification read status could not be saved.");
      if (Array.isArray(payload.readIds)) setNotificationReadIds(payload.readIds.filter((id): id is string => typeof id === "string"));
    }).catch(() => {
      setNotificationReadIds((current) => current.filter((id) => id !== notificationId));
      setNotificationActionMessage(language === "ru"
        ? "Не удалось сохранить прочтение уведомления. Попробуй ещё раз."
        : "Could not save the notification read status. Please try again.");
    });
  };

  const markAllNotificationsRead = async () => {
    if (notificationActionBusy) return;
    const allIds = notificationItems.map((item) => item.id);
    setNotificationActionBusy(true);
    setNotificationActionMessage("");
    try {
      if (notificationRemoteAccount) {
        const response = await fetch("/api/notifications", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "read-all" }),
        });
        if (response.status === 401) {
          setNotificationRemoteAccount(false);
        } else if (!response.ok) {
          throw new Error("Could not update notification read state");
        } else {
          const payload = await response.json() as { authenticated?: boolean; readIds?: unknown };
          if (payload.authenticated !== true) throw new Error("Notification account session expired");
          const ids = Array.isArray(payload.readIds)
            ? payload.readIds.filter((id): id is string => typeof id === "string")
            : allIds;
          setNotificationReadIds(ids);
          setNotificationActionMessage(language === "ru" ? "Все уведомления прочитаны." : "All notifications marked as read.");
          return;
        }
      }
      if (!saveLocalNotificationIds(allIds)) {
        setNotificationActionMessage(language === "ru"
          ? "Не удалось сохранить отметку о прочтении. Проверь настройки хранения данных браузера."
          : "Could not save read status. Check your browser storage settings.");
        return;
      }
      setNotificationReadIds(allIds);
      setNotificationActionMessage(language === "ru" ? "Все уведомления прочитаны." : "All notifications marked as read.");
    } catch {
      setNotificationActionMessage(language === "ru"
        ? "Не удалось отметить уведомления как прочитанные. Попробуй ещё раз."
        : "Could not mark notifications as read. Please try again.");
    } finally {
      setNotificationActionBusy(false);
    }
  };

  const runTrailerUpdate = async () => {
    if (!isAdmin || adminRunning || adminStats?.missing === 0) return;
    setAdminRunning(true);
    setAdminMessage("");
    try {
      await runAdminTrailerUpdate({
        language,
        initialStats: adminStats ?? undefined,
        onStats: setAdminStats,
        onMessage: setAdminMessage,
      });
    } finally {
      setAdminRunning(false);
    }
  };

  useEffect(() => {
    if (!isAdmin || !adminPasswordConfirmed) return;
    let cancelled = false;
    fetch("/api/admin/catalog-import", { credentials: "same-origin", cache: "no-store" })
      .then(async response => ({ response, payload: await response.json().catch(() => ({})) as {isAdmin?:boolean;target?:number;cursor?:number;added?:number;skipped?:number;incomplete?:number;errors?:number;state?:string;delayMs?:number;statusFilter?:string;bulkImportBlock18Plus?:boolean;quality?:typeof catalogQuality;qualitySummary?:typeof catalogQualitySummary;qualityOffset?:number;qualityHasMore?:boolean;auditLog?:typeof adminAuditLog;posterRefreshJob?:{status?:string}} }))
      .then(({response,payload}) => {
        if (cancelled || !response.ok || payload.isAdmin !== true) return;
        setAdminImport({target:payload.target ?? 0,cursor:payload.cursor ?? 1,added:payload.added ?? 0,skipped:payload.skipped ?? 0,incomplete:payload.incomplete ?? 0,errors:payload.errors ?? 0,state:payload.state ?? "idle",delayMs:payload.delayMs,statusFilter:payload.statusFilter ?? ""});
        if (typeof payload.statusFilter === "string") setAdminImportStatusFilter(payload.statusFilter);
        if (typeof payload.bulkImportBlock18Plus === "boolean") setAdminBulkBlock18Plus(payload.bulkImportBlock18Plus);
        setCatalogQuality(payload.quality ?? []);
        setCatalogQualitySummary(payload.qualitySummary ?? {total:0,incomplete:0,missingYear:0,missingPoster:0,missingDescription:0,missingBanner:0});
        setCatalogQualityOffset(payload.qualityOffset ?? 0);
        setCatalogQualityHasMore(payload.qualityHasMore ?? false);
        setAdminAuditLog(payload.auditLog ?? []);
        setPosterRefreshJobStatus(payload.posterRefreshJob?.status ?? "idle");
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [isAdmin, adminPasswordConfirmed]);

  useEffect(() => {
    if (!isAdmin || !adminPasswordConfirmed) return;
    let cancelled = false;
    let timer: number | undefined;
    let failures = 0;
    const schedule = (milliseconds:number) => {
      if (!cancelled) timer = window.setTimeout(() => void poll(),milliseconds);
    };
    const poll = async () => {
      let succeeded = false;
      try {
        const response = await fetch("/api/admin/catalog-import?status=1", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10000) });
        const payload = await response.json().catch(() => ({})) as {
          isAdmin?: boolean; target?:number; cursor?:number; added?:number; skipped?:number; incomplete?:number; errors?:number; state?:string; delayMs?:number; bulkImportBlock18Plus?:boolean;
          qualitySummary?:typeof catalogQualitySummary; quality?:typeof catalogQuality; qualityOffset?:number; qualityHasMore?:boolean;
          metadataRefresh?: { autoEnabled?: boolean; phase?: string; metadataOffset?: number; screenshotOffset?: number; total?: number; screenshotFailures?: number; screenshotRetries?: number; done?: boolean; stats?: MetadataCatalogStats; bannersFoundTotal?: number; bannersMatchedTotal?: number; bannersSavedTotal?: number; bannersAddedTotal?: number; bannerErrorsTotal?: number; bannersStored?: number };
          posterRefreshJob?: { status?: string };
        };
        if (cancelled) return;
        if (!response.ok || payload.isAdmin !== true || !payload.metadataRefresh) throw new Error("Admin status unavailable");
        const status = payload.metadataRefresh;
        if (payload.posterRefreshJob?.status) setPosterRefreshJobStatus(payload.posterRefreshJob.status);
        if (status.stats) setMetadataCatalogStats(status.stats);
        if (payload.qualitySummary) setCatalogQualitySummary(payload.qualitySummary);
        if (payload.quality) {
          setCatalogQuality(payload.quality);
          setCatalogQualityOffset(payload.qualityOffset ?? 0);
          setCatalogQualityHasMore(payload.qualityHasMore ?? false);
        }
        if (typeof payload.target === "number") setAdminImport({target:payload.target,cursor:payload.cursor??1,added:payload.added??0,skipped:payload.skipped??0,incomplete:payload.incomplete??0,errors:payload.errors??0,state:payload.state??"idle",delayMs:payload.delayMs});
        if (typeof payload.bulkImportBlock18Plus === "boolean") setAdminBulkBlock18Plus(payload.bulkImportBlock18Plus);
        const phase = status.phase ?? "idle";
        const total = status.total ?? 0;
        const offset = phase === "metadata" ? (status.metadataOffset ?? 0) : (status.screenshotOffset ?? 0);
        setMetadataRefreshProgress(current => {
          const metadataOffset = status.metadataOffset ?? current.metadataOffset;
          const screenshotOffset = status.screenshotOffset ?? current.screenshotOffset;
          return {
            ...current, phase, total: status.total ?? current.total,
            offset: phase === "metadata" ? metadataOffset : screenshotOffset,
            metadataOffset, screenshotOffset,
            screenshotFailures: status.screenshotFailures ?? current.screenshotFailures,
            screenshotRetries: status.screenshotRetries ?? current.screenshotRetries,
            bannersFound: status.bannersFoundTotal ?? current.bannersFound,
            bannersMatched: status.bannersMatchedTotal ?? current.bannersMatched,
            bannersSaved: status.bannersSavedTotal ?? current.bannersSaved,
            bannersAdded: status.bannersAddedTotal ?? current.bannersAdded,
            bannerErrors: status.bannerErrorsTotal ?? current.bannerErrors,
            bannersStored: status.bannersStored ?? current.bannersStored,
          };
        });
        const trailerResponse = await fetch("/api/admin/trailers", {credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});
        const trailerStats = await trailerResponse.json().catch(() => ({})) as {isAdmin?:boolean;total?:number;pending?:number;checked?:number;found?:number;missing?:number;catalogTotal?:number;catalogWithTrailer?:number};
        if (!trailerResponse.ok || !trailerStats.isAdmin) throw new Error("Trailer status unavailable");
        if (!cancelled) setAdminStats({total:trailerStats.catalogTotal??0,pending:trailerStats.pending??0,checked:trailerStats.checked??0,found:trailerStats.catalogWithTrailer??0,missing:trailerStats.missing??0});
        succeeded = true;
      } catch {
        /* Keep the admin UI responsive while backing off failed status requests. */
      } finally {
        if (!cancelled) {
          failures = succeeded ? 0 : Math.min(failures + 1,5);
          schedule(succeeded ? 10000 : Math.min(60000,5000 * Math.pow(2,failures - 1)));
        }
      }
    };
    void poll();
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [isAdmin, adminPasswordConfirmed, language]);
  const refreshCatalogQuality = async (offset = catalogQualityOffset, filter = catalogFilter) => {
    const response = await fetch("/api/admin/catalog-import?qualityFilter=" + encodeURIComponent(filter) + "&qualityOffset=" + Math.max(0,offset), {credentials:"same-origin",cache:"no-store"});
    const payload = await response.json().catch(() => ({})) as {isAdmin?:boolean;error?:string;quality?:typeof catalogQuality;qualitySummary?:typeof catalogQualitySummary;qualityOffset?:number;qualityHasMore?:boolean;auditLog?:typeof adminAuditLog};
    if (!response.ok || payload.isAdmin !== true) throw new Error(payload.error ?? (language === "ru" ? "Не удалось обновить список." : "Could not refresh catalog."));
    setCatalogQuality(payload.quality ?? []);
    setCatalogQualitySummary(payload.qualitySummary ?? {total:0,incomplete:0,missingYear:0,missingPoster:0,missingDescription:0});
    setCatalogQualityOffset(payload.qualityOffset ?? offset);
    setCatalogQualityHasMore(payload.qualityHasMore ?? false);
    setAdminAuditLog(payload.auditLog ?? []);
  };

  const runCatalogQualityAction = async (action: "repair" | "delete" | "fetch_banners") => {
    if (!isAdmin || catalogQualityBusy || catalogSelected.length === 0) return;
    const ids = catalogSelected.slice(0, 100);
    if (action === "delete" && !window.confirm(language === "ru" ? "Удалить выбранные записи (" + ids.length + ")? Это действие нельзя отменить." : "Delete " + ids.length + " selected records? This cannot be undone.")) return;
    setCatalogQualityBusy(true);
    setAdminImportMessage("");
    try {
      if (action === "fetch_banners") {
        const totals = { fetched: 0, notFound: 0, noMalId: 0, errors: 0, unchanged: 0 };
        const failedIds: string[] = [];
        let lastErrorMessage = "";
        const batchSize = 6;
        let processed = 0;
        for (let offset = 0; offset < ids.length; offset += batchSize) {
          const batch = ids.slice(offset, offset + batchSize);
          const response = await fetch("/api/admin/catalog-import", {
            method: "POST", credentials: "same-origin", cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, ids: batch }),
          });
          const payload = await response.json().catch(() => ({})) as {
            isAdmin?: boolean; error?: string; message?: string; fetched?: number;
            notFound?: number; noMalId?: number; errors?: number; unchanged?: number; failedIds?: string[];
            retryAfterMs?: number; rateLimited?: boolean; paused?: boolean; errorMessage?: string;
          };
          if (!response.ok || payload.isAdmin !== true) {
            throw new Error(payload.message ?? payload.error ?? (language === "ru" ? "Импорт баннеров не выполнен." : "Banner import failed."));
          }
          totals.fetched += payload.fetched ?? 0;
          totals.notFound += payload.notFound ?? 0;
          totals.noMalId += payload.noMalId ?? 0;
          totals.errors += payload.errors ?? 0;
          totals.unchanged += payload.unchanged ?? 0;
          failedIds.push(...(payload.failedIds ?? []));
          if (payload.errorMessage) lastErrorMessage = payload.errorMessage;
          processed += batch.length;
          setCatalogSelected(Array.from(new Set([...failedIds, ...ids.slice(offset + batch.length)])));
          setAdminImportMessage(language === "ru"
            ? "Импорт баннеров: обработано " + processed + "/" + ids.length + "; получено " + totals.fetched + "."
            : "Banner import: processed " + processed + "/" + ids.length + "; fetched " + totals.fetched + ".");
          if (payload.paused) {
            failedIds.push(...ids.slice(offset + batch.length));
            setCatalogSelected(Array.from(new Set(failedIds)));
            setAdminImportMessage(language === "ru"
              ? "Импорт остановлен. Уже полученные баннеры сохранены; оставшиеся записи выделены для повторного запуска" + (payload.retryAfterMs ? " через " + Math.ceil(payload.retryAfterMs / 1000) + " сек." : ".") + (payload.errorMessage ? " Причина: " + payload.errorMessage : "")
              : "Import paused. Retrieved banners were saved; remaining records stay selected for retry" + (payload.retryAfterMs ? " in " + Math.ceil(payload.retryAfterMs / 1000) + " seconds." : ".") + (payload.errorMessage ? " Reason: " + payload.errorMessage : ""));
            break;
          }
        }
        const remainingFailed = Array.from(new Set(failedIds));
        setCatalogSelected(remainingFailed);
        setAdminImportMessage(language === "ru"
          ? "Получено баннеров: " + totals.fetched + "; нет сопоставления в Kitsu: " + totals.notFound + "; у " + totals.noMalId + " записей нет MAL ID в Shikimori; без изменений: " + totals.unchanged + "; ошибок: " + totals.errors + (remainingFailed.length ? ". Необработанные записи оставлены выбранными: " + remainingFailed.length + "." : ".") + (lastErrorMessage ? " Причина: " + lastErrorMessage : "")
          : "Banners fetched: " + totals.fetched + "; no Kitsu match: " + totals.notFound + "; " + totals.noMalId + " records have no MAL ID in Shikimori; unchanged: " + totals.unchanged + "; errors: " + totals.errors + (remainingFailed.length ? ". Failed records remain selected: " + remainingFailed.length + "." : ".") + (lastErrorMessage ? " Reason: " + lastErrorMessage : ""));
        await refreshCatalogQuality();
        return;
      }

      const response = await fetch("/api/admin/catalog-import", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids }),
      });
      const payload = await response.json().catch(() => ({})) as {
        isAdmin?: boolean; error?: string; message?: string; deleted?: number;
        repaired?: number; notFound?: number; stillIncomplete?: number;
      };
      if (!response.ok || payload.isAdmin !== true) throw new Error(payload.message ?? payload.error ?? (language === "ru" ? "Операция не выполнена." : "Operation failed."));
      setCatalogSelected([]);
      setAdminImportMessage(action === "delete"
        ? (language === "ru" ? "Удалено записей: " + (payload.deleted ?? 0) + "." : "Records deleted: " + (payload.deleted ?? 0) + ".")
        : (language === "ru" ? "Обновлено: " + (payload.repaired ?? 0) + "; не найдено в Shikimori: " + (payload.notFound ?? 0) + "; всё ещё неполных по данным источника: " + (payload.stillIncomplete ?? 0) + "." : "Updated: " + (payload.repaired ?? 0) + "; not found on Shikimori: " + (payload.notFound ?? 0) + "; still incomplete at source: " + (payload.stillIncomplete ?? 0) + "."));
      await refreshCatalogQuality();
    } catch (error) {
      setAdminImportMessage(error instanceof Error ? error.message : (language === "ru" ? "Операция не удалась." : "Operation failed."));
    } finally {
      setCatalogQualityBusy(false);
    }
  };


  const resetMetadataRefresh = async () => {
    if (!isAdmin || metadataRefreshRunning || metadataAutoBusy || adminImportRunning || adminRunning) return;
    const confirmed = window.confirm(language === "ru"
      ? "Сбросить прогресс обновления метаданных и начать проверку с самого начала? Автообновление будет выключено. Существующие метаданные и скриншоты останутся без изменений."
      : "Reset metadata refresh progress and restart from the beginning? Automatic refresh will be disabled. Existing metadata and screenshots will be preserved.");
    if (!confirmed) return;
    setMetadataAutoBusy(true);
    setMetadataRefreshMessage(language === "ru" ? "Сбрасываю прогресс…" : "Resetting progress…");
    try {
      const response = await fetch("/api/admin/catalog-import", { method:"POST", credentials:"same-origin", cache:"no-store", headers:{"Content-Type":"application/json"}, body:JSON.stringify({action:"reset_metadata_refresh"}) });
      const payload = await response.json().catch(() => ({})) as {isAdmin?:boolean;error?:string;message?:string;total?:number;stats?:MetadataCatalogStats};
      if (!response.ok || payload.isAdmin !== true) throw new Error(payload.message ?? payload.error ?? "Could not reset metadata refresh.");
      setMetadataRefreshProgress({offset:0,total:payload.total??0,updated:0,screenshotsSaved:0,bannersFound:0,bannersMatched:0,bannersSaved:0,bannersAdded:0,bannerErrors:0,bannersStored:0,phase:"metadata",metadataOffset:0,screenshotOffset:0,screenshotFailures:payload.stats?.screenshotFailed??0,screenshotRetries:payload.stats?.screenshotRetry??0});
      setMetadataCatalogStats(payload.stats ?? null);
      setMetadataRefreshMessage(payload.message ?? (language === "ru" ? "Прогресс сброшен." : "Progress reset."));
      await refreshCatalogQuality(0);
      const trailerResponse = await fetch("/api/admin/trailers", {credentials:"same-origin",cache:"no-store"});
      const trailerStats = await trailerResponse.json().catch(() => ({})) as {isAdmin?:boolean;total?:number;pending?:number;checked?:number;found?:number;missing?:number;catalogTotal?:number;catalogWithTrailer?:number};
      if (trailerResponse.ok && trailerStats.isAdmin) setAdminStats({total:trailerStats.catalogTotal??0,pending:trailerStats.pending??0,checked:trailerStats.checked??0,found:trailerStats.catalogWithTrailer??0,missing:trailerStats.missing??0});
    } catch (error) {
      setMetadataRefreshMessage(error instanceof Error ? error.message : (language === "ru" ? "Не удалось сбросить прогресс." : "Could not reset progress."));
    } finally { setMetadataAutoBusy(false); }
  };

  const runMetadataRefresh = async () => {
    if (!isAdmin || metadataRefreshRunning || adminImportRunning || adminRunning) return;
    const confirmed = window.confirm(language === "ru"
      ? "Запустить ручное обновление каталога? Оно будет выполняться, пока эта страница открыта. Можно остановить в любой момент; прогресс сохранится."
      : "Start manual catalog refresh? It runs while this page stays open. You can stop it at any time; progress is saved.");
    if (!confirmed) return;
    manualMetadataStopRef.current = false;
    setMetadataRefreshRunning(true);
    setMetadataRefreshMessage(language === "ru" ? "Подготавливаю ручной запуск…" : "Preparing manual run…");
    try {
      const stopAuto = await fetch("/api/admin/catalog-import", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "auto_stop" }) });
      const stopPayload = await stopAuto.json().catch(() => ({})) as { isAdmin?: boolean; error?: string };
      if (!stopAuto.ok || stopPayload.isAdmin !== true) throw new Error(stopPayload.error ?? "Could not disable automatic mode.");
      let finished = false;
      let requests = 0;
      while (!manualMetadataStopRef.current && !finished && requests < 1500) {
        requests++;
        const response = await fetch("/api/admin/catalog-import", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh_metadata" }) });
        const payload = await response.json().catch(() => ({})) as { isAdmin?: boolean; error?: string; message?: string; phase?: string; offset?: number; total?: number; metadataOffset?: number; screenshotOffset?: number; updated?: number; screenshotsSaved?: number; screenshotFailures?: number; screenshotRetries?: number; bannersFoundTotal?: number; bannersMatchedTotal?: number; bannersSavedTotal?: number; bannersAddedTotal?: number; bannerErrorsTotal?: number; bannersStored?: number; done?: boolean };
        if (response.status === 409) {
          await new Promise(resolve => window.setTimeout(resolve, 1500));
          continue;
        }
        if (payload.isAdmin !== true || !response.ok) throw new Error(payload.message ?? payload.error ?? (language === "ru" ? "Ручной шаг не выполнен." : "Manual step failed."));
        const phase = payload.phase ?? "metadata";
        const total = payload.total ?? 0;
        const offset = phase === "metadata" ? (payload.metadataOffset ?? payload.offset ?? 0) : (payload.screenshotOffset ?? payload.offset ?? 0);
        setMetadataRefreshProgress(current => ({ ...current, phase, total, offset, metadataOffset: payload.metadataOffset ?? current.metadataOffset, screenshotOffset: payload.screenshotOffset ?? current.screenshotOffset, updated: current.updated + (payload.updated ?? 0), screenshotsSaved: current.screenshotsSaved + (payload.screenshotsSaved ?? 0), bannersFound: payload.bannersFoundTotal ?? current.bannersFound, bannersMatched: payload.bannersMatchedTotal ?? current.bannersMatched, bannersSaved: payload.bannersSavedTotal ?? current.bannersSaved, bannersAdded: payload.bannersAddedTotal ?? current.bannersAdded, bannerErrors: payload.bannerErrorsTotal ?? current.bannerErrors, bannersStored: payload.bannersStored ?? current.bannersStored, screenshotFailures: payload.screenshotFailures ?? current.screenshotFailures, screenshotRetries: payload.screenshotRetries ?? current.screenshotRetries }));
        finished = payload.done === true || phase === "done";
        setMetadataRefreshMessage(language === "ru"
          ? (finished ? "Ручное обновление завершено." : manualMetadataStopRef.current ? "Ручной запуск остановлен. Прогресс сохранён." : "Ручное обновление: " + phase + ", " + offset + " / " + total + ".")
          : (finished ? "Manual refresh completed." : manualMetadataStopRef.current ? "Manual run stopped. Progress saved." : "Manual refresh: " + phase + ", " + offset + " / " + total + "."));
        if (!finished && !manualMetadataStopRef.current) await new Promise(resolve => window.setTimeout(resolve, 1250));
      }
      if (requests >= 1500 && !finished) setMetadataRefreshMessage(language === "ru" ? "Лимит шагов за запуск достигнут. Прогресс сохранён; нажми «Запустить вручную» для продолжения." : "Per-run step limit reached. Progress is saved; start manually again to continue.");
    } catch (error) {
      setMetadataRefreshMessage((error instanceof Error ? error.message : "Manual refresh failed") + (language === "ru" ? " Прогресс сохранён; можно запустить вручную ещё раз." : " Progress is saved; you can start manually again."));
    } finally {
      setMetadataRefreshRunning(false);
    }
  };

  const stopManualMetadataRefresh = () => {
    manualMetadataStopRef.current = true;
    setMetadataRefreshMessage(language === "ru" ? "Останавливаю после текущего шага…" : "Stopping after the current step…");
  };

  const runMaintenanceCheck = async () => {
    if (!isAdmin || maintenanceBusy) return;
    setMaintenanceBusy(true);
    setMaintenanceMessage("");
    try {
      const response = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"maintenance"})});
      const payload = await response.json().catch(() => ({})) as {isAdmin?:boolean;error?:string;maintenance?:{ok:boolean;catalogRecords:number;qualitySummary:{total:number;incomplete:number;missingYear:number;missingPoster:number;missingDescription:number};checkedAt:string}};
      if (!response.ok || payload.isAdmin !== true || !payload.maintenance) throw new Error(payload.error ?? (language === "ru" ? "Проверка не удалась." : "Maintenance check failed."));
      const report = payload.maintenance;
      setMaintenanceMessage(report.ok
        ? (language === "ru" ? "База доступна. Записей: " + report.catalogRecords + ". Записей с проблемами: " + report.qualitySummary.incomplete + ". Проверено: " + new Date(report.checkedAt).toLocaleString("ru-RU") + "." : "Database is healthy. Records: " + report.catalogRecords + ". Records with missing fields: " + report.qualitySummary.incomplete + ". Checked: " + new Date(report.checkedAt).toLocaleString() + ".")
        : (language === "ru" ? "Проверка базы не пройдена." : "Database health check failed."));
      await refreshCatalogQuality();
    } catch (error) {
      setMaintenanceMessage(error instanceof Error ? error.message : (language === "ru" ? "Проверка не удалась." : "Check failed."));
    } finally { setMaintenanceBusy(false); }
  };

  const visibleCatalogQuality = catalogQuality;
  const trailerQueueTotal = (adminStats?.checked ?? 0) + (adminStats?.pending ?? 0);
  const trailerQueueProgress = trailerQueueTotal > 0 ? Math.min(100, (adminStats?.checked ?? 0) / trailerQueueTotal * 100) : 0;
  const adminOperationRunning = adminRunning || adminImportRunning || adminImport.state === "running" || metadataRefreshRunning || metadataAutoBusy || maintenanceBusy || sectionMetadataBusy || catalogQualityBusy || notificationPublishBusy || notificationSearchBusy || adminTitleSearchBusy || Boolean(adminTitleImportBusy) || adminDeleteSearchBusy || Boolean(adminDeleteBusy) || posterRefreshJobStatus === "running";
  const adminOperationPaused = posterRefreshJobStatus === "paused" || adminImport.state === "paused" || adminImport.state === "partial";
  const adminOperationMessage = adminMessage || adminImportMessage || metadataRefreshMessage || (posterRefreshJobStatus === "paused" ? (language === "ru" ? "Обновление постеров приостановлено. Открой раздел качества каталога, чтобы продолжить." : "Poster refresh is paused. Open Catalog quality to resume.") : "");

  const runCatalogImport = async () => {
    if (!isAdmin || adminImportRunning || metadataRefreshRunning) return;
    const target = Number(adminImportTarget);
    if (adminImport.state !== "running" && (!Number.isSafeInteger(target) || target < 1)) {
      setAdminImportMessage(language === "ru" ? "Укажи положительное целое число." : "Enter a positive whole number.");
      return;
    }
    setAdminImportRunning(true);
    setAdminImportMessage("");
    try {
      if (adminImport.state !== "running") {
        const start = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"start",target,statusFilter:adminImportStatusFilter})});
        const started = await start.json().catch(() => ({})) as typeof adminImport & {isAdmin?:boolean;error?:string;message?:string};
        if (!start.ok || started.isAdmin !== true) throw new Error(started.error ?? (language === "ru" ? "Не удалось запустить импорт." : "Could not start import."));
        setAdminImport(started);
      }
      for (let requestCount=0; requestCount<120; requestCount++) {
        const response = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"step"})});
        const payload = await response.json().catch(() => ({})) as typeof adminImport & {isAdmin?:boolean;error?:string;message?:string;retryAfterMs?:number};
        if ((response.status === 202 || response.status === 503) && payload.isAdmin === true && typeof payload.retryAfterMs === "number" && payload.retryAfterMs > 0 && payload.state === "running") {
          setAdminImport(payload);
          setAdminImportMessage(language === "ru" ? "Ожидаю разрешённое время следующей страницы импорта…" : "Waiting for the next import page window…");
          await new Promise(resolve => setTimeout(resolve, Math.min(30000, Math.max(500, payload.retryAfterMs))));
          continue;
        }
        if (response.status === 503) {
          if (payload.isAdmin === true) setAdminImport(payload);
          setAdminImportMessage((payload.message ?? payload.error ?? (language === "ru" ? "Сервис импорта временно недоступен." : "Import service is temporarily unavailable.")) + (language === "ru" ? " Прогресс сохранён; повтори запуск позже." : " Progress saved; resume later."));
          return;
        }
        if (response.status === 409 && payload.isAdmin === true) {
          setAdminImport(payload);
          if (payload.state === "running") {
            setAdminImportMessage(language === "ru" ? "Импорт уже выполняется. Синхронизирую прогресс и продолжаю…" : "Import is already running. Syncing progress and continuing…");
            await new Promise(resolve => setTimeout(resolve, Math.min(5000, Math.max(1500, payload.delayMs ?? 1500))));
            continue;
          }
          setAdminImportMessage(payload.message ?? (language === "ru" ? "Импорт остановлен; обновлён статус сервера." : "Import stopped; server status refreshed."));
          return;
        }
        if (payload.isAdmin !== true) throw new Error(payload.error ?? (language === "ru" ? "Доступ к импорту отклонён." : "Import access denied."));
        setAdminImport(payload);
        if (!response.ok) throw new Error(payload.error ?? "Import request failed");
        if (payload.state !== "running") {
          setAdminImportMessage(payload.message ?? (language === "ru"
            ? (payload.state === "completed" ? "Импорт завершён." : "Импорт остановлен: достигнут предел доступных страниц.")
            : (payload.state === "completed" ? "Import completed." : "Import stopped: source returned no more records.")));
          return;
        }
        setAdminImportMessage(language === "ru"
          ? `Добавлено ${payload.added} из ${payload.target}; пропущено дубликатов: ${payload.skipped}. Страница источника: ${Math.max(1,(payload.cursor ?? 2)-1)}.`
          : `Added ${payload.added} of ${payload.target}; duplicates skipped: ${payload.skipped}. Source page: ${Math.max(1,(payload.cursor ?? 2)-1)}.`);
        await new Promise(resolve => setTimeout(resolve, Math.min(5000, Math.max(1000, payload.delayMs ?? 1500))));
      }
      setAdminImportMessage(language === "ru" ? "Импорт поставлен на паузу для ограничения нагрузки. Нажми «Продолжить импорт»." : "Import paused to limit load. Press Resume import.");
    } catch (error) {
      setAdminImportMessage(error instanceof Error ? error.message : (language === "ru" ? "Ошибка импорта." : "Import failed."));
    } finally {
      setAdminImportRunning(false);
    }
  };



  const saveAdminBulkImportFilter = async (enabled: boolean) => {
    if (!isAdmin || adminBulkFilterBusy || adminImportRunning || adminImport.state === "running") return;
    setAdminBulkFilterBusy(true); setAdminImportMessage("");
    try {
      const response = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"set_bulk_import_filter",block18Plus:enabled})});
      const payload = await response.json().catch(()=>({})) as {isAdmin?:boolean;bulkImportBlock18Plus?:boolean;error?:string;message?:string};
      if (!response.ok || payload.isAdmin !== true || typeof payload.bulkImportBlock18Plus !== "boolean") throw new Error(payload.message ?? payload.error ?? (language==="ru" ? "Не удалось сохранить фильтр 18+." : "Could not save the 18+ filter."));
      setAdminBulkBlock18Plus(payload.bulkImportBlock18Plus);
      setAdminImportMessage(language==="ru" ? (enabled ? "Фильтр 18+ сохранён: такие тайтлы будут пропускаться при новом массовом импорте." : "Фильтр 18+ отключён: рейтинг 18+ разрешён при новом массовом импорте.") : (enabled ? "18+ filter saved: these titles will be skipped by new bulk imports." : "18+ filter disabled: 18+ titles may be added by new bulk imports."));
    } catch (error) { setAdminImportMessage(error instanceof Error ? error.message : (language==="ru" ? "Не удалось сохранить настройку." : "Could not save setting.")); }
    finally { setAdminBulkFilterBusy(false); }
  };

  const searchCatalogDeletionTitle = async () => {
    if (!isAdmin || adminDeleteSearchBusy || adminDeleteBusy) return;
    const query = adminDeleteQuery.trim();
    if (query.length < 2) { setAdminDeleteMessage(language==="ru" ? "Введи не менее двух символов названия." : "Enter at least two characters."); setAdminDeleteResults([]); return; }
    setAdminDeleteSearchBusy(true); setAdminDeleteMessage(""); setAdminDeleteResults([]);
    try {
      const response = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"search_delete_title",query})});
      const payload = await response.json().catch(()=>({})) as {isAdmin?:boolean;error?:string;message?:string;results?:typeof adminDeleteResults};
      if (!response.ok || payload.isAdmin !== true) throw new Error(payload.message ?? payload.error ?? (language==="ru" ? "Не удалось найти тайтлы." : "Could not find titles."));
      setAdminDeleteResults(payload.results ?? []);
      setAdminDeleteMessage(payload.results?.length ? (language==="ru" ? "Выбери запись для удаления. Перед удалением будет дополнительное подтверждение." : "Choose a record to delete. You will be asked to confirm.") : (language==="ru" ? "В каталоге ничего не найдено." : "No matching titles found in the catalog."));
    } catch (error) { setAdminDeleteMessage(error instanceof Error ? error.message : (language==="ru" ? "Ошибка поиска." : "Search failed.")); }
    finally { setAdminDeleteSearchBusy(false); }
  };

  const deleteCatalogTitle = async (animeId: string) => {
    if (!isAdmin || adminDeleteBusy || adminImportRunning || metadataRefreshRunning) return;
    const selected = adminDeleteResults.find(item => item.id === animeId);
    if (!selected) return;
    const confirmed = window.confirm(language==="ru" ? "Удалить «" + selected.title + "» из каталога навсегда? Запись и скриншоты будут удалены. Массовый импорт больше не добавит её автоматически. Отменить это действие нельзя; ручной импорт по названию сможет добавить её снова." : "Permanently delete “" + selected.title + "” from the catalog? Its record and screenshots will be removed, and bulk import will not add it again. This cannot be undone here; an explicit title import can add it again.");
    if (!confirmed) return;
    setAdminDeleteBusy(animeId); setAdminDeleteMessage("");
    try {
      const response = await fetch("/api/admin/catalog-import", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delete_title",animeId})});
      const payload = await response.json().catch(()=>({})) as {isAdmin?:boolean;deleted?:boolean;error?:string;message?:string;anime?:{id:string;title:string}};
      if (!response.ok || payload.isAdmin !== true || payload.deleted !== true) throw new Error(payload.message ?? payload.error ?? (language==="ru" ? "Не удалось удалить тайтл." : "Could not delete title."));
      catalogAnimeRef.current = catalogAnimeRef.current.filter(item => item.id !== animeId);
      setCatalogAnime(catalogAnimeRef.current);
      setPopularAnime(current => current.filter(item => item.id !== animeId));
      setSectionFeeds(current => current ? {...current,airing:current.airing.filter(item=>item.id!==animeId),announcements:current.announcements.filter(item=>item.id!==animeId)} : current);
      setAdminDeleteResults(current => current.filter(item => item.id !== animeId));
      setAdminDeleteMessage(language==="ru" ? "Удалено: " + (payload.anime?.title ?? selected.title) + ". Тайтл также исключён из массового импорта." : "Deleted: " + (payload.anime?.title ?? selected.title) + ". It is also excluded from bulk import.");
      await refreshCatalogQuality();
    } catch (error) { setAdminDeleteMessage(error instanceof Error ? error.message : (language==="ru" ? "Не удалось удалить тайтл." : "Could not delete title.")); }
    finally { setAdminDeleteBusy(null); }
  };

  const searchCatalogTitle = async () => {
    if (!isAdmin || adminTitleSearchBusy || adminTitleImportBusy || adminImportRunning || metadataRefreshRunning) return;
    const query = adminImportTitleQuery.trim();
    const isWorldArtLookup = adminTitleImportSource === "kodik" &&
      (/^\d{1,12}$/.test(query) || /^https?:\/\//i.test(query));
    if (query.length < 2 && !isWorldArtLookup) {
      setAdminTitleSearchMessage(language === "ru"
        ? (adminTitleImportSource === "kodik" ? "Введи минимум два символа названия или World Art ID/ссылку." : "Введи не менее двух символов названия.")
        : (adminTitleImportSource === "kodik" ? "Enter at least two title characters or a World Art ID/link." : "Enter at least two characters."));
      setAdminTitleSearchResults([]);
      return;
    }
    setAdminTitleSearchBusy(true);
    setAdminTitleSearchMessage("");
    setAdminTitleSearchResults([]);
    try {
      const response = await fetch("/api/admin/catalog-import", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(adminTitleImportSource === "kodik" ? (/^\d{1,12}$/.test(query) || /^https?:\/\//i.test(query) ? { action:"search_kodik_title", worldArt:query } : { action:"search_kodik_title", query }) : { action:"search_title", query }),
      });
      const payload = await response.json().catch(() => ({})) as {
        isAdmin?: boolean;
        error?: string;
        message?: string;
        results?: typeof adminTitleSearchResults;
      };
      if (!response.ok || payload.isAdmin !== true) {
        throw new Error(payload.message ?? payload.error ?? (language === "ru" ? "Не удалось найти тайтл." : "Could not search for this title."));
      }
      const results = payload.results ?? [];
      setAdminTitleSearchResults(results);
      setAdminTitleSearchMessage(results.length
        ? (language === "ru" ? "Выбери нужный тайтл из результатов." : "Choose the correct title from the results.")
        : (language === "ru" ? "Ничего не найдено. Попробуй другое название или написание." : "No results. Try a different spelling or title."));
    } catch (error) {
      setAdminTitleSearchMessage(error instanceof Error ? error.message : (language === "ru" ? "Ошибка поиска." : "Search failed."));
    } finally {
      setAdminTitleSearchBusy(false);
    }
  };

  const importCatalogTitle = async (animeId: string, kodikId?: string, shikimoriId?: string | null, worldArtId?: string | null, worldArtType?: "animation" | "cinema" | null) => {
    if (!isAdmin || adminTitleImportBusy || adminImportRunning || metadataRefreshRunning) return;
    setAdminTitleImportBusy(animeId);
    setAdminTitleSearchMessage("");
    try {
      const response = await fetch("/api/admin/catalog-import", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(adminTitleImportSource === "kodik" ? { action:"import_kodik_title", animeId, kodikId, shikimoriId, worldArtId, worldArtType, query: /^https?:\/\//i.test(adminImportTitleQuery.trim()) || /^\d{1,12}$/.test(adminImportTitleQuery.trim()) ? "" : adminImportTitleQuery.trim(), worldArt: /^https?:\/\//i.test(adminImportTitleQuery.trim()) || /^\d{1,12}$/.test(adminImportTitleQuery.trim()) ? adminImportTitleQuery.trim() : "" } : { action:"import_title", animeId }),
      });
      const payload = await response.json().catch(() => ({})) as {
        isAdmin?: boolean;
        error?: string;
        message?: string;
        alreadyInCatalog?: boolean;
        imported?: boolean;
        anime?: { id: string; title: string; year?: number; originalTitle?: string; englishTitle?: string };
        screenshots?: number;
        catalogTotal?: number;
        catalogWithTrailer?: number;
        missingTrailers?: number;
      };
      if (response.status === 409 && payload.alreadyInCatalog) {
        setAdminTitleSearchResults(current => current.map(item => item.id === animeId ? { ...item, alreadyInCatalog: true } : item));
        setAdminTitleSearchMessage(payload.message ?? (language === "ru" ? "Этот тайтл уже есть в каталоге." : "This title is already in the catalog."));
        return;
      }
      if (!response.ok || payload.isAdmin !== true || payload.imported !== true) {
        throw new Error(payload.message ?? payload.error ?? (language === "ru" ? "Не удалось импортировать тайтл." : "Could not import this title."));
      }
      setAdminTitleSearchResults(current => current.map(item => item.id === animeId ? { ...item, alreadyInCatalog: true } : item));
      setAdminTitleSearchMessage(language === "ru"
        ? `Добавлено: ${payload.anime?.title ?? animeId}. Скриншотов сохранено: ${payload.screenshots ?? 0}.`
        : `Added: ${payload.anime?.title ?? animeId}. Screenshots saved: ${payload.screenshots ?? 0}.`);
      setAdminStats(current => ({
        total: payload.catalogTotal ?? current?.total ?? 0,
        pending: current?.pending ?? 0,
        checked: current?.checked ?? 0,
        found: payload.catalogWithTrailer ?? current?.found ?? 0,
        missing: payload.missingTrailers ?? current?.missing ?? 0,
      }));
      await refreshCatalogQuality();
    } catch (error) {
      setAdminTitleSearchMessage(error instanceof Error ? error.message : (language === "ru" ? "Ошибка импорта." : "Import failed."));
    } finally {
      setAdminTitleImportBusy(null);
    }
  };

  // Keep the selected section aligned with the URL, including browser Back/Forward.
  useIsomorphicLayoutEffect(() => {
    // Detail child routes own the screen. Keep the parent section state intact
    // while their loaders resolve so the app shell does not flash to Home.
    if (routeLocation.pathname.startsWith("/manga/") || routeLocation.pathname.startsWith("/anime/")) return;
    if (shouldDeferCollectionNavigationSync(pendingCollectionNavigationRef.current, routeLocation.pathname, section, urlCollection)) return;
    pendingCollectionNavigationRef.current = null;
    setViewRaw(section ?? "home");
    const restoredQuery = urlQuery ?? "";
    if (lastSyncedQueryRef.current !== restoredQuery) {
      lastSyncedQueryRef.current = restoredQuery;
      setQuery(restoredQuery);
      setSubmittedQuery(restoredQuery);
      setCatalogQuery(restoredQuery);
    }
    const restoredFilters: CatalogFiltersValue = {
      ...EMPTY_CATALOG_FILTERS,
      genres: (urlGenres ?? "").split(",").filter(Boolean).slice(0, 20),
      status: urlStatus ?? EMPTY_CATALOG_FILTERS.status,
      yearFrom: urlFrom === undefined ? "" : String(urlFrom),
      yearTo: urlTo === undefined ? "" : String(urlTo),
      minRating: urlRating ?? 0,
      type: urlKind ?? EMPTY_CATALOG_FILTERS.type,
      ageRating: urlAge ?? EMPTY_CATALOG_FILTERS.ageRating,
    };
    setDraftFilters(restoredFilters);
    setActiveFilters(restoredFilters);
    setSortBy(urlSort ?? "rating");
    setCatalogPage(urlPage ?? 1);
    setCollection(urlCollection ?? null);
  }, [routeLocation.pathname, section, urlCollection, urlQuery, urlPage, urlSort, urlGenres, urlStatus, urlFrom, urlTo, urlRating, urlKind, urlAge]);
  useEffect(() => {
    if (view !== "collections" || !urlCollection) return;
    if ((urlPage ?? 1) !== loadedCatalogPage) {
      void navigate({ to: "/catalog", replace: true, search: { section: "collections", collection: urlCollection, page: loadedCatalogPage === 1 ? undefined : loadedCatalogPage } });
    }
  }, [view, urlCollection, urlPage, loadedCatalogPage, navigate]);

  // Catalog seeding/expansion is an explicit admin operation, not a user-page side effect.

  const [query, setQuery] = useState(urlQuery ?? "");
  const [submittedQuery, setSubmittedQuery] = useState(urlQuery ?? "");
  const [catalogQuery, setCatalogQuery] = useState(urlQuery ?? "");
  const catalogSearchInputRef = useRef<HTMLInputElement | null>(null);
  const lastSyncedQueryRef = useRef(urlQuery ?? "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersFromUrl: CatalogFiltersValue = {
    ...EMPTY_CATALOG_FILTERS,
    genres: (urlGenres ?? "").split(",").filter(Boolean).slice(0, 20),
    status: urlStatus ?? EMPTY_CATALOG_FILTERS.status,
    yearFrom: urlFrom === undefined ? "" : String(urlFrom),
    yearTo: urlTo === undefined ? "" : String(urlTo),
    minRating: urlRating ?? 0,
    type: urlKind ?? EMPTY_CATALOG_FILTERS.type,
    ageRating: urlAge ?? EMPTY_CATALOG_FILTERS.ageRating,
  };
  const [draftFilters, setDraftFilters] = useState<CatalogFiltersValue>(filtersFromUrl);
  const [activeFilters, setActiveFilters] = useState<CatalogFiltersValue>(filtersFromUrl);
  const [sortBy, setSortBy] = useState(urlSort ?? "rating");
  const [catalogPage, setCatalogPage] = useState(urlPage ?? 1);
  const [popularPage, setPopularPage] = useState(1);
  const [newReleasesPage, setNewReleasesPage] = useState(1);
  const [announcementsPage, setAnnouncementsPage] = useState(1);
  const [airingPage, setAiringPage] = useState(1);
  const [collection, setCollection] = useState<string | null>(urlCollection ?? null);
  const pendingCollectionNavigationRef = useRef<string | null>(null);

  useEffect(() => {
    try { clearAnimeNavigationOrigin(window.sessionStorage); } catch { /* Storage can be unavailable in restricted browser contexts. */ }
  }, []);

  useEffect(() => {
    const openAuth = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: unknown }>).detail;
      setViewRaw(detail?.mode === "register" ? "register" : "login");
    };
    window.addEventListener("yume-open-auth", openAuth);
    try {
      const intent = window.sessionStorage.getItem("yume-auth-intent-v1");
      if (intent === "login" || intent === "register") {
        window.sessionStorage.removeItem("yume-auth-intent-v1");
        setViewRaw(intent);
      }
    } catch {
      // An auth button on this page still works when sessionStorage is disabled.
    }
    return () => window.removeEventListener("yume-open-auth", openAuth);
  }, []);

  const pickRandomAnime = (excludeId?: string): Anime | null => {
    const candidates = ANIME.filter((anime) => anime.id && anime.status !== "Анонс" && anime.kodikAvailable !== false);
    if (!candidates.length) return null;
    const withoutPrevious = excludeId ? candidates.filter((anime) => anime.id !== excludeId) : candidates;
    const pool = withoutPrevious.length ? withoutPrevious : candidates;
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  };
  const openRandomAnime = () => {
    const selected = pickRandomAnime(randomAnime?.id);
    setRandomAnime(selected);
    setView("random-anime");
  };
  useEffect(() => {
    if (view === "random-anime" && !randomAnime && ANIME.length > 0) setRandomAnime(pickRandomAnime());
  }, [view, randomAnime, ANIME]);

  const setView = (v: View, selectedAdminUserId?: string) => {
    pendingCollectionNavigationRef.current = null;
    setAdminUserId(v === "profile" ? selectedAdminUserId ?? null : null);
    setNewsDetailOpen(false);
    if (v === "history") {
      void navigate({ to: "/history" });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    telegramHapticImpact("light");
    if (v === view) window.dispatchEvent(new Event("yume-reset-current-tab"));
    if (v === "login" || v === "register") {
      setViewRaw(v);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    // Keep the URL as the single source of truth for paged catalog data.
    // Tapping Home is also a quick way out of search results: restore the default home state.
    if (v === "home") {
      setQuery("");
      setSubmittedQuery("");
      setDraftFilters(EMPTY_CATALOG_FILTERS);
      setActiveFilters(EMPTY_CATALOG_FILTERS);
      setFiltersOpen(false);
      setCatalogPage(1);
    }
    // Re-tapping the Catalog tab clears its query and returns to the full catalog.
    if (v === "collections") setCollection(null);
    if (v === "catalog") {
      setCatalogQuery("");
      setCatalogPage(1);
      setDraftFilters(EMPTY_CATALOG_FILTERS);
      setActiveFilters(EMPTY_CATALOG_FILTERS);
      setFiltersOpen(false);
    }

    setViewRaw(v);
    if (v === "popular") setPopularPage(1);
    if (v === "new-releases") setNewReleasesPage(1);
    if (v === "announcements") setAnnouncementsPage(1);
    if (v === "airing") setAiringPage(1);
    // Persist the selected section in the URL so refreshing the page keeps the same view.
    navigate({ to: getAppSectionPath(v), search: { section: getAppSectionQuery(v), collection: undefined, q: undefined, page: undefined, sort: undefined, genres: undefined, status: undefined, from: undefined, to: undefined, rating: undefined, kind: undefined, age: undefined, lang: v === "catalog" ? language : undefined } });
    // Section navigation should not wait for a long smooth-scroll animation.
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  useEffect(() => {
    if (telegramDetectionComplete && view === "support" && !isTelegramMiniApp) {
      setViewRaw("home");
      void navigate({ to: "/" });
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [telegramDetectionComplete, isTelegramMiniApp, view, navigate]);

  useEffect(() => {
    const backButton = getTelegramWebApp()?.BackButton;
    if (!backButton || !isTelegramMiniApp) return;

    const hasLocalBackAction = view === "support" || view === "random-anime";
    const shouldShowBack = shouldShowTelegramBackButton(
      routeLocation.pathname,
      routeLocation.searchStr,
      hasLocalBackAction,
    );
    if (shouldShowBack) backButton.show();
    else backButton.hide();

    if (!hasLocalBackAction) return;
    const handleTelegramBack = (event: Event) => {
      event.preventDefault();
      setViewRaw("home");
      void navigate({ to: "/", search: { section: "home" } });
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("yume-telegram-back", handleTelegramBack);
    return () => window.removeEventListener("yume-telegram-back", handleTelegramBack);
  }, [isTelegramMiniApp, view, navigate, routeLocation.pathname, routeLocation.searchStr]);

  const openCollection = (id: string) => {
    pendingCollectionNavigationRef.current = id;
    setCollection(id);
    setCatalogPage(1);
    setViewRaw("collections");
    void navigate({ to: "/catalog", search: { section: "collections", collection: id, page: undefined } });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const returnToCollections = () => {
    pendingCollectionNavigationRef.current = null;
    setCollection(null);
    setCatalogPage(1);
    void navigate({ to: "/catalog", search: { section: "collections", collection: undefined, page: undefined } });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const changeCollectionPage = (page: number) => {
    if (!activeCollection) return;
    setCatalogPage(page);
    void navigate({ to: "/catalog", replace: true, search: { section: "collections", collection: activeCollection.id, page } });
    window.requestAnimationFrame(() => document.getElementById("collection-anime-list")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const select = (anime: Anime) => {
    pendingCollectionNavigationRef.current = null;
    try { markAnimeNavigationOrigin(window.sessionStorage); } catch { /* Native history remains the fallback. */ }
    if (view === "catalog") {
      try {
        window.sessionStorage.setItem(CATALOG_RETURN_STORAGE_KEY, serializeCatalogReturnState({
          section: "catalog",
          q: urlQuery,
          page: urlPage,
          sort: urlSort,
          genres: urlGenres,
          status: urlStatus,
          from: urlFrom,
          to: urlTo,
          rating: urlRating,
          kind: urlKind,
          age: urlAge,
          lang: urlLang,
        }, window.scrollY));
      } catch {
        // Navigation still works if browser storage is unavailable.
      }
    }
    void navigate({ to: "/anime/$animeId", params: { animeId: anime.id } });
  };

  const handleAuthComplete = useCallback(async () => {
    setTelegramAuthError("");
    try {
      const response = await fetch("/api/telegram/init-data", { credentials: "same-origin", cache: "no-store" });
      const result = await response.json().catch(() => ({})) as { authenticated?: boolean; user?: { id?: string } };
      if (!response.ok || result.authenticated !== true || !result.user?.id) throw new Error("Session could not be confirmed");
      await syncTelegramLibrary(result.user.id);
      setProfileStorageAuthenticated(true);
      setTelegramAuthReady(true);
      setTelegramConsentRequired(false);
      setTelegramConsentPending(false);
      setViewRaw("profile");
      navigate({ to: "/profile", search: { section: undefined, q: undefined, page: undefined, sort: undefined, genres: undefined, status: undefined, from: undefined, to: undefined, rating: undefined, kind: undefined, age: undefined } });
    } catch {
      setTelegramAuthError(language === "ru"
        ? "Вход выполнен не полностью: не удалось загрузить аккаунт. Обнови страницу и попробуй снова."
        : "Sign-in did not finish: account data could not be loaded. Refresh and try again.");
    }
  }, [language, navigate]);
  const availableGenres = useMemo(() => catalogFacets?.genres ?? Array.from(new Set(ANIME.flatMap(a => a.genres))).sort((a,b)=>a.localeCompare(b,"ru")), [ANIME,catalogFacets]);
  const availableStatuses = useMemo(() => { if (catalogFacets) return catalogFacets.statuses; const found = new Set(ANIME.map(a=>a.status)); const order=["Онгоинг","Анонс","Вышел","Неизвестно"]; return Array.from(found).sort((a,b)=>order.indexOf(a)-order.indexOf(b)); }, [ANIME,catalogFacets]);
  const availableTypes = useMemo(() => catalogFacets?.types ?? Array.from(new Set(ANIME.map(a=>a.kind?.trim() || (a.episodes===1 ? "Фильм":"TV")))).filter(Boolean).sort((a,b)=>a.localeCompare(b,"ru")), [ANIME,catalogFacets]);
  const availableAgeRatings = useMemo(() => { const values = catalogFacets ? catalogFacets.ageRatings.map((rating) => rating === "Без ограничений" ? "0+" : rating) : ANIME.map((anime) => normalizeAnimeAgeRating(anime).ageRating).filter((value): value is string => Boolean(value)); const order=["0+","12+","16+","18+"]; return Array.from(new Set(values)).sort((a,b)=>order.indexOf(a)-order.indexOf(b)); }, [ANIME,catalogFacets]);
  const catalogYearRange = useMemo(() => { if (catalogFacets) return {min:catalogFacets.yearMin,max:catalogFacets.yearMax}; const years=ANIME.map(a=>a.year).filter(y=>Number.isFinite(y)&&y>0); return {min:years.length?Math.min(...years):1900,max:years.length?Math.max(...years):new Date().getFullYear()}; }, [ANIME,catalogFacets]);
  // Apply catalogue text search only after form submission, matching the URL state.
  // Typing into the input should not repeatedly scan and sort the full catalogue.
  const searchText = view === "catalog" ? (urlQuery ?? "").trim() : view === "home" ? submittedQuery.trim() : "";
  const catalogResults = useMemo(
    () => filterAndSortCatalog(ANIME, searchText, activeFilters, sortBy, language, displayGenre),
    [ANIME, searchText, activeFilters, sortBy, language],
  );
  const catalogPageSize = 20;
  const totalCatalogPages = getCatalogPageCount(catalogResults.length, catalogPageSize);
  const visibleCatalogResults = paginateCatalog(catalogResults, catalogPage, catalogPageSize);
  useEffect(() => {
    if (view !== "catalog") return;
    const routeQuery = urlQuery ?? "";
    const routeSort = urlSort ?? "rating";
    if (sortBy !== routeSort) setSortBy(routeSort);
    const routeFilters = filtersFromUrl;
    setActiveFilters(current => JSON.stringify(current) === JSON.stringify(routeFilters) ? current : routeFilters);
    setDraftFilters(current => JSON.stringify(current) === JSON.stringify(routeFilters) ? current : routeFilters);
  }, [view, urlQuery, urlSort, urlGenres, urlStatus, urlFrom, urlTo, urlRating, urlKind, urlAge]);
  useEffect(() => {
    if (view !== "catalog") return;
    let scrollY = 0;
    try {
      const raw = window.sessionStorage.getItem(CATALOG_SCROLL_RESTORE_STORAGE_KEY);
      if (raw === null) return;
      window.sessionStorage.removeItem(CATALOG_SCROLL_RESTORE_STORAGE_KEY);
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) scrollY = Math.floor(parsed);
    } catch {
      return;
    }
    if (scrollY <= 0) return;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "auto" }));
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [view, loadedCatalogPage]);

  const activeFilterCount = activeFilters.genres.length +
    Number(activeFilters.status !== "Любой") + Number(activeFilters.yearFrom !== "") +
    Number(activeFilters.yearTo !== "") + Number(activeFilters.minRating > 0) +
    Number(activeFilters.type !== "Любой") + Number(activeFilters.ageRating !== "Любой");
  const searching = view === "home" && (submittedQuery.length > 0 || activeFilterCount > 0);
  const needsFullCatalog = ["popular", "new-releases", "announcements", "airing"].includes(view) ||
    (view === "home" && (Boolean(submittedQuery.trim()) || activeFilterCount > 0 || filtersOpen));
  // Searches and filters operate on the dataset returned from D1.
  // Do not poll Shikimori or trigger imports during normal user navigation.
  const hasCatalogSnapshot = catalogMode === "full" || catalogAnime.length > 0;
  const catalogDataPending = (view === "catalog" || needsFullCatalog) && !hasCatalogSnapshot && catalogLoadState !== "error";
  useEffect(() => {
    if (view !== "catalog" && !needsFullCatalog) return;
    if (apiError) {
      setCatalogLoadState("error");
      setCatalogLoadError(apiError);
    } else if (hasCatalogSnapshot) {
      setCatalogLoadState("loaded");
      setCatalogLoadError(null);
    } else {
      setCatalogLoadState("loading");
      setCatalogLoadError(null);
    }
  }, [apiError, view, needsFullCatalog, hasCatalogSnapshot]);

  const writeCatalogUrl = (overrides: { q?: string; page?: number; sort?: string; genres?: string; status?: string; from?: number; to?: number; rating?: number; kind?: string; age?: string } = {}) => {
    const has = (key: keyof typeof overrides) => Object.prototype.hasOwnProperty.call(overrides, key);
    const genres = has("genres") ? overrides.genres : activeFilters.genres.join(",") || undefined;
    const status = has("status") ? overrides.status : activeFilters.status !== EMPTY_CATALOG_FILTERS.status ? activeFilters.status : undefined;
    const from = has("from") ? overrides.from : activeFilters.yearFrom.trim() ? Number(activeFilters.yearFrom) : undefined;
    const to = has("to") ? overrides.to : activeFilters.yearTo.trim() ? Number(activeFilters.yearTo) : undefined;
    const rating = has("rating") ? overrides.rating : activeFilters.minRating || undefined;
    const kind = has("kind") ? overrides.kind : activeFilters.type !== EMPTY_CATALOG_FILTERS.type ? activeFilters.type : undefined;
    const age = has("age") ? overrides.age : activeFilters.ageRating !== EMPTY_CATALOG_FILTERS.ageRating ? activeFilters.ageRating : undefined;
    const q = has("q") ? overrides.q : view === "catalog" ? urlQuery || undefined : view === "home" ? submittedQuery.trim() || undefined : undefined;
    void navigate({ to: view === "catalog" ? "/catalog" : "/", replace: true, search: {
      section: view === "catalog" || view === "home" ? undefined : view,
      q: q || undefined,
      page: overrides.page ?? catalogPage,
      sort: has("sort") ? overrides.sort : sortBy !== "rating" ? sortBy : undefined,
      genres: genres || undefined,
      status: status || undefined,
      from: from || undefined,
      to: to || undefined,
      rating: rating || undefined,
      kind: kind || undefined,
      age: age || undefined,
      lang: view === "catalog" ? language : undefined,
    } });
  };
  useEffect(() => {
    if (view !== "catalog" || catalogPage <= totalCatalogPages) return;
    const page = totalCatalogPages;
    setCatalogPage(page);
    void navigate({ to: "/catalog", replace: true, search: {
      section: undefined,
      q: urlQuery,
      page,
      sort: urlSort,
      genres: urlGenres,
      status: urlStatus,
      from: urlFrom,
      to: urlTo,
      rating: urlRating,
      kind: urlKind,
      age: urlAge,
      lang: language,
    } });
  }, [view, catalogPage, totalCatalogPages, navigate, urlQuery, urlSort, urlGenres, urlStatus, urlFrom, urlTo, urlRating, urlKind, urlAge, language]);

  useEffect(() => {
    if (view !== "catalog" || (urlLang ?? "ru") === language) return;
    void navigate({ to: "/catalog", replace: true, search: {
      section: undefined, q: urlQuery, page: urlPage, sort: urlSort,
      genres: urlGenres, status: urlStatus, from: urlFrom, to: urlTo,
      rating: urlRating, kind: urlKind, age: urlAge, lang: language,
    } });
  }, [view, language, urlLang, urlQuery, urlPage, urlSort, urlGenres, urlStatus, urlFrom, urlTo, urlRating, urlKind, urlAge, navigate]);
  
  const submitHomeSearch = () => {
    const nextQuery = query.trim();
    setQuery(nextQuery);
    setSubmittedQuery(nextQuery);
    setCatalogPage(1);
    writeCatalogUrl({ q: nextQuery || undefined, page: 1 });
  };
  const submitCatalogSearch = () => {
    const nextQuery = catalogQuery.trim();
    setCatalogQuery(nextQuery);
    setCatalogPage(1);
    catalogSearchInputRef.current?.blur();
    writeCatalogUrl({ q: nextQuery || undefined, page: 1 });
  };
  const applyCatalogFilters = () => {
    const next = { ...draftFilters, genres: [...draftFilters.genres] };
    setActiveFilters(next);
    setCatalogPage(1);
    setFiltersOpen(false);
    writeCatalogUrl({ page: 1, genres: next.genres.join(",") || undefined, status: next.status !== EMPTY_CATALOG_FILTERS.status ? next.status : undefined, from: next.yearFrom.trim() ? Number(next.yearFrom) : undefined, to: next.yearTo.trim() ? Number(next.yearTo) : undefined, rating: next.minRating || undefined, kind: next.type !== EMPTY_CATALOG_FILTERS.type ? next.type : undefined, age: next.ageRating !== EMPTY_CATALOG_FILTERS.ageRating ? next.ageRating : undefined });
  };
  const resetCatalogFilters = () => {
    setDraftFilters(EMPTY_CATALOG_FILTERS);
    setActiveFilters(EMPTY_CATALOG_FILTERS);
    setCatalogPage(1);
    writeCatalogUrl({ page: 1, genres: undefined, status: undefined, from: undefined, to: undefined, rating: undefined, kind: undefined, age: undefined });
  };
  const activeCollection = COLLECTIONS.find((c) => c.id === collection);
  const activeCollectionResults = useMemo(
    () => activeCollection ? getCollectionAnime(ANIME, activeCollection.genres) : [],
    [activeCollection, ANIME],
  );
  const totalCollectionTitles = activeCollectionResults.length;
  const totalCollectionPages = getCatalogPageCount(totalCollectionTitles, 20);
  const activeCollectionAnime = activeCollection
    ? paginateCatalog(activeCollectionResults, catalogPage, 20)
    : [];
  const shouldBuildHomeShelves = view === "home" && !searching;
  const newReleaseAnime = useMemo(() => {
    if (!shouldBuildHomeShelves && view !== "new-releases") return [];
    return (sectionFeeds?.newReleases ?? ANIME.filter((anime) => isNewRelease(anime)))
      .slice()
      .sort((a, b) => (b.airedOn ?? "").localeCompare(a.airedOn ?? "") || (b.rating ?? -1) - (a.rating ?? -1));
  }, [sectionFeeds, ANIME, shouldBuildHomeShelves, view]);
  const newReleaseCards = newReleaseAnime.slice(0, 12);
  const totalNewReleasesPages = Math.max(1, Math.ceil(newReleaseAnime.length / catalogPageSize));
  const visibleNewReleaseAnime = newReleaseAnime.slice((newReleasesPage - 1) * catalogPageSize, newReleasesPage * catalogPageSize);

  const sortedPopularAnime = useMemo(() => {
    if (!shouldBuildHomeShelves && view !== "popular") return [];
    const source = popularAnime.length ? popularAnime : ANIME;
    return source
      .filter((anime) => (anime.rating ?? 0) >= 8)
      .slice()
      .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
  }, [popularAnime, ANIME, shouldBuildHomeShelves, view]);
  const popularCards = sortedPopularAnime.slice(0, 12);
  const totalPopularPages = Math.max(1, Math.ceil(sortedPopularAnime.length / catalogPageSize));
  const visiblePopularAnime = sortedPopularAnime.slice((popularPage - 1) * catalogPageSize, popularPage * catalogPageSize);

  const announcementAnime = useMemo(() => {
    if (!shouldBuildHomeShelves && view !== "announcements") return [];
    return sectionFeeds
      ? sectionFeeds.announcements
      : ANIME
        .filter((anime) => isUpcomingAnnouncement(anime))
        .sort((a, b) => {
          const aDate = getExactReleaseDate(a.airedOn);
          const bDate = getExactReleaseDate(b.airedOn);
          if (aDate && bDate) return aDate.localeCompare(bDate);
          if (aDate) return -1;
          if (bDate) return 1;
          return a.year - b.year || (b.rating ?? -1) - (a.rating ?? -1);
        });
  }, [sectionFeeds, ANIME, shouldBuildHomeShelves, view]);
  const announcementCards = announcementAnime.slice(0, 12);
  const totalAnnouncementsPages = Math.max(1, Math.ceil(announcementAnime.length / catalogPageSize));
  const visibleAnnouncementAnime = announcementAnime.slice((announcementsPage - 1) * catalogPageSize, announcementsPage * catalogPageSize);

  const airingAnime = useMemo(() => {
    if (!shouldBuildHomeShelves && view !== "airing") return [];
    return sectionFeeds
      ? sectionFeeds.airing
      : ANIME
        .filter((anime) => anime.status === "Онгоинг")
        .sort((a, b) => (b.airedOn ?? "").localeCompare(a.airedOn ?? "") || b.year - a.year);
  }, [sectionFeeds, ANIME, shouldBuildHomeShelves, view]);
  const airingCards = airingAnime.slice(0, 12);
  const totalAiringPages = Math.max(1, Math.ceil(airingAnime.length / catalogPageSize));
  const visibleAiringAnime = airingAnime.slice((airingPage - 1) * catalogPageSize, airingPage * catalogPageSize);
  const unreadNotificationCount = notificationStateLoaded && notificationRemoteAccount
    ? notificationItems.filter((item) => !notificationReadIds.includes(item.id) && !notificationDismissedIds.includes(item.id)).length
    : 0;
  const isMangaDetailRoute = routeLocation.pathname.startsWith("/manga/");
  const isAnimeDetailRoute = routeLocation.pathname.startsWith("/anime/");
  const navigateBackFromAnime = () => {
    try {
      if (canReturnToAnimeOrigin(window.sessionStorage, window.history.length, document.referrer, window.location.origin)) {
        window.history.back();
        return;
      }
      const saved = parseCatalogReturnState(window.sessionStorage.getItem(CATALOG_RETURN_STORAGE_KEY));
      if (saved) {
        window.sessionStorage.removeItem(CATALOG_RETURN_STORAGE_KEY);
        window.sessionStorage.setItem(CATALOG_SCROLL_RESTORE_STORAGE_KEY, String(saved.scrollY));
        void navigate({ to: "/catalog", search: { ...saved.search, section: undefined } });
        return;
      }
    } catch {
      // Fall back to the catalogue when browser history or storage is unavailable.
    }
    void navigate({ to: "/catalog" });
  };

  return (
    <div className="relative isolate min-h-screen pb-8 yubera-with-bottom-nav">
      {!isMangaDetailRoute && (
        <Header
          setView={isAnimeDetailRoute ? navigateBackFromAnime : setView}
          unreadNotificationCount={unreadNotificationCount}
          variant={isAnimeDetailRoute ? "detail" : "app"}
        />
      )}
      {!isMangaDetailRoute && !isAnimeDetailRoute && <div className="relative z-10">
      
      {isTelegramMiniApp && telegramConsentRequired && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-background/85 px-4 py-6 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="telegram-consent-title">
          <section className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl sm:p-8">
            <h2 id="telegram-consent-title" className="text-xl font-bold">{language === "ru" ? "Добро пожаловать в Yubera" : "Welcome to Yubera"}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {language === "ru"
                ? "Чтобы создать аккаунт и сохранять твои данные, Yubera будет обрабатывать Telegram ID и имя профиля в соответствии с "
                : "To create your account and save your data, Yubera will process your Telegram ID and profile name under the "}
              <button type="button" onClick={() => { setTelegramConsentPending(true); setTelegramConsentRequired(false); setView("privacy-policy"); }} className="font-semibold text-primary underline underline-offset-4">
                {language === "ru" ? "Политикой конфиденциальности" : "Privacy Policy"}
              </button>.
            </p>
            {telegramAuthError && <p role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-foreground">{telegramAuthError}</p>}
            <button type="button" onClick={acceptTelegramConsent} disabled={telegramConsentSubmitting} className="mt-5 flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60">
              {telegramConsentSubmitting
                ? (language === "ru" ? "Создаём аккаунт…" : "Creating account…")
                : (language === "ru" ? "Согласен и продолжить" : "Agree and continue")}
            </button>
          </section>
        </div>
      )}
      {isTelegramMiniApp && telegramAuthError && !telegramConsentRequired && (
        <div role="alert" className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-lg rounded-xl border border-destructive/30 bg-background/95 px-4 py-3 text-sm text-foreground shadow-xl">{telegramAuthError}</div>
      )}

      {apiError && view !== "privacy-policy" && (
        <div role="alert" className="mx-4 mt-20 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 md:mx-10">
          {t("source.errorBanner")}
        </div>
      )}

      {view === "login" || view === "register" ? (
        <AuthPage
          key={view}
          mode={view}
          language={language}
          onModeChange={(mode) => setView(mode)}
          onPrivacy={() => { window.open("/?section=privacy-policy", "_blank", "noopener,noreferrer"); }}
          onRules={() => { window.open("/?section=rules", "_blank", "noopener,noreferrer"); }}
          onComplete={handleAuthComplete}
        />
      ) : searching ? (
        <main id="main-content" className="yubera-with-bottom-nav yubera-home-search-results px-3 pb-8 pt-0 sm:px-4 md:px-6 lg:px-8">
          <div className="mb-6 flex items-center justify-between">
            <h1 className="text-xl font-semibold">{submittedQuery ? `${t("catalog.results")}: «${submittedQuery}»` : t("catalog.filterResults")} <span className="text-muted-foreground">· {catalogDataPending ? "…" : catalogResults.length}</span></h1>
            <button onClick={() => { setQuery(""); setSubmittedQuery(""); setDraftFilters(EMPTY_CATALOG_FILTERS); setActiveFilters(EMPTY_CATALOG_FILTERS); setFiltersOpen(false); setCatalogPage(1); }} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><X className="h-4 w-4" />{t("catalog.reset")}</button>
          </div>
          {catalogDataPending ? (
            <CatalogSkeleton count={8} />
          ) : (
            <>
              {catalogLoadState === "error" && (
                <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                  <span>{t("catalog.loadError")}</span>
                  <button type="button" onClick={() => { void router.invalidate(); }} className="rounded-lg border border-amber-100/20 px-3 py-1.5 font-semibold hover:bg-amber-100/10">{t("home.retry")}</button>
                </div>
              )}
              <Grid items={visibleCatalogResults} onSelect={select} empty={t("catalog.noResultsFormal")} />
              {catalogResults.length > 0 && (
                <PageNavigation
                  page={catalogPage}
                  totalPages={totalCatalogPages}
                  onPageChange={(nextPage) => { setCatalogPage(nextPage); writeCatalogUrl({ page: nextPage }); }}
                  ariaLabel={t("catalog.pages")}
                  previousLabel={t("catalog.previous")}
                  nextLabel={t("catalog.next")}
                />
              )}
            </>
          )}
        </main>
      ) : view === "random-anime" ? (
        <RandomAnimeScreen anime={randomAnime} onBack={() => setView("home")} telegramMiniApp={isTelegramMiniApp} onOpen={select} onRandom={() => { const next = pickRandomAnime(randomAnime?.id); setRandomAnime(next); return next; }} />
      ) : view === "home" ? (
        <HomeExperience
          animeList={ANIME}
          popular={popularCards}
          newReleases={newReleaseCards}
          announcements={announcementCards}
          airing={airingCards}
          onSelect={select}
          onSeeAll={setView}
          onOpenCollection={openCollection}
          onSupport={() => {
            if (getTelegramWebApp()?.initData) {
              setView("support");
              return;
            }
            void fetch("/api/telegram/bot-link", { credentials: "same-origin", cache: "force-cache" })
              .then(async (response) => {
                const payload = await response.json().catch(() => ({})) as { url?: string };
                if (!response.ok || !payload.url || !/^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=support$/.test(payload.url)) {
                  throw new Error("Telegram link unavailable");
                }
                window.location.assign(payload.url);
              })
              .catch(() => {
                window.alert(language === "ru"
                  ? "Не удалось открыть Telegram. Попробуйте ещё раз позже."
                  : "Could not open Telegram. Please try again later.");
              });
          }}
          onRandomAnime={openRandomAnime}
          showSupport={true}
        />
      ) : view === "support" ? (
        <SupportPage targetLevel={targetLevel} targetStars={targetStars} />
      ) : view === "notifications" && notificationStateLoaded && !notificationRemoteAccount ? (
        <main id="main-content" className="px-4 pb-12 pt-24 md:px-10 md:pt-24">
          <section className="mx-auto max-w-lg rounded-3xl border border-border bg-card/70 p-6 text-center sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-2xl font-bold">{language === "ru" ? "Уведомления для зарегистрированных пользователей" : "Notifications for registered users"}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {language === "ru" ? "Войди в аккаунт или зарегистрируйся через Telegram, чтобы получать новости и уведомления Yubera." : "Sign in or register through Telegram to receive Yubera news and notifications."}
            </p>
            <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
              <button type="button" onClick={() => setView("login")} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">{language === "ru" ? "Войти" : "Sign in"}</button>
              <button type="button" onClick={() => setView("register")} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-5 py-2.5 text-sm font-semibold hover:bg-accent">{language === "ru" ? "Зарегистрироваться" : "Register"}</button>
            </div>
          </section>
        </main>
      ) : view === "notifications" && !notificationStateLoaded ? (
        <main id="main-content" className="px-4 pb-12 pt-24 md:px-10 md:pt-24" aria-busy="true">
          <div className="mx-auto max-w-lg rounded-3xl border border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">{language === "ru" ? "Проверяем аккаунт…" : "Checking account…"}</div>
        </main>
      ) : view === "notifications" ? (
        <main id="main-content" className="px-4 pb-12 pt-24 md:px-10 md:pt-24">
          <section className="mx-auto max-w-3xl">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-primary"><Bell className="h-5 w-5" /><span className="text-xs font-semibold uppercase tracking-[0.16em]">{language === "ru" ? "Новости Yubera" : "Yubera updates"}</span></div>
                <h1 className="text-3xl font-bold tracking-tight text-foreground">{language === "ru" ? "Уведомления" : "Notifications"}</h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{language === "ru" ? "Здесь собраны новости о новых пользовательских возможностях и функциях Yubera." : "Updates about new user-facing Yubera features and capabilities appear here."}</p>
              </div>
              <button type="button" onClick={markAllNotificationsRead} disabled={notificationActionBusy || notificationItems.filter((item) => !notificationDismissedIds.includes(item.id)).every((item) => notificationReadIds.includes(item.id))} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-semibold text-foreground transition hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-45">
                <CheckCheck className="h-4 w-4" />
                {notificationActionBusy ? (language === "ru" ? "Сохраняю…" : "Saving…") : (language === "ru" ? "Прочитать всё" : "Mark all as read")}
              </button>
            </div>

            <div className="mb-4 flex items-center justify-between rounded-xl border border-border bg-card/50 px-3 py-2.5">
              <span className="text-sm text-muted-foreground">{language === "ru" ? "Всего уведомлений" : "Total notifications"}</span>
              <span className="font-semibold tabular-nums">{notificationItems.filter((item) => !notificationDismissedIds.includes(item.id)).length}</span>
              <span className="text-sm text-muted-foreground">{language === "ru" ? "Непрочитано" : "Unread"}</span>
              <span className={`font-semibold tabular-nums ${notificationItems.some((item) => !notificationReadIds.includes(item.id)) ? "text-red-400" : "text-emerald-400"}`}>{notificationItems.filter((item) => !notificationDismissedIds.includes(item.id) && !notificationReadIds.includes(item.id)).length}</span>
            </div>

            {notificationActionMessage && <p role="status" className="mb-4 rounded-xl border border-border bg-card/60 px-3 py-2.5 text-sm text-muted-foreground">{notificationActionMessage}</p>}

            {notificationItems.every((item) => notificationDismissedIds.includes(item.id)) ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/30 px-5 py-12 text-center">
                <Bell className="mx-auto h-8 w-8 text-muted-foreground" />
                <h2 className="mt-3 font-semibold">{language === "ru" ? "Пока нет уведомлений" : "No notifications yet"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{language === "ru" ? "Когда в Yubera появятся новые функции, новости о них будут здесь." : "Announcements about new Yubera features will appear here."}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {notificationItems.filter((item) => !notificationDismissedIds.includes(item.id)).map((item) => {
                  const unread = !notificationReadIds.includes(item.id);
                  const expanded = expandedNotificationIds.includes(item.id);
                  const swipeOffset = notificationSwipe?.id === item.id ? notificationSwipe.offset : 0;
                  const isDragging = notificationSwipe?.id === item.id && notificationSwipe.dragging;
                  return (
                    <article key={item.id} className={`relative overflow-hidden rounded-2xl border bg-card/50 ${unread ? "border-red-500/35 shadow-[0_0_18px_rgba(239,68,68,0.06)]" : "border-border"}`}>
                      <div className="absolute inset-y-0 right-0 flex w-28 items-center justify-center bg-red-600 text-white">
                        <button type="button" onClick={() => { setNotificationSwipe(null); void dismissNotification(item.id); }} aria-label={language === "ru" ? "Удалить уведомление" : "Delete notification"} className="flex h-full w-full flex-col items-center justify-center gap-1 font-semibold transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white">
                          <X className="h-5 w-5" />
                          <span className="text-xs">{language === "ru" ? "Удалить" : "Delete"}</span>
                        </button>
                      </div>
                      <div
                        onPointerDown={(event) => handleNotificationPointerDown(item.id, event)}
                        onPointerMove={(event) => handleNotificationPointerMove(item.id, event)}
                        onPointerUp={(event) => handleNotificationPointerUp(item.id, event)}
                        onPointerCancel={() => { notificationPointerStart.current = null; setNotificationSwipe(null); }}
                        style={{ transform: `translateX(${swipeOffset}px)`, transition: isDragging ? "none" : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)", touchAction: "pan-y" }}
                        className="relative z-10 bg-background p-4 sm:p-5"
                      >
                        <button type="button" onClick={() => toggleNotificationExpanded(item.id)} aria-expanded={expanded} className="flex w-full items-start gap-3 text-left">
                          {item.posterUrl ? (
                            <img src={item.posterUrl} alt="" aria-hidden="true" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} className="aspect-[2/3] w-16 shrink-0 rounded-xl border border-border object-cover sm:w-[76px]" />
                          ) : (
                            <div className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Sparkles className="h-5 w-5" /></div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-semibold leading-snug text-foreground">{item.title[language]}</h2>
                              {unread && <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-400"><span className="h-1.5 w-1.5 rounded-full bg-red-500" />{language === "ru" ? "Новое" : "New"}</span>}
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{new Date(item.publishedAt).toLocaleDateString(language === "ru" ? "ru-RU" : "en-US", { day: "numeric", month: "long", year: "numeric" })}</p>
                            {!expanded && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{item.description[language]}</p>}
                          </div>
                          <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
                        </button>
                        {item.targetUrl && item.id.startsWith("episode-") && <div className={`pt-3 ${item.posterUrl ? "pl-[92px] sm:pl-[104px]" : "pl-[52px]"}`}><button type="button" onClick={() => { const target = item.targetUrl; const safeTarget = normalizeNotificationTarget(target); if (safeTarget) window.location.assign(safeTarget); }} className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90">{language === "ru" ? "Перейти к тайтлу" : "Go to title"}</button></div>}
                        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                          <div className="overflow-hidden">
                            <p className={`whitespace-pre-line pt-3 text-sm leading-relaxed text-foreground/85 ${item.posterUrl ? "pl-[92px] sm:pl-[104px]" : "pl-[52px]"}`}>{item.description[language]}</p>
                            {item.targetUrl && !item.id.startsWith("episode-") && <div className="pl-[52px] pt-3"><button type="button" onClick={() => { const target = item.targetUrl; const safeTarget = normalizeNotificationTarget(target); if (safeTarget) window.location.assign(safeTarget); }} className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90">{language === "ru" ? "Открыть" : "Open"}</button></div>}
                            <div className="flex justify-end pl-[52px] pt-3">
                              <button type="button" onClick={() => { setNotificationSwipe(null); void dismissNotification(item.id); }} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-red-500/10 hover:text-red-400">
                                <X className="h-3.5 w-3.5" />{language === "ru" ? "Удалить уведомление" : "Delete notification"}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      ) : view === "popular" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <SectionBanner title={t("home.popular")} />
          {catalogDataPending ? (
            <CatalogSkeleton count={12} />
          ) : (
            <>
              <Grid items={visiblePopularAnime} onSelect={select} empty={t("catalog.noResultsFormal")} />
              <PageNavigation
                page={popularPage}
                totalPages={totalPopularPages}
                onPageChange={setPopularPage}
                ariaLabel={t("home.popular")}
                previousLabel={t("catalog.previous")}
                nextLabel={t("catalog.next")}
              />
            </>
          )}
        </main>
      ) : view === "new-releases" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <SectionBanner title={t("home.newReleases")} subtitle={t("home.newReleasesDescription")} />
          {catalogDataPending ? (
            <CatalogSkeleton count={12} />
          ) : (
            <>
              <Grid items={visibleNewReleaseAnime} onSelect={select} empty={t("home.noNewReleases")} />
              <PageNavigation
                page={newReleasesPage}
                totalPages={totalNewReleasesPages}
                onPageChange={setNewReleasesPage}
                ariaLabel={t("home.newReleases")}
                previousLabel={t("catalog.previous")}
                nextLabel={t("catalog.next")}
              />
            </>
          )}
        </main>
      ) : view === "announcements" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <SectionBanner title={t("home.announcements")} subtitle={t("home.announcementsDescription")} />
          {catalogDataPending ? (
            <CatalogSkeleton count={12} />
          ) : (
            <>
              <Grid items={visibleAnnouncementAnime} onSelect={select} empty={t("home.noAnnouncements")} />
              <PageNavigation
                page={announcementsPage}
                totalPages={totalAnnouncementsPages}
                onPageChange={setAnnouncementsPage}
                ariaLabel={t("home.announcements")}
                previousLabel={t("catalog.previous")}
                nextLabel={t("catalog.next")}
              />
            </>
          )}
        </main>
      ) : view === "airing" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <SectionBanner title={t("home.airing")} subtitle={t("home.airingDescription")} />
          {catalogDataPending ? (
            <CatalogSkeleton count={12} />
          ) : (
            <>
              <Grid items={visibleAiringAnime} onSelect={select} empty={t("home.noAiring")} />
              <PageNavigation
                page={airingPage}
                totalPages={totalAiringPages}
                onPageChange={setAiringPage}
                ariaLabel={t("home.airing")}
                previousLabel={t("catalog.previous")}
                nextLabel={t("catalog.next")}
              />
            </>
          )}
        </main>
      ) : view === "catalog" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <div className="mb-5 mt-1 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-black tracking-tight text-foreground sm:text-4xl">{catalogContentMode === "manga" ? (language === "ru" ? "Манга" : "Manga") : (language === "ru" ? "Аниме" : "Anime")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{catalogContentMode === "manga" ? (language === "ru" ? "Каталог историй" : "Manga catalogue") : (language === "ru" ? "Каталог аниме" : "Anime catalogue")}</p>
            </div>
            <div role="group" aria-label={language === "ru" ? "Режим каталога" : "Catalog mode"} className="relative grid h-11 w-full max-w-[420px] grid-cols-2 rounded-xl border border-border bg-card/80 p-1">
                <span aria-hidden="true" className={`absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-lg bg-primary shadow-[0_2px_12px_rgba(244,119,36,0.28)] transition-transform duration-300 ease-out ${catalogContentMode === "manga" ? "translate-x-[calc(100%+0px)]" : "translate-x-0"}`} />
                <button type="button" aria-pressed={catalogContentMode === "anime"} onClick={() => setCatalogContentMode("anime")} className={`relative z-10 flex items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors duration-200 ${catalogContentMode === "anime" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><Film className="h-4 w-4" />{language === "ru" ? "Аниме" : "Anime"}</button>
                <button type="button" aria-pressed={catalogContentMode === "manga"} onClick={() => setCatalogContentMode("manga")} className={`relative z-10 flex items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors duration-200 ${catalogContentMode === "manga" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><BookOpen className="h-4 w-4" />{language === "ru" ? "Манга" : "Manga"}<span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-blue-400">Beta</span></button>
              </div>
          </div>
          {catalogContentMode === "manga" ? (
            <MangaCatalog language={language} />
          ) : (
          <>
          {catalogLoadState === "error" && (
            <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
              <span>{t("catalog.loadError")}</span>
              <button type="button" onClick={() => { void router.invalidate(); }} className="rounded-lg border border-amber-100/20 px-3 py-1.5 font-semibold hover:bg-amber-100/10">{t("home.retry")}</button>
            </div>
          )}
          <div data-filter-anchor className="relative z-30 mt-5 max-w-xl">
            <form onSubmit={(event) => { event.preventDefault(); submitCatalogSearch(); }} role="search" className="flex h-11 items-center rounded-xl border border-white/10 bg-card shadow-lg shadow-black/10 backdrop-blur-xl focus-within:border-primary/60">
              <Search className="ml-3 h-4 w-4 shrink-0 text-muted-foreground" />
              <input ref={catalogSearchInputRef} value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} disabled={catalogDataPending} placeholder={t("search.placeholder")} aria-label={t("catalog.search")} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground" />
              {catalogQuery && <button type="button" aria-label={t("search.clear")} onClick={() => { setCatalogQuery(""); setCatalogPage(1); catalogSearchInputRef.current?.blur(); writeCatalogUrl({ q: undefined, page: 1 }); }} className="rounded-full p-1.5 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
              <button type="button" disabled={catalogDataPending} onClick={() => { setDraftFilters({ ...activeFilters, genres: [...activeFilters.genres] }); setFiltersOpen((open) => !open); }} aria-label={t("filters.open")} aria-expanded={filtersOpen} data-filter-trigger className={`relative mr-1.5 flex h-8 w-9 shrink-0 items-center justify-center rounded-lg transition ${filtersOpen || activeFilterCount ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <SlidersHorizontal className="h-4 w-4" />
                {activeFilterCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-neon px-1 text-[10px] font-bold text-primary-foreground">{activeFilterCount}</span>}
              </button>
            </form>
            <p className="mt-2 px-1 text-xs text-muted-foreground" role="status" aria-live="polite" aria-atomic="true">
              {catalogDataPending
                ? (language === "ru" ? "Загружаем каталог…" : "Loading catalogue…")
                : language === "ru"
                  ? <>Найдено тайтлов: <span className="font-semibold tabular-nums text-foreground">{catalogResults.length.toLocaleString("ru-RU")}</span></>
                  : <>Titles found: <span className="font-semibold tabular-nums text-foreground">{catalogResults.length.toLocaleString("en-US")}</span></>}
            </p>
            <CatalogFilters open={filtersOpen && !catalogDataPending} draft={draftFilters} setDraft={setDraftFilters} onApply={applyCatalogFilters} onReset={resetCatalogFilters} onClose={() => setFiltersOpen(false)} genres={availableGenres} statuses={availableStatuses} types={availableTypes} ageRatings={availableAgeRatings} yearMin={catalogYearRange.min} yearMax={catalogYearRange.max} />
          </div>
          <div className="mb-5 mt-7 flex flex-wrap items-center justify-end gap-3">
            <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-secondary/80 px-3 text-sm">
              <ArrowDownWideNarrow className="h-4 w-4 text-muted-foreground" />
              <span className="text-muted-foreground max-sm:hidden">{t("catalog.sort")}</span>
              <select value={sortBy} onChange={(event) => { const value = event.target.value; setSortBy(value); setCatalogPage(1); writeCatalogUrl({ sort: value === "rating" ? undefined : value, page: 1 }); }} aria-label={t("catalog.sort")} className="max-w-[145px] bg-transparent text-sm outline-none focus-visible:ring-1 focus-visible:ring-white/40">
                <option value="rating">{t("catalog.sortRating")}</option><option value="popularity">{language==="ru"?"По популярности":"By popularity"}</option><option value="newest">{t("catalog.sortNewest")}</option><option value="oldest">{t("catalog.sortOldest")}</option><option value="title">{t("catalog.sortTitle")}</option>
              </select>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </label>
          </div>
          {(catalogMode !== "full" && catalogMode !== "paged") || (catalogDataPending) ? (
            <CatalogSkeleton count={12} />
          ) : (
            <>
              {catalogLoadState === "error" && (
                <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                  <span>{t("catalog.loadError")}</span>
                  <button type="button" onClick={() => { void router.invalidate(); }} className="rounded-lg border border-amber-100/20 px-3 py-1.5 font-semibold hover:bg-amber-100/10">{t("home.retry")}</button>
                </div>
              )}
              <Grid items={visibleCatalogResults} onSelect={select} empty={ANIME.length === 0 && (apiError || catalogLoadError) ? t("source.catalogUnavailable") : t("catalog.noResults")} />
              {catalogResults.length > 0 && <nav aria-label={t("catalog.pages")} className="mt-8 flex flex-wrap items-center justify-center gap-1.5">
                <button type="button" disabled={catalogPage === 1} onClick={() => { const next = Math.max(1, catalogPage - 1); setCatalogPage(next); writeCatalogUrl({ page: next }); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35">{t("catalog.previous")}</button>
                {Array.from({ length: totalCatalogPages }, (_, index) => index + 1)
                  .filter((page) => page === 1 || page === totalCatalogPages || Math.abs(page - catalogPage) <= 1)
                  .reduce<(number | "ellipsis")[]>((pages, page, index, visible) => {
                    if (index > 0 && page - visible[index - 1]! > 1) pages.push("ellipsis");
                    pages.push(page);
                    return pages;
                  }, [])
                  .map((page, index) => page === "ellipsis"
                    ? <span key={`ellipsis-${index}`} className="px-1 text-muted-foreground">…</span>
                    : <button key={page} type="button" aria-current={catalogPage === page ? "page" : undefined} onClick={() => { setCatalogPage(page); writeCatalogUrl({ page }); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={`h-9 min-w-9 rounded-lg border px-3 text-sm transition ${catalogPage === page ? "border-primary/70 bg-primary/20 text-foreground" : "border-border hover:bg-accent"}`}>{page}</button>)}
                <button type="button" disabled={catalogPage === totalCatalogPages} onClick={() => { const next = Math.min(totalCatalogPages, catalogPage + 1); setCatalogPage(next); writeCatalogUrl({ page: next }); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="h-9 rounded-lg border border-border px-3 text-sm transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35">{t("catalog.next")}</button>
              </nav>}
            </>
          )}
          </>
          )}
        </main>
      ) : view === "collections" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          {activeCollection ? (
            <>
              <button type="button" onClick={returnToCollections} className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-muted-foreground transition hover:text-primary">
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />{t("collections.all")}
              </button>
              <section className="yubera-collection-detail-header" aria-labelledby="collection-detail-title">
                <h1 id="collection-detail-title">{t((`collection.${activeCollection.id}.title`) as TranslationKey)}</h1>
                <p>{t((`collection.${activeCollection.id}.subtitle`) as TranslationKey)}</p>
                <span className="yubera-collection-detail-count"><Layers aria-hidden="true" />{totalCollectionTitles} {language === "ru" ? "тайтлов" : "titles"}</span>
              </section>
              <div id="collection-anime-list" className="yubera-collection-anime-anchor">
                <Grid items={activeCollectionAnime} onSelect={select} empty={t("collections.empty")} />
              </div>
              {totalCollectionTitles > 0 && <PageNavigation page={catalogPage} totalPages={totalCollectionPages} onPageChange={changeCollectionPage} ariaLabel={language === "ru" ? "Страницы подборки" : "Collection pages"} previousLabel={t("catalog.previous")} nextLabel={t("catalog.next")} />}
            </>
          ) : (
            <>
              <SectionBanner title={t("collections.title")} subtitle={language === "ru" ? "Подборки аниме по настроению и жанрам" : "Anime collections by mood and genre"} />
              <CollectionsGrid animeList={ANIME} onOpen={openCollection} />
            </>
          )}
        </main>
      ) : view === "my" ? (
        <MyHub animeList={ANIME} onNavigate={setView} onSelect={select} showNotifications unreadNotificationCount={unreadNotificationCount} />
      ) : view === "tracked-titles" ? (
        <TrackedTitlesPage animeList={ANIME} onNavigate={setView} onSelect={select} />
      ) : view === "news" ? (
        <News animeList={ANIME} onDetailChange={setNewsDetailOpen} telegramMiniApp={isTelegramMiniApp} articleId={articleId} onOpenArticle={(id) => void navigate({ to: "/news/$articleId", params: { articleId: id } })} onBackToNews={() => void navigate({ to: "/news" })} />
      ) : view === "profile" ? (
        <Profile animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} isAdmin={isAdmin} onAdmin={() => setView("admin")} telegramMiniApp={isTelegramMiniApp} adminUserId={adminUserId} />
      ) : view === "favorites" ? (
        <Profile key="favorites" initialPanel="favorites" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} telegramMiniApp={isTelegramMiniApp} onBack={() => { setViewRaw("my"); void navigate({ to: "/my", replace: true, search: { section: undefined } }); window.scrollTo({ top: 0, behavior: "auto" }); }} />
      ) : view === "watchlist" ? (
        <Profile key="watchlist" initialPanel="watchlist" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} telegramMiniApp={isTelegramMiniApp} onBack={() => { setViewRaw("my"); void navigate({ to: "/my", replace: true, search: { section: undefined } }); window.scrollTo({ top: 0, behavior: "auto" }); }} />
      ) : view === "privacy" ? (
        <Profile key="privacy" initialPanel="documents" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} />
      ) : view === "privacy-policy" ? (
        <Profile key="privacy-policy" initialPanel="privacy" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} />
      ) : view === "rules" ? (
        <Profile key="rules" initialPanel="rules" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} />
      ) : view === "rights" ? (
        <Profile key="rights" initialPanel="rights" animeList={ANIME} onSelect={select} onCatalog={() => setView("catalog")} />
      ) : view === "admin" ? (
        <main id="main-content" className="yubera-with-bottom-nav mx-auto min-h-[70vh] w-full max-w-[1600px] px-3 pb-8 pt-[78px] sm:px-4 md:px-6 lg:px-8">
          <div className="yume-admin mx-auto max-w-[1600px]">
            <SectionBanner title={language === "ru" ? "Панель администратора" : "Admin panel"} subtitle={language === "ru" ? "Управление функциями и обслуживанием YUBERA" : "Manage YUBERA features and maintenance"} />
            
            {!telegramDetectionComplete || (isTelegramMiniApp && !telegramAuthReady && !telegramAuthError) || (telegramAuthReady && !telegramConsentRequired && !telegramConsentPending && !adminCheckComplete) ? (
              <p role="status" className="rounded-xl border border-border bg-card/60 p-4 text-sm text-muted-foreground">
                {language === "ru" ? "Проверяем права администратора…" : "Checking administrator access…"}
              </p>
            ) : adminPasswordRequired ? (
              <form className="mx-auto grid max-w-md gap-4 rounded-2xl border border-[#FF5A3D]/50 bg-[#101116] p-5 shadow-[0_0_24px_rgba(157,64,245,0.12)]" onSubmit={async event => {
                event.preventDefault();
                if (adminPasswordBusy || !adminPassword) return;
                setAdminPasswordBusy(true);
                setAdminPasswordError("");
                try {
                  const response = await fetch("/api/admin/password", {
                    method: "POST", credentials: "same-origin", cache: "no-store",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ password: adminPassword }),
                  });
                  const result = await response.json().catch(() => ({})) as { isAdmin?: boolean; confirmed?: boolean; error?: string };
                  if (!response.ok || result.isAdmin !== true || result.confirmed !== true) {
                    const message = result.error === "invalid_password"
                      ? (language === "ru" ? "Неверный пароль." : "Incorrect password.")
                      : result.error === "too_many_attempts"
                        ? (language === "ru" ? "Слишком много попыток. Подожди минуту." : "Too many attempts. Wait one minute.")
                        : result.error === "admin_password_not_configured"
                          ? (language === "ru" ? "Пароль не настроен в Cloudflare." : "The password is not configured in Cloudflare.")
                          : (language === "ru" ? "Не удалось подтвердить пароль. Попробуй позже." : "Could not confirm the password. Try again later.");
                    throw new Error(message);
                  }
                  setAdminPassword("");
                  const statusResponse = await fetch("/api/admin/trailers", { credentials: "same-origin", cache: "no-store" });
                  const status = await statusResponse.json().catch(() => ({})) as { isAdmin?: boolean; catalogTotal?: number; catalogWithTrailer?: number; pending?: number; checked?: number; missing?: number; error?: string };
                  if (status.isAdmin !== true) throw new Error(language === "ru" ? "Пароль принят, но панель не смогла загрузиться. Обнови страницу." : "Password accepted, but the panel could not load. Refresh the page.");
                  setIsAdmin(true);
                  setAdminPasswordConfirmed(true);
                  setAdminPasswordRequired(false);
                  setAdminStats({ total: status.catalogTotal ?? 0, pending: status.pending ?? 0, checked: status.checked ?? 0, found: status.catalogWithTrailer ?? 0, missing: status.missing ?? 0 });
                  setAdminCheckComplete(true);
                } catch (error) {
                  setAdminPasswordError(error instanceof Error ? error.message : (language === "ru" ? "Ошибка проверки пароля." : "Password verification failed."));
                } finally {
                  setAdminPasswordBusy(false);
                }
              }}>
                <div>
                  <h2 className="text-lg font-semibold">{language === "ru" ? "Дополнительная защита" : "Additional protection"}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{language === "ru" ? "Подтверди отдельный пароль администратора, чтобы открыть панель. Подтверждение действует 30 минут." : "Enter the separate administrator password to open the panel. Confirmation lasts 30 minutes."}</p>
                </div>
                <label className="grid gap-1.5 text-sm">
                  <span>{language === "ru" ? "Пароль администратора" : "Administrator password"}</span>
                  <input type="password" autoComplete="current-password" required maxLength={1024} value={adminPassword} onChange={event => setAdminPassword(event.target.value)} className="min-h-11 rounded-lg border border-border bg-background px-3 py-2" />
                </label>
                {adminPasswordError && <p role="alert" className="text-sm text-amber-500">{adminPasswordError}</p>}
                <button type="submit" disabled={adminPasswordBusy || !adminPassword} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                  {adminPasswordBusy ? (language === "ru" ? "Проверяем…" : "Verifying…") : (language === "ru" ? "Открыть панель" : "Unlock admin panel")}
                </button>
              </form>
            ) : isAdmin ? (
              <>
              <section className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3" aria-label={language === "ru" ? "Актуальные показатели каталога" : "Current catalog metrics"}>
                <div className="rounded-xl border border-[#22232B] bg-[#101116] p-3">
                  <span className="flex items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#34231F]"><Play className="h-5 w-5 fill-[#FF5A3D] text-[#FF5A3D]"/></span><span className="text-xs text-[#D3C3D7]">{language==="ru"?"Без трейлера":"Missing trailer"}</span></span>
                  <span className="mt-1 block text-xl font-bold tabular-nums text-[#FF5A3D]">{adminStats ? adminStats.missing.toLocaleString(language==="ru"?"ru-RU":"en-US") : "—"}</span>
                </div>
                <div className="rounded-xl border border-[#22232B] bg-[#101116] p-3">
                  <span className="flex items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#0C1F3D]"><Database className="h-5 w-5 text-[#4FC8F3]"/></span><span className="text-xs text-[#C3D3E1]">{language==="ru"?"Всего в каталоге":"Total in catalog"}</span></span>
                  <span className="mt-1 block text-xl font-bold tabular-nums text-[#B8D7FF]">{adminStats ? adminStats.total.toLocaleString(language==="ru"?"ru-RU":"en-US") : "—"}</span>
                </div>
                <div className="rounded-xl border border-[#22232B] bg-[#101116] p-3">
                  <span className="flex items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#0D2621]"><CircleCheck className="h-5 w-5 fill-[#36EBA6] text-[#36EBA6]"/></span><span className="text-xs text-[#C3D8D0]">{language==="ru"?"С трейлером":"With trailer"}</span></span>
                  <span className="mt-1 block text-xl font-bold tabular-nums text-[#36EBA6]">{adminStats ? adminStats.found.toLocaleString(language==="ru"?"ru-RU":"en-US") : "—"}</span>
                </div>
              </section>
              <section className="yume-admin-operations mb-4" aria-label={language === "ru" ? "Состояние операций" : "Operations status"} aria-live="polite">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block text-sm font-semibold">{language === "ru" ? "Состояние операций" : "Operations status"}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{adminOperationRunning ? (language === "ru" ? "Выполняется фоновая или ручная задача" : "A background or manual task is running") : adminOperationPaused ? (language === "ru" ? "Есть задача, ожидающая продолжения" : "A task is waiting to resume") : (language === "ru" ? "Активных операций нет" : "No active operations")}</span>
                  </div>
                  <span className={`yume-admin-status ${adminOperationRunning ? "is-running" : adminOperationPaused || adminOperationMessage ? "is-attention" : "is-idle"}`}>
                    <span className="yume-admin-status-dot" />
                    {adminOperationRunning ? (language === "ru" ? "Выполняется" : "Running") : adminOperationPaused ? (language === "ru" ? "Приостановлено" : "Paused") : adminOperationMessage ? (language === "ru" ? "Есть сообщение" : "Has message") : (language === "ru" ? "Ожидание" : "Idle")}
                  </span>
                </div>
                {adminOperationMessage && <p className="yume-admin-operation-message" role="status">{adminOperationMessage}</p>}
              </section>
              <nav className="yume-admin-nav mb-4" aria-label={language === "ru" ? "Разделы панели" : "Admin sections"}>
                <a href="#admin-trailers">{language === "ru" ? "Трейлеры" : "Trailers"}</a>
                <a href="#admin-notifications" onClick={() => setExpandedAdminSections(current => ({...current,notifications:true}))}>{language === "ru" ? "Уведомления" : "Notifications"}</a>
                <a href="#admin-import" onClick={() => setExpandedAdminSections(current => ({...current,import:true}))}>{language === "ru" ? "Импорт" : "Import"}</a>
                <a href="#admin-deletion" onClick={() => setExpandedAdminSections(current => ({...current,deletion:true}))}>{language === "ru" ? "Удаление" : "Deletion"}</a>
                <a href="#admin-section-refresh" onClick={() => setExpandedAdminSections(current => ({...current,sectionRefresh:true}))}>{language === "ru" ? "Разделы главной" : "Home sections"}</a>
                <a href="#admin-metadata" onClick={() => setExpandedAdminSections(current => ({...current,metadata:true}))}>{language === "ru" ? "Метаданные" : "Metadata"}</a>
                <a href="#admin-quality" onClick={() => setExpandedAdminSections(current => ({...current,quality:true}))}>{language === "ru" ? "Качество" : "Quality"}</a>
                <a href="#admin-maintenance" onClick={() => setExpandedAdminSections(current => ({...current,maintenance:true}))}>{language === "ru" ? "Обслуживание" : "Maintenance"}</a>
                <a href="#admin-audit" onClick={() => setExpandedAdminSections(current => ({...current,audit:true}))}>{language === "ru" ? "Журнал" : "Audit log"}</a>
                <a href="#admin-plus">{language === "ru" ? "YUBERA Plus" : "YUBERA Plus"}</a>
              </nav>
              <section id="admin-trailers" className="yume-admin-trailers mb-4" aria-label={language === "ru" ? "Обновление трейлеров" : "Trailer refresh"}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold">{language === "ru" ? "Трейлеры каталога" : "Catalogue trailers"}</h2>
                    <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Проверяет записи без трейлера через Shikimori и сохраняет найденные YouTube-трейлеры. Каталог и остальные метаданные не перезаписываются." : "Checks titles without trailers through Shikimori and saves found YouTube trailers. Other catalogue metadata is preserved."}</p>
                  </div>
                  <button type="button" onClick={() => void runTrailerUpdate()} disabled={adminRunning || !adminStats || adminStats.missing === 0} className="yume-admin-primary-button">
                    {adminRunning ? (language === "ru" ? "Проверяем…" : "Checking…") : (language === "ru" ? "Найти недостающие трейлеры" : "Find missing trailers")}
                  </button>
                </div>
                <div className="yume-admin-trailer-metrics mt-4">
                  <div><span>{language === "ru" ? "Всего в каталоге" : "Catalogue total"}</span><strong>{adminStats?.total.toLocaleString(language === "ru" ? "ru-RU" : "en-US") ?? "—"}</strong></div>
                  <div><span>{language === "ru" ? "Проверено в очереди" : "Checked in queue"}</span><strong>{adminStats?.checked.toLocaleString(language === "ru" ? "ru-RU" : "en-US") ?? "—"}</strong></div>
                  <div><span>{language === "ru" ? "Осталось проверить" : "Remaining to check"}</span><strong>{adminStats?.pending.toLocaleString(language === "ru" ? "ru-RU" : "en-US") ?? "—"}</strong></div>
                  <div><span>{language === "ru" ? "Без трейлера" : "Missing trailer"}</span><strong>{adminStats?.missing.toLocaleString(language === "ru" ? "ru-RU" : "en-US") ?? "—"}</strong></div>
                </div>
                {adminRunning && trailerQueueTotal > 0 && <div className="mt-4">
                  <div className="mb-1 flex justify-between gap-3 text-xs text-muted-foreground"><span>{language === "ru" ? "Обработка очереди" : "Queue progress"}</span><span>{adminStats?.checked ?? 0} / {trailerQueueTotal}</span></div>
                  <div className="yume-admin-progress" role="progressbar" aria-valuemin={0} aria-valuemax={trailerQueueTotal} aria-valuenow={adminStats?.checked ?? 0}><span style={{width: trailerQueueProgress + "%"}} /></div>
                </div>}
                {adminMessage && <p className="yume-admin-operation-message" role="status">{adminMessage}</p>}
              </section>
              <details open={expandedAdminSections.notifications} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.notifications === isOpen ? current : {...current, notifications: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#22232B] bg-[#101116]" aria-label={language === "ru" ? "Уведомления пользователям" : "User notifications"} id="admin-notifications">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-3"><Bell className="h-5 w-5 text-[#FF764F]"/><span><span className="block font-semibold">{language === "ru" ? "Уведомления пользователям" : "Notify users"}</span><span className="mt-1 block text-xs text-muted-foreground">{language === "ru" ? "Общая или персональная рассылка" : "Broadcast or individual notification"}</span></span></span><ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"/>
                </summary>
                <form className="grid gap-3 border-t border-border/70 p-4" onSubmit={async event => {
                  event.preventDefault();
                  if (!isAdmin || notificationPublishBusy || (notificationRecipientMode === "individual" && !notificationSelectedRecipient)) return;
                  setNotificationPublishBusy(true);
                  setAdminMessage("");
                  try {
                    const response = await fetch("/api/admin-notifications", {
                      method: "POST", credentials: "same-origin", cache: "no-store",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        title: notificationDraftTitle,
                        body: notificationDraftBody,
                        targetUrl: notificationDraftTarget || null,
                        recipientUserId: notificationRecipientMode === "individual" ? notificationSelectedRecipient?.id : null,
                      }),
                    });
                    const payload = await response.json().catch(() => ({})) as {
                      error?: string;
                      notification?: { id: string; title: string; body: string; targetUrl: string | null; recipient?: { displayName: string; username: string | null } | null };
                    };
                    if (!response.ok || !payload.notification) throw new Error(payload.error || "publish_failed");
                    const n = payload.notification;
                    if (notificationRecipientMode === "all") {
                      setNotificationItems(current => [{ id: n.id, publishedAt: new Date().toISOString(), title: { ru: n.title, en: n.title }, description: { ru: n.body, en: n.body }, targetUrl: n.targetUrl, dynamic: true }, ...current]);
                    }
                    setNotificationDraftTitle("");
                    setNotificationDraftBody("");
                    setNotificationDraftTarget("");
                    setAdminMessage(notificationRecipientMode === "individual"
                      ? (language === "ru" ? `Персональное уведомление отправлено пользователю ${n.recipient?.username ? "@" + n.recipient.username : n.recipient?.displayName}.` : `Individual notification sent to ${n.recipient?.username ? "@" + n.recipient.username : n.recipient?.displayName}.`)
                      : (language === "ru" ? "Уведомление опубликовано для всех пользователей." : "Notification published for all users."));
                    setNotificationRecipientMode("all");
                    setNotificationSelectedRecipient(null);
                    setNotificationSearchResults([]);
                    setNotificationUsernameQuery("");
                  } catch {
                    setAdminMessage(language === "ru" ? "Не удалось опубликовать уведомление. Проверь подключение и права администратора." : "Could not publish notification. Check connection and admin access.");
                  } finally { setNotificationPublishBusy(false); }
                }}>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-background p-1">
                    <button type="button" onClick={() => setNotificationRecipientMode("all")} className={`rounded-lg px-3 py-2 text-sm font-medium ${notificationRecipientMode === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{language === "ru" ? "Всем" : "Everyone"}</button>
                    <button type="button" onClick={() => setNotificationRecipientMode("individual")} className={`rounded-lg px-3 py-2 text-sm font-medium ${notificationRecipientMode === "individual" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{language === "ru" ? "Одному пользователю" : "One user"}</button>
                  </div>
                  {notificationRecipientMode === "individual" && (
                    <div className="grid gap-2 rounded-xl border border-border p-3">
                      <label className="grid gap-1 text-sm">
                        <span>{language === "ru" ? "Telegram username пользователя" : "User Telegram username"}</span>
                        <input value={notificationUsernameQuery} onChange={event => { setNotificationUsernameQuery(event.target.value); setNotificationSelectedRecipient(null); setNotificationSearchResults([]); }} maxLength={33} className="rounded-lg border border-border bg-background px-3 py-2" placeholder="@username"/>
                      </label>
                      <button type="button" disabled={notificationSearchBusy || notificationUsernameQuery.trim().replace(/^@/, "").length < 5} onClick={async () => {
                        if (!isAdmin || notificationSearchBusy) return;
                        setNotificationSearchBusy(true);
                        setNotificationSelectedRecipient(null);
                        setAdminMessage("");
                        try {
                          const response = await fetch("/api/admin-notifications?username=" + encodeURIComponent(notificationUsernameQuery.trim()), { credentials: "same-origin", cache: "no-store" });
                          const payload = await response.json().catch(() => ({})) as { error?: string; users?: Array<{ id: string; username: string | null; displayName: string }> };
                          if (!response.ok || !Array.isArray(payload.users)) throw new Error(payload.error || "user_search_failed");
                          setNotificationSearchResults(payload.users);
                          if (!payload.users.length) setAdminMessage(language === "ru" ? "Пользователь с таким username не найден." : "No user found with that username.");
                        } catch {
                          setAdminMessage(language === "ru" ? "Не удалось найти пользователя. Проверь username и попробуй ещё раз." : "Could not find the user. Check the username and try again.");
                        } finally { setNotificationSearchBusy(false); }
                      }} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-50">
                        {notificationSearchBusy ? (language === "ru" ? "Ищем…" : "Searching…") : (language === "ru" ? "Найти пользователя" : "Find user")}
                      </button>
                      {notificationSearchResults.length > 0 && (
                        <div className="grid gap-1">
                          {notificationSearchResults.map(user => (
                            <button key={user.id} type="button" onClick={() => setNotificationSelectedRecipient(user)} className={`rounded-lg border px-3 py-2 text-left text-sm ${notificationSelectedRecipient?.id === user.id ? "border-primary bg-primary/10" : "border-border bg-background"}`}>
                              <span className="block font-medium">{user.username ? "@" + user.username : user.displayName}</span>
                              {user.username && <span className="block text-xs text-muted-foreground">{user.displayName}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                      {notificationSelectedRecipient && <p className="text-xs text-primary">{language === "ru" ? "Получатель: " : "Recipient: "}{notificationSelectedRecipient.username ? "@" + notificationSelectedRecipient.username : notificationSelectedRecipient.displayName}</p>}
                    </div>
                  )}
                  <label className="grid gap-1 text-sm"><span>{language === "ru" ? "Заголовок" : "Title"}</span><input required maxLength={120} value={notificationDraftTitle} onChange={event => setNotificationDraftTitle(event.target.value)} className="rounded-lg border border-border bg-background px-3 py-2" placeholder={language === "ru" ? "Например, технические работы" : "For example, scheduled maintenance"}/></label>
                  <label className="grid gap-1 text-sm"><span>{language === "ru" ? "Текст уведомления" : "Notification message"}</span><textarea required maxLength={2000} rows={4} value={notificationDraftBody} onChange={event => setNotificationDraftBody(event.target.value)} className="resize-y rounded-lg border border-border bg-background px-3 py-2" placeholder={language === "ru" ? "Текст уведомления" : "Notification message"}/></label>
                  <label className="grid gap-1 text-sm"><span>{language === "ru" ? "Ссылка (необязательно)" : "Link (optional)"}</span><input value={notificationDraftTarget} onChange={event => setNotificationDraftTarget(event.target.value)} pattern="(?:\\/(?!\\/).*|https://[^\\s]+)" maxLength={500} className="rounded-lg border border-border bg-background px-3 py-2" placeholder={language === "ru" ? "https://t.me/... или /раздел" : "https://example.com or /section"}/></label>
                  <button type="submit" disabled={notificationPublishBusy || !notificationDraftTitle.trim() || !notificationDraftBody.trim() || (notificationRecipientMode === "individual" && !notificationSelectedRecipient)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                    {notificationPublishBusy ? (language === "ru" ? "Публикуем…" : "Publishing…") : notificationRecipientMode === "individual" ? (language === "ru" ? "Отправить выбранному пользователю" : "Send to selected user") : (language === "ru" ? "Отправить всем пользователям" : "Send to all users")}
                  </button>
                </form>
              </details>
              <MangaImportAdminPanel language={language} />
              <details open={expandedAdminSections.import} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.import === isOpen ? current : {...current, import: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#FF5A3D] bg-[#101116] shadow-[0_0_18px_rgba(157,64,245,0.10)]" aria-label={language === "ru" ? "Пополнение каталога" : "Catalog import"} id="admin-import">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5"><Download className="h-5 w-5 shrink-0 text-[#FF764F]" /><span className="min-w-0"><span className="block font-semibold text-[#F6F4F5]">{language === "ru" ? "Пополнение каталога из Shikimori и Kodik" : "Import catalogue from Shikimori and Kodik"}</span><span className="mt-0.5 block text-xs text-muted-foreground">{language === "ru" ? "Добавлено " : "Added "}{adminImport.added} / {adminImport.target} · {language === "ru" ? "страница " : "page "}{adminImport.cursor}</span></span></span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                  <p className="text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Можно добавить аниме по названию или оставить импорт по количеству. Ручной импорт доступен из Shikimori и Kodik. Выбранный тайтл и доступные изображения сохраняются в основном каталоге." : "Add anime by title or keep using the quantity-based importer. Import titles manually from Shikimori or Kodik into the main catalogue."}</p>
                  <section className="mt-4 rounded-xl border border-[#22232B] bg-[#101116] p-3 sm:p-4" aria-label={language === "ru" ? "Импорт аниме по названию" : "Import anime by title"}>
                    <h3 className="text-sm font-semibold text-[#F6F4F5]">{language === "ru" ? "Добавить по названию" : "Import by title"}</h3>
                    <div className="mt-3 inline-flex rounded-lg border border-[#34313B] bg-[#0C0D11] p-1" role="group" aria-label={language === "ru" ? "Источник импорта" : "Import source"}>
                      <button type="button" onClick={() => { setAdminTitleImportSource("shikimori"); setAdminTitleSearchResults([]); setAdminTitleSearchMessage(""); }} aria-pressed={adminTitleImportSource === "shikimori"} className={"rounded-md px-3 py-1.5 text-xs font-semibold transition " + (adminTitleImportSource === "shikimori" ? "bg-[#FF764F] text-white" : "text-muted-foreground hover:text-white")}>Shikimori</button>
                      <button type="button" onClick={() => { setAdminTitleImportSource("kodik"); setAdminTitleSearchResults([]); setAdminTitleSearchMessage(""); }} aria-pressed={adminTitleImportSource === "kodik"} className={"rounded-md px-3 py-1.5 text-xs font-semibold transition " + (adminTitleImportSource === "kodik" ? "bg-[#FF764F] text-white" : "text-muted-foreground hover:text-white")}>Kodik</button>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Выбери источник и введи название. Поиск покажет подходящие варианты, чтобы ты мог выбрать нужный тайтл." : "Choose a source and enter a title. Select the matching result from the search results."}</p>
                    <form className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={event => { event.preventDefault(); void searchCatalogTitle(); }}>
                      <input
                        type="search"
                        value={adminImportTitleQuery}
                        onChange={event => { setAdminImportTitleQuery(event.target.value); setAdminTitleSearchResults([]); setAdminTitleSearchMessage(""); }}
                        maxLength={120}
                        placeholder={language === "ru" ? (adminTitleImportSource === "kodik" ? "Название, World Art ID или ссылка World Art" : "Например: Frieren, フリーレン, Фрирен") : "For example: Frieren"}
                        aria-label={language === "ru" ? "Название аниме для поиска" : "Anime title to search"}
                        disabled={adminTitleSearchBusy || Boolean(adminTitleImportBusy) || adminImportRunning || metadataRefreshRunning}
                        className="h-11 min-w-0 rounded-xl border border-[#22232B] bg-[#101116] px-3 text-sm text-white placeholder:text-muted-foreground focus:border-[#FF764F] focus:outline-none focus:ring-1 focus:ring-[#FF764F] disabled:opacity-60"
                      />
                      <button
                        type="submit"
                        disabled={adminTitleSearchBusy || Boolean(adminTitleImportBusy) || adminImportRunning || metadataRefreshRunning || (adminImportTitleQuery.trim().length < 2 && !(adminTitleImportSource === "kodik" && (/^\d{1,12}$/.test(adminImportTitleQuery.trim()) || /^https?:\/\//i.test(adminImportTitleQuery.trim()))))}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#FF764F] px-4 py-2 text-sm font-semibold text-[#F6F4F5] transition hover:bg-[#22232B] disabled:cursor-wait disabled:opacity-50"
                      >
                        <Search className="h-4 w-4" />
                        {adminTitleSearchBusy ? (language === "ru" ? "Ищем…" : "Searching…") : (language === "ru" ? "Найти тайтл" : "Search title")}
                      </button>
                    </form>
                    {adminTitleSearchMessage && <p className="mt-3 rounded-lg border border-border bg-background/60 p-2.5 text-xs text-muted-foreground" role="status">{adminTitleSearchMessage}</p>}
                    {adminTitleSearchResults.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {adminTitleSearchResults.map(item => (
                          <article key={item.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#30263A] bg-[#101116] p-2.5 sm:p-3">
                            {item.posterUrl ? (
                              <img src={item.posterUrl} alt="" loading="lazy" decoding="async" className="h-16 w-11 shrink-0 rounded-md object-cover bg-black/30" />
                            ) : (
                              <div aria-hidden="true" className="grid h-16 w-11 shrink-0 place-items-center rounded-md bg-[#251A30] text-xs font-bold text-[#CE9EFF]">Y</div>
                            )}
                            <div className="min-w-0 flex-1">
                              <h4 className="break-words text-sm font-medium text-white">{item.title}</h4>
                              <p className="mt-0.5 break-words text-xs text-muted-foreground">{[item.originalTitle !== item.title ? item.originalTitle : "", item.englishTitle !== item.originalTitle ? item.englishTitle : "", item.year > 0 ? String(item.year) : "", item.kind ?? "", item.ageRating ? (language==="ru" ? "Возраст: " : "Age: ") + item.ageRating : "", ...(item.genres ?? []).slice(0,3)].filter(Boolean).join(" · ")}</p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">{adminTitleImportSource === "kodik" ? "Kodik ID: " + (item.kodikId ?? "—") + (item.shikimoriId ? " · Shikimori ID: " + item.shikimoriId : "") + (item.worldArtId ? " · World Art ID: " + item.worldArtId : "") : "Shikimori ID: " + item.id}{item.status ? " · " + item.status : ""}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => { void importCatalogTitle(item.id,item.kodikId,item.shikimoriId,item.worldArtId,item.worldArtType); }}
                              disabled={item.alreadyInCatalog || Boolean(adminTitleImportBusy) || adminTitleSearchBusy || adminImportRunning || metadataRefreshRunning}
                              className={item.alreadyInCatalog
                                ? "min-h-9 shrink-0 rounded-lg border border-border px-2.5 py-2 text-[11px] font-medium text-muted-foreground"
                                : "min-h-9 shrink-0 rounded-lg bg-gradient-to-r from-[#AC4EFC] to-[#8736FA] px-2.5 py-2 text-[11px] font-semibold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-50"}
                            >
                              {item.alreadyInCatalog
                                ? (language === "ru" ? "Уже добавлено" : "Already added")
                                : adminTitleImportBusy === item.id
                                  ? (language === "ru" ? "Добавляем…" : "Importing…")
                                  : (language === "ru" ? "Импортировать" : "Import")}
                            </button>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                  <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.15em] text-muted-foreground"><span className="h-px flex-1 bg-border" /><span>{language === "ru" ? "или импорт по количеству" : "or import by quantity"}</span><span className="h-px flex-1 bg-border" /></div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <label className="text-sm">
                      <span className="mb-1 block text-xs text-muted-foreground">{language === "ru" ? "Количество новых записей" : "Number of new records"}</span>
                      <input type="number" min={1} step={1} value={adminImportTarget} onChange={event => setAdminImportTarget(event.target.value)} disabled={adminImportRunning || adminImport.state === "running"} className="h-10 w-full rounded-xl border border-[#22232B] bg-[#101116] px-3 text-[#FFFFFF] focus:border-[#FF764F] focus:outline-none focus:ring-1 focus:ring-[#FF764F]" />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block text-xs text-muted-foreground">{language === "ru" ? "Статус для массового импорта" : "Bulk import status"}</span>
                      <select value={adminImportStatusFilter} onChange={event => setAdminImportStatusFilter(event.target.value)} disabled={adminImportRunning || adminImport.state === "running"} className="h-10 w-full rounded-xl border border-[#22232B] bg-[#101116] px-3 text-[#FFFFFF] focus:border-[#FF764F] focus:outline-none focus:ring-1 focus:ring-[#FF764F]">
                        <option value="">{language === "ru" ? "Любой статус" : "Any status"}</option>
                        <option value="ongoing">{language === "ru" ? "Онгоинг" : "Ongoing"}</option>
                        <option value="anons">{language === "ru" ? "Анонс" : "Announced"}</option>
                        <option value="released">{language === "ru" ? "Вышедшее" : "Released"}</option>
                      </select>
                    </label>
                    <button type="button" onClick={runCatalogImport} disabled={adminImportRunning || metadataRefreshRunning || (adminImport.state !== "running" && (!Number.isSafeInteger(Number(adminImportTarget)) || Number(adminImportTarget)<1))} className="self-end rounded-xl bg-gradient-to-r from-[#AC4EFC] to-[#8736FA] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_16px_rgba(155,65,245,0.18)] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-50">
                      {adminImportRunning ? (language === "ru" ? "Импорт…" : "Importing…") : adminImport.state === "running" ? (language === "ru" ? "Продолжить импорт" : "Resume import") : (language === "ru" ? "Начать импорт" : "Start import")}
                    </button>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-[#49312B] bg-[#17100F] p-3">
                    <input type="checkbox" checked={adminBulkBlock18Plus} onChange={event => { void saveAdminBulkImportFilter(event.target.checked); }} disabled={adminBulkFilterBusy || adminImportRunning || adminImport.state === "running" || metadataRefreshRunning} className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-50"/>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[#F6F4F5]">{language==="ru" ? "Исключать рейтинг 18+ при импорте по количеству" : "Exclude 18+ ratings from quantity imports"}</span>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{language==="ru" ? "Включено: тайтлы с рейтингом RX (18+) пропускаются. Хентай, яой и юри запрещены для массовой загрузки всегда. Поиск и ручной импорт по названию этими правилами не ограничиваются." : "When enabled, RX (18+) titles are skipped. Hentai, yaoi and yuri are always excluded from bulk imports. Title search and manual title imports are not affected."}</span>
                      {adminBulkFilterBusy && <span className="mt-1 block text-xs text-[#D0A8FF]">{language==="ru" ? "Сохраняем настройку…" : "Saving setting…"}</span>}
                    </span>
                  </label>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <div className="rounded-lg border border-[#243D35] bg-[#101116] p-2.5"><span className="block text-xs text-[#A89CB8]">{language === "ru" ? "Добавлено" : "Added"}</span><strong className="tabular-nums text-[#36EBA6]">{adminImport.added} / {adminImport.target}</strong></div>
                    <div className="rounded-lg border border-[#27374A] bg-[#101116] p-2.5"><span className="block text-xs text-[#A89CB8]">{language === "ru" ? "Дубликаты" : "Duplicates"}</span><strong className="tabular-nums text-[#91CFFF]">{adminImport.skipped}</strong></div>
                    <div className="rounded-lg border border-[#493A27] bg-[#101116] p-2.5"><span className="block text-xs text-[#A89CB8]">{language === "ru" ? "Неполные записи" : "Incomplete records"}</span><strong className="tabular-nums text-[#FFAA43]">{adminImport.incomplete}</strong></div>
                    <div className="rounded-lg border border-[#492638] bg-[#101116] p-2.5"><span className="block text-xs text-[#A89CB8]">{language === "ru" ? "Ошибки источника" : "Source errors"}</span><strong className="tabular-nums text-[#FF4A68]">{adminImport.errors}</strong></div>
                  </div>
                  {(adminImportRunning || adminImport.state === "running") && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={adminImport.target || 1} aria-valuenow={adminImport.added}><div className="h-full rounded-full bg-gradient-to-r from-[#A83BFA] to-[#D08AFF] transition-all" style={{width:`${adminImport.target ? Math.min(100,adminImport.added/adminImport.target*100) : 0}%`}} /></div>}
                  <p className="mt-2 text-xs text-muted-foreground">{language === "ru" ? `Состояние: ${adminImport.state}. Страница Shikimori: ${adminImport.cursor}.` : `Status: ${adminImport.state}. Shikimori page: ${adminImport.cursor}.`}</p>
                  {adminImportMessage && <p className="mt-2 rounded-lg border border-border bg-background/60 p-2.5 text-xs" role="status">{adminImportMessage}</p>}
                </div>
              </details>
              <details open={expandedAdminSections.deletion} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.deletion === isOpen ? current : {...current, deletion: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#713342] bg-[#10090D]" aria-label={language==="ru" ? "Удаление тайтла из каталога" : "Delete title from catalog"} id="admin-deletion">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5"><Database className="h-5 w-5 shrink-0 text-[#FF758B]" /><span className="min-w-0"><span className="block font-semibold text-[#FFF2F4]">{language==="ru" ? "Удаление тайтла из каталога" : "Delete a title from the catalog"}</span><span className="mt-0.5 block text-xs text-muted-foreground">{language==="ru" ? "Найди запись по названию и удали её вместе со скриншотами" : "Find a catalog entry by title and remove it with its screenshots"}</span></span></span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                  <p className="mb-3 text-xs leading-relaxed text-muted-foreground">{language==="ru" ? "Поиск выполняется только по текущему каталогу, включая русское, английское и оригинальное названия. Удалённый тайтл будет пропущен массовым импортом. Его можно добавить снова только явным импортом по названию." : "Searches only the current catalog using Russian, English and original titles. Bulk import will skip a deleted title. It can be restored only with an explicit title import."}</p>
                  <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={event=>{event.preventDefault();void searchCatalogDeletionTitle();}}>
                    <input type="search" value={adminDeleteQuery} onChange={event=>{setAdminDeleteQuery(event.target.value);setAdminDeleteResults([]);setAdminDeleteMessage("");}} minLength={2} maxLength={120} placeholder={language==="ru" ? "Название тайтла для удаления" : "Title to delete"} aria-label={language==="ru" ? "Название тайтла для удаления" : "Title to delete"} disabled={adminDeleteSearchBusy || Boolean(adminDeleteBusy) || adminImportRunning || metadataRefreshRunning} className="h-11 min-w-0 rounded-xl border border-[#59303B] bg-[#101116] px-3 text-sm text-white placeholder:text-muted-foreground focus:border-[#FF758B] focus:outline-none focus:ring-1 focus:ring-[#FF758B] disabled:opacity-60"/>
                    <button type="submit" disabled={adminDeleteSearchBusy || Boolean(adminDeleteBusy) || adminImportRunning || metadataRefreshRunning || adminDeleteQuery.trim().length<2} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#A64B5D] px-4 py-2 text-sm font-semibold text-[#FFD8DF] transition hover:bg-[#2B1119] disabled:cursor-wait disabled:opacity-50"><Search className="h-4 w-4"/>{adminDeleteSearchBusy ? (language==="ru" ? "Ищем…" : "Searching…") : (language==="ru" ? "Найти в каталоге" : "Search catalog")}</button>
                  </form>
                  {adminDeleteMessage && <p role="status" className="mt-3 rounded-lg border border-border bg-background/60 p-2.5 text-xs text-muted-foreground">{adminDeleteMessage}</p>}
                  {adminDeleteResults.length>0 && <div className="mt-3 space-y-2">{adminDeleteResults.map(item=>
                    <article key={item.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#4B2731] bg-[#0D0A10] p-2.5 sm:p-3">
                      {item.posterUrl ? <img src={item.posterUrl} alt="" loading="lazy" decoding="async" className="h-16 w-11 shrink-0 rounded-md bg-black/30 object-cover"/> : <div aria-hidden="true" className="grid h-16 w-11 shrink-0 place-items-center rounded-md bg-[#29151D] text-xs font-bold text-[#FF9BAB]">Y</div>}
                      <div className="min-w-0 flex-1"><h4 className="break-words text-sm font-medium text-white">{item.title}</h4><p className="mt-0.5 break-words text-xs text-muted-foreground">{[item.originalTitle!==item.title?item.originalTitle:"",item.englishTitle&&item.englishTitle!==item.originalTitle?item.englishTitle:"",item.year>0?String(item.year):"",item.ageRating??"",...item.genres.slice(0,3)].filter(Boolean).join(" · ")}</p><p className="mt-0.5 text-[11px] text-muted-foreground">Shikimori ID: {item.id}</p></div>
                      <button type="button" onClick={()=>{void deleteCatalogTitle(item.id);}} disabled={Boolean(adminDeleteBusy)||adminImportRunning||metadataRefreshRunning} className="min-h-9 shrink-0 rounded-lg border border-[#B84A60] px-2.5 py-2 text-[11px] font-semibold text-[#FFB6C4] transition hover:bg-[#3A1520] disabled:cursor-wait disabled:opacity-50">{adminDeleteBusy===item.id ? (language==="ru" ? "Удаляем…" : "Deleting…") : (language==="ru" ? "Удалить" : "Delete")}</button>
                    </article>
                  )}</div>}
                </div>
              </details>
              <details open={expandedAdminSections.sectionRefresh} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.sectionRefresh === isOpen ? current : {...current, sectionRefresh:isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#6C3E91] bg-[#101116]" aria-label={language === "ru" ? "Ручное обновление разделов" : "Manual section refresh"} id="admin-section-refresh">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5"><Database className="h-5 w-5 shrink-0 text-[#FF764F]" /><span><span className="block font-semibold text-[#F6F4F5]">{language === "ru" ? "Обновление разделов главной" : "Home section metadata refresh"}</span><span className="mt-1 block text-xs text-muted-foreground">{language === "ru" ? "Только выбранный раздел и три поля метаданных" : "Only the selected section and three metadata fields"}</span></span></span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"/>
                </summary>
                <div className="grid gap-3 border-t border-border/70 p-4">
                  <label className="grid gap-1.5 text-sm"><span>{language === "ru" ? "Раздел для обновления" : "Section to refresh"}</span><select value={sectionMetadataTarget} onChange={event=>setSectionMetadataTarget(event.target.value as "ongoing" | "announcements")} className="min-h-11 rounded-lg border border-border bg-background px-3 py-2"><option value="ongoing">{language === "ru" ? "Сейчас выходит" : "Currently airing"}</option><option value="announcements">{language === "ru" ? "Анонсы" : "Announcements"}</option></select></label>
                  <p className="text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Проверяются только тайтлы выбранного раздела. Обновляются статус, дата следующей серии и общее количество серий. Остальные данные каталога не изменяются." : "Only titles in the selected section are checked. Status, next episode date, and total episode count are updated; other catalogue data is untouched."}</p>
                  <button type="button" disabled={sectionMetadataBusy || metadataRefreshRunning || adminImportRunning} onClick={async()=>{if(!isAdmin||sectionMetadataBusy)return;setSectionMetadataBusy(true);setAdminMessage("");try{const response=await fetch("/api/admin/catalog-import",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"refresh_section_metadata",statusFilter:sectionMetadataTarget})});const payload=await response.json().catch(()=>({})) as {isAdmin?:boolean;error?:string;message?:string;total?:number;updated?:number};if(!response.ok||payload.isAdmin!==true)throw new Error(payload.message||payload.error||(language==="ru"?"Не удалось обновить раздел.":"Could not refresh section."));setAdminMessage(language==="ru"?(payload.total===0?"В выбранном разделе нет тайтлов.":`Готово: проверено ${payload.total}, обновлено ${payload.updated??0}.`):`Done: checked ${payload.total??0}, updated ${payload.updated??0}.`);}catch(error){setAdminMessage(error instanceof Error?error.message:(language==="ru"?"Ошибка обновления раздела.":"Section refresh failed."));}finally{setSectionMetadataBusy(false);}}} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{sectionMetadataBusy?(language==="ru"?"Обновляем…":"Refreshing…"):(language==="ru"?"Обновить выбранный раздел":"Refresh selected section")}</button>
                </div>
              </details>
              <details open={expandedAdminSections.metadata} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.metadata === isOpen ? current : {...current, metadata: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#6C3E91] bg-[#101116]" aria-label={language === "ru" ? "Обновление метаданных каталога" : "Refresh catalogue metadata"} id="admin-metadata">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5"><Database className="h-5 w-5 shrink-0 text-[#FF764F]" /><span className="min-w-0"><span className="block font-semibold text-[#F6F4F5]">{language === "ru" ? "Обновление метаданных каталога" : "Refresh catalogue metadata"}</span><span className="mt-0.5 block text-xs text-muted-foreground">{language === "ru" ? "Прогресс сохраняется; можно сбросить и начать проверку заново" : "Progress is saved; reset it to start a fresh scan"}</span></span></span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                <div className="flex flex-col gap-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Дозаполняет отсутствующие метаданные и кадры из Shikimori. Уже заполненные метаданные не перезаписываются; новые записи не добавляются." : "Fills missing metadata and screenshots from Shikimori. Existing metadata is preserved; no records are added."}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={resetMetadataRefresh} disabled={metadataRefreshRunning || metadataAutoBusy || adminImportRunning || adminRunning} className="col-span-2 w-full rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs font-semibold text-amber-200 disabled:cursor-not-allowed disabled:opacity-45">{language === "ru" ? "Сбросить прогресс и начать сначала" : "Reset progress and start over"}</button>
                    <button type="button" onClick={runMetadataRefresh} disabled={metadataRefreshRunning || metadataAutoBusy || adminImportRunning || adminRunning} className="w-full rounded-lg bg-gradient-to-r from-[#AC4EFC] to-[#8736FA] px-2.5 py-2 text-xs font-semibold text-white shadow-[0_0_12px_rgba(155,65,245,0.15)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45">{metadataRefreshRunning ? (language === "ru" ? "Выполняется вручную…" : "Manual run active…") : (language === "ru" ? "Запустить вручную" : "Run manually")}</button>
                    <button type="button" onClick={stopManualMetadataRefresh} disabled={!metadataRefreshRunning || metadataAutoBusy} className="w-full rounded-lg border border-border px-2.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40">{language === "ru" ? "Стоп ручного запуска" : "Stop manual run"}</button>
                  </div>
                </div>
                {(metadataRefreshRunning || metadataRefreshProgress.total > 0) && (
                  <div className="mt-3">
                    <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                      <span>{metadataRefreshProgress.phase === "metadata" ? (language === "ru" ? "Метаданные" : "Metadata") : metadataRefreshProgress.phase === "screenshots" ? (language === "ru" ? "Проверено тайтлов" : "Titles checked") : metadataRefreshProgress.phase === "screenshots_retry" ? (language === "ru" ? "Повтор кадров" : "Screenshot retries") : (language === "ru" ? "Завершено" : "Completed")}: {metadataRefreshProgress.offset} / {metadataRefreshProgress.total}</span>
                      <span>{language === "ru" ? "Дополнено тайтлов" : "Titles enriched"}: {metadataRefreshProgress.updated} · {language === "ru" ? "URL кадров" : "Screenshot URLs"}: {metadataRefreshProgress.screenshotsSaved} · {language === "ru" ? "Ошибок кадров" : "Failed shots"}: {metadataRefreshProgress.screenshotFailures} · {language === "ru" ? "Ожидают повтора" : "Waiting to retry"}: {metadataRefreshProgress.screenshotRetries}</span>
                    </div>
                    <div role="progressbar" aria-valuemin={0} aria-valuemax={metadataRefreshProgress.total} aria-valuenow={metadataRefreshProgress.offset} className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#A83BFA] to-[#D08AFF] transition-all" style={{ width: (metadataRefreshProgress.total ? Math.min(100, metadataRefreshProgress.offset / metadataRefreshProgress.total * 100) : 0) + "%" }} />
                    </div>
                  </div>
                )}
                {metadataRefreshMessage && <p className="mt-3 rounded-lg border border-border bg-background/60 p-2.5 text-xs" role="status">{metadataRefreshMessage}</p>}
                  {metadataCatalogStats && (
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {[
                        [language === "ru" ? "Всего в каталоге" : "Catalog total", metadataCatalogStats.total],
                        [language === "ru" ? "Неполные метаданные" : "Incomplete metadata", metadataCatalogStats.incomplete],
                        [language === "ru" ? "Полные записи" : "Complete records", metadataCatalogStats.complete],
                        [language === "ru" ? "Анонсы" : "Announced", metadataCatalogStats.announced],
                        [language === "ru" ? "Без трейлера" : "Missing trailer", metadataCatalogStats.missingTrailer],
                        [language === "ru" ? "С трейлером" : "Has trailer", metadataCatalogStats.hasTrailer],
                                                    [language === "ru" ? "URL кадров" : "Screenshot URLs", metadataCatalogStats.savedScreenshotUrls],
                        [language === "ru" ? "Кадры проверены" : "Screenshots checked", metadataCatalogStats.screenshotDone],
                        [language === "ru" ? "Кадры: повторы" : "Screenshot retries", metadataCatalogStats.screenshotRetry],
                        [language === "ru" ? "Кадры: ошибки" : "Screenshot failures", metadataCatalogStats.screenshotFailed],
                      ].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-border bg-background/50 p-2"><span className="block text-[11px] text-muted-foreground">{label}</span><strong className="mt-1 block text-base tabular-nums">{Number(value).toLocaleString()}</strong></div>)}
                    </div>
                  )}
                </div>
              </details>
              <details open={expandedAdminSections.quality} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.quality === isOpen ? current : {...current, quality: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#22232B] bg-[#101116]" aria-label={language === "ru" ? "Качество каталога" : "Catalog quality"} id="admin-quality">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-3"><Database className="h-6 w-6 shrink-0 text-[#FF764F]"/><span className="min-w-0"><span className="block font-semibold text-[#F6F4F5]">{language === "ru" ? "Качество каталога" : "Catalog quality"}</span><span className="mt-0.5 block text-xs text-[#A89CB8]">{language === "ru" ? "Неполных записей: " : "Incomplete records: "}{catalogQualitySummary.incomplete}</span></span></span><span className="rounded-full bg-[#1D1729] px-3 py-1 text-xs text-[#DCC8F8]">{language === "ru" ? "Всего: " : "Total: "}{catalogQualitySummary.total}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                  <p className="mb-3 text-xs leading-relaxed text-muted-foreground">{language === "ru" ? "Проверь записи без года, постера, описания или широкоформатного баннера. Список обновляется по выбранному фильтру, по 100 тайтлов на страницу." : "Find records missing year, poster, description or a wide banner. Results are filtered server-side, 100 titles per page."}</p>
                  <div className="mb-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                    <button type="button" onClick={() => {setCatalogFilter("all");setCatalogSelected([]);setCatalogQualityBusy(true);refreshCatalogQuality(0,"all").catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className={"rounded-lg border p-2 text-left " + (catalogFilter==="all" ? "border-primary bg-primary/10" : "border-border bg-background/60")}><span className="block text-muted-foreground">{language === "ru" ? "Неполные" : "Incomplete"}</span><strong className="mt-1 block text-base tabular-nums">{catalogQualitySummary.incomplete}</strong></button>
                    <button type="button" onClick={() => {setCatalogFilter("year");setCatalogSelected([]);setCatalogQualityBusy(true);refreshCatalogQuality(0,"year").catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className={"rounded-lg border p-2 text-left " + (catalogFilter==="year" ? "border-primary bg-primary/10" : "border-border bg-background/60")}><span className="block text-muted-foreground">{language === "ru" ? "Без года" : "No year"}</span><strong className="mt-1 block text-base tabular-nums">{catalogQualitySummary.missingYear}</strong></button>
                    <button type="button" onClick={() => {setCatalogFilter("poster");setCatalogSelected([]);setCatalogQualityBusy(true);refreshCatalogQuality(0,"poster").catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className={"rounded-lg border p-2 text-left " + (catalogFilter==="poster" ? "border-primary bg-primary/10" : "border-border bg-background/60")}><span className="block text-muted-foreground">{language === "ru" ? "Без постера" : "No poster"}</span><strong className="mt-1 block text-base tabular-nums">{catalogQualitySummary.missingPoster}</strong></button>
                    <button type="button" onClick={() => {setCatalogFilter("description");setCatalogSelected([]);setCatalogQualityBusy(true);refreshCatalogQuality(0,"description").catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className={"rounded-lg border p-2 text-left " + (catalogFilter==="description" ? "border-primary bg-primary/10" : "border-border bg-background/60")}><span className="block text-muted-foreground">{language === "ru" ? "Без описания" : "No description"}</span><strong className="mt-1 block text-base tabular-nums">{catalogQualitySummary.missingDescription}</strong></button>
                    <button type="button" onClick={() => {setCatalogFilter("banner");setCatalogSelected([]);setCatalogQualityBusy(true);refreshCatalogQuality(0,"banner").catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className={"rounded-lg border p-2 text-left " + (catalogFilter==="banner" ? "border-primary bg-primary/10" : "border-border bg-background/60")}><span className="block text-muted-foreground">{language === "ru" ? "Без баннера" : "No banner"}</span><strong className="mt-1 block text-base tabular-nums">{catalogQualitySummary.missingBanner}</strong></button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" disabled={catalogQualityBusy || catalogSelected.length===0} onClick={() => runCatalogQualityAction(catalogFilter==="banner"?"fetch_banners":"repair")} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{catalogQualityBusy ? (language==="ru"?"Обработка…":"Working…") : (catalogFilter==="banner" ? (language==="ru"?"Получить баннеры":"Fetch banners") : (language==="ru"?"Перезаполнить":"Repair selected"))}</button>
                    <button type="button" disabled={catalogQualityBusy || catalogSelected.length===0} onClick={() => runCatalogQualityAction("delete")} className="rounded-lg border border-destructive/50 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-50">{language==="ru"?"Удалить выбранные":"Delete selected"}</button>
                    <button type="button" disabled={catalogQualityBusy} onClick={() => {setCatalogQualityBusy(true); refreshCatalogQuality().catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className="rounded-lg border border-border px-3 py-2 text-xs">{language==="ru"?"Обновить список":"Refresh list"}</button>
                    <button type="button" disabled={catalogQualityBusy || visibleCatalogQuality.length===0 || catalogSelected.length>=100} onClick={() => setCatalogSelected(current => Array.from(new Set([...current,...visibleCatalogQuality.map(item=>item.id)])).slice(0,100))} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{language==="ru"?"Выбрать страницу":"Select page"}</button>
                    <button type="button" disabled={catalogQualityBusy || catalogSelected.length===0} onClick={() => setCatalogSelected([])} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-40">{language==="ru"?"Снять выбор":"Clear selection"}</button>
                    <span className="text-xs text-muted-foreground">{language==="ru" ? "Выбрано: " : "Selected: "}{catalogSelected.length}/100</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{language==="ru" ? "Показано " : "Showing "}{catalogQuality.length===0?0:catalogQualityOffset+1}-{catalogQualityOffset+catalogQuality.length} / {(catalogFilter==="banner"?catalogQualitySummary.missingBanner:catalogFilter==="year"?catalogQualitySummary.missingYear:catalogFilter==="poster"?catalogQualitySummary.missingPoster:catalogFilter==="description"?catalogQualitySummary.missingDescription:catalogQualitySummary.incomplete)}</span>
                    <div className="flex gap-2">
                      <button type="button" disabled={catalogQualityBusy || catalogQualityOffset===0} onClick={() => {setCatalogQualityBusy(true);refreshCatalogQuality(Math.max(0,catalogQualityOffset-100)).catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className="rounded-lg border border-border px-2.5 py-1.5 disabled:opacity-40">{language==="ru"?"Назад":"Previous"}</button>
                      <button type="button" disabled={catalogQualityBusy || !catalogQualityHasMore} onClick={() => {setCatalogQualityBusy(true);refreshCatalogQuality(catalogQualityOffset+100).catch(error=>setAdminImportMessage(error instanceof Error?error.message:"Refresh failed")).finally(()=>setCatalogQualityBusy(false));}} className="rounded-lg border border-border px-2.5 py-1.5 disabled:opacity-40">{language==="ru"?"Далее":"Next"}</button>
                    </div>
                  </div>
                  <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                    {visibleCatalogQuality.length===0 ? <p className="rounded-lg bg-background/60 p-3 text-sm text-muted-foreground">{language==="ru"?"Записей с выбранным фильтром в списке нет. Обнови список для повторной проверки.":"No records for this filter in the current list. Refresh to check again."}</p> : visibleCatalogQuality.map(item => (
                      <label key={item.id} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background/50 p-2.5 text-sm">
                        <input type="checkbox" checked={catalogSelected.includes(item.id)} disabled={!catalogSelected.includes(item.id) && catalogSelected.length>=100} onChange={event=>setCatalogSelected(current=>event.target.checked ? (current.includes(item.id)||current.length>=100 ? current : [...current,item.id]) : current.filter(id=>id!==item.id))} className="mt-1"/>
                        <span className="min-w-0 flex-1"><strong className="block">{item.title || (language==="ru"?"Без названия":"Untitled")}</strong><span className="text-xs text-muted-foreground">ID {item.id} · {[item.missingYear?(language==="ru"?"нет года":"no year"):null,item.missingPoster?(language==="ru"?"нет постера":"no poster"):null,item.missingDescription?(language==="ru"?"нет описания":"no description"):null].filter(Boolean).join(" · ")}</span></span>
                      </label>
                    ))}
                  </div>
                  <CatalogPosterRefreshPanel language={language} />
                </div>
              </details>
              <details open={expandedAdminSections.maintenance} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.maintenance === isOpen ? current : {...current, maintenance: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#22232B] bg-[#101116]" aria-label={language === "ru" ? "Обслуживание" : "Maintenance"} id="admin-maintenance">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-3"><Settings className="h-6 w-6 shrink-0 text-[#FF764F]"/><span><span className="block font-semibold text-[#F6F4F5]">{language==="ru"?"Обслуживание":"Maintenance"}</span><span className="mt-0.5 block text-xs text-[#A89CB8]">{language==="ru"?"Проверка подключения к D1":"D1 connectivity check"}</span></span></span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                  <p className="mb-3 text-xs text-muted-foreground">{language==="ru"?"Проверка безопасна: она не удаляет и не меняет данные каталога.":"Safe check: it does not change or delete catalog data."}</p>
                  <button type="button" onClick={runMaintenanceCheck} disabled={maintenanceBusy} className="rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-50">{maintenanceBusy?(language==="ru"?"Проверка…":"Checking…"):(language==="ru"?"Проверить базу":"Check database")}</button>
                  {maintenanceMessage && <p role="status" className="mt-3 rounded-lg bg-background/60 p-3 text-xs">{maintenanceMessage}</p>}
                </div>
              </details>
              <details open={expandedAdminSections.audit} onToggle={event => { const isOpen = event.currentTarget.open; setExpandedAdminSections(current => current.audit === isOpen ? current : {...current, audit: isOpen}); }} className="group mb-3 overflow-hidden rounded-2xl border border-[#22232B] bg-[#101116]" aria-label={language==="ru"?"История административных операций":"Admin operation history"} id="admin-audit">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-card/80 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-3"><History className="h-6 w-6 shrink-0 text-[#FF764F]"/><span><span className="block font-semibold text-[#F6F4F5]">{language==="ru"?"История операций":"Operation history"}</span><span className="mt-0.5 block text-xs text-[#A89CB8]">{language==="ru"?"Последние 30 событий":"Latest 30 events"}</span></span></span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/70 p-3 sm:p-4">
                  {adminAuditLog.length===0 ? <p className="text-sm text-muted-foreground">{language==="ru"?"Событий пока нет.":"No events yet."}</p> : <div className="max-h-64 space-y-2 overflow-y-auto">{adminAuditLog.map(entry=><div key={entry.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-background/50 p-2.5 text-xs"><div className="min-w-0 flex-1"><strong className="break-words">{entry.action}</strong><p className="mt-1 break-words text-muted-foreground">{JSON.stringify(entry.details)}</p></div><div className="shrink-0 text-right"><span className={entry.status==="success"?"text-emerald-500":"text-amber-500"}>{entry.status}</span><p className="mt-1 text-muted-foreground">{new Date(entry.created_at.replace(" ","T")+"Z").toLocaleString(language==="ru"?"ru-RU":"en-US")}</p></div></div>)}</div>}
                </div>
              </details>

              <div id="admin-plus"><YuberaPlusAdminPanel language={language} onOpenUser={userId=>setView("profile",userId)} /></div>

              </>
            ) : (
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">{telegramAuthError || (language === "ru" ? "Доступ запрещён. Войди через Telegram под аккаунтом администратора." : "Access denied. Sign in with the administrator Telegram account.")}</p>
            )}
          </div>
        </main>
      ) : null}
      {!newsDetailOpen && !(["login", "register"].includes(view)) && (
        <nav className="yubera-bottom-nav" aria-label={language === "ru" ? "Основная навигация" : "Main navigation"}>
          {[
            { id: "home" as View, label: language === "ru" ? "Главная" : "Home", icon: Home, active: ["home", "popular", "new-releases", "announcements", "airing", "collections", "support"].includes(view) },
            { id: "catalog" as View, label: language === "ru" ? "Каталог" : "Catalog", icon: LayoutGrid, active: view === "catalog" },
            { id: "my" as View, label: language === "ru" ? "Моё" : "My", icon: Bookmark, active: ["my", "favorites", "watchlist", "history", "tracked-titles", "notifications"].includes(view) },
            { id: "news" as View, label: language === "ru" ? "Новости" : "News", icon: Newspaper, active: view === "news" },
            { id: "profile" as View, label: language === "ru" ? "Профиль" : "Profile", icon: UserRound, active: ["profile", "admin", "privacy", "privacy-policy", "rules", "rights"].includes(view) },
          ].map((item) => {
            const Icon = item.icon;
            const hasUnread = item.id === "my" && unreadNotificationCount > 0;
            return <button key={item.id} type="button" onClick={() => setView(item.id)} aria-current={item.active ? "page" : undefined} aria-label={hasUnread ? (language === "ru" ? "Моё, есть непрочитанные уведомления" : "My, unread notifications") : item.label}><span className="relative inline-flex"><Icon className="h-5 w-5" />{hasUnread && <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-[#101116]" aria-hidden="true" />}</span><span>{item.label}</span></button>;
          })}
        </nav>
      )}
      </div>}
      <Outlet />
    </div>
  );
}