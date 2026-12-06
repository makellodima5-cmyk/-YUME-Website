import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Layers3, LoaderCircle, Search, UserPlus, UserRound, UsersRound, X } from "lucide-react";
import { TelegramAvatarImage } from "./TelegramAvatarImage";

type CommunityPerson = {
  id: string;
  telegram_first_name: string;
  telegram_last_name?: string | null;
  telegram_username?: string | null;
  telegram_photo_url?: string | null;
  custom_name?: string | null;
  bio?: string | null;
  avatar_frame?: string | null;
  is_following?: number;
  is_plus?: number;
  level?: number;
  created_at?: string;
};

type PeopleResponse = { users?: CommunityPerson[]; total?: number; hasMore?: boolean; error?: string };

type Props = {
  onOpenProfile: (id: string) => void;
  onFollowChange?: () => void | Promise<void>;
};

function displayName(person: CommunityPerson): string {
  return person.custom_name?.trim()
    || [person.telegram_first_name, person.telegram_last_name].filter(Boolean).join(" ").trim()
    || person.telegram_username
    || "Пользователь";
}

function PersonAvatar({ person }: { person: CommunityPerson }) {
  const hasFrame = Boolean(person.avatar_frame);
  return (
    <span className="relative block h-[76px] w-[76px] shrink-0 rounded-full border-[3px] border-[#ff762f] bg-[#17181e] p-[3px] shadow-[0_0_0_1px_rgba(255,118,47,.16)] sm:h-[88px] sm:w-[88px]">
      <TelegramAvatarImage
        src={person.telegram_photo_url}
        className="h-full w-full rounded-full object-cover"
        fallback={<span className="grid h-full w-full place-items-center rounded-full bg-white/[0.06] text-white/55"><UserRound className="h-8 w-8" /></span>}
      />
      {hasFrame && <img src={"/images/yubera/" + person.avatar_frame} alt="" className="pointer-events-none absolute inset-[-7%] h-[114%] w-[114%] object-contain" />}
    </span>
  );
}

export function YuberaFriendsPanel({ onOpenProfile, onFollowChange }: Props) {
  const [following, setFollowing] = useState<CommunityPerson[]>([]);
  const [followingTotal, setFollowingTotal] = useState(0);
  const [followingPage, setFollowingPage] = useState(0);
  const [followingHasMore, setFollowingHasMore] = useState(false);
  const [followingLoading, setFollowingLoading] = useState(true);
  const [followers, setFollowers] = useState<CommunityPerson[]>([]);
  const [followersTotal, setFollowersTotal] = useState(0);
  const [followersPage, setFollowersPage] = useState(0);
  const [followersHasMore, setFollowersHasMore] = useState(false);
  const [followersLoading, setFollowersLoading] = useState(true);
  const [followersError, setFollowersError] = useState("");
  const [listMode, setListMode] = useState<"following" | "followers">("following");
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<CommunityPerson[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [followingError, setFollowingError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const searchRequestId = useRef(0);

  const loadFollowing = useCallback(async (page = 0, append = false) => {
    setFollowingLoading(true);
    setFollowingError("");
    try {
      const response = await fetch("/api/yubera/community?action=friends&page=" + page, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json() as PeopleResponse;
      if (!response.ok) throw new Error(data.error || "Не удалось загрузить подписки");
      const incoming = Array.isArray(data.users) ? data.users : [];
      setFollowing((current) => {
        const combined = append ? [...current, ...incoming] : incoming;
        return combined.filter((person, index) => combined.findIndex((candidate) => candidate.id === person.id) === index);
      });
      setFollowingTotal(Number(data.total ?? 0));
      setFollowingPage(page);
      setFollowingHasMore(Boolean(data.hasMore));
    } catch (cause) {
      setFollowingError(cause instanceof Error ? cause.message : "Не удалось загрузить подписки");
    } finally {
      setFollowingLoading(false);
    }
  }, []);

  const loadFollowers = useCallback(async (page = 0, append = false) => {
    setFollowersLoading(true);
    setFollowersError("");
    try {
      const response = await fetch("/api/yubera/community?action=friends&direction=followers&page=" + page, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json() as PeopleResponse;
      if (!response.ok) throw new Error(data.error || "Не удалось загрузить подписчиков");
      const incoming = Array.isArray(data.users) ? data.users : [];
      setFollowers((current) => {
        const combined = append ? [...current, ...incoming] : incoming;
        return combined.filter((person, index) => combined.findIndex((candidate) => candidate.id === person.id) === index);
      });
      setFollowersTotal(Number(data.total ?? 0));
      setFollowersPage(page);
      setFollowersHasMore(Boolean(data.hasMore));
    } catch (cause) {
      setFollowersError(cause instanceof Error ? cause.message : "Не удалось загрузить подписчиков");
    } finally {
      setFollowersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFollowing();
    void loadFollowers();
  }, [loadFollowing, loadFollowers]);

  useEffect(() => {
    const query = search.trim();
    const requestId = ++searchRequestId.current;
    if (!query) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError("");
      return;
    }
    setSearchResults([]);
    setSearchError("");
    setSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/yubera/community?action=friends&q=" + encodeURIComponent(query) + "&page=0", { credentials: "same-origin", cache: "no-store" });
        const data = await response.json() as PeopleResponse;
        if (!response.ok) throw new Error(data.error || "Не удалось выполнить поиск");
        if (requestId === searchRequestId.current) setSearchResults(Array.isArray(data.users) ? data.users : []);
      } catch (cause) {
        if (requestId === searchRequestId.current) setSearchError(cause instanceof Error ? cause.message : "Не удалось выполнить поиск");
      } finally {
        if (requestId === searchRequestId.current) setSearchLoading(false);
      }
    }, 280);
    return () => {
      window.clearTimeout(timer);
      searchRequestId.current += 1;
    };
  }, [search]);

  const toggleFollow = async (person: CommunityPerson) => {
    if (busyUserId) return;
    const nextFollowing = !person.is_following;
    if (!nextFollowing && !window.confirm("Отписаться от пользователя " + displayName(person) + "?")) return;
    setBusyUserId(person.id);
    setActionError("");
    try {
      const response = await fetch("/api/yubera/community", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "follow", userId: person.id, following: nextFollowing }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || (nextFollowing ? "Не удалось подписаться на пользователя" : "Не удалось отменить подписку"));
      setSearchResults((current) => current.map((item) => item.id === person.id ? { ...item, is_following: nextFollowing ? 1 : 0 } : item));
      await Promise.all([loadFollowing(), loadFollowers()]);
      await onFollowChange?.();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Не удалось изменить подписку");
    } finally {
      setBusyUserId(null);
    }
  };

  const personCard = (person: CommunityPerson) => {
    const isFollowing = Boolean(person.is_following);
    const busy = busyUserId === person.id;
    const level = Number(person.level);
    return (
      <article key={person.id} className="flex min-h-[112px] min-w-0 items-center gap-3 rounded-[22px] border border-white/[0.12] bg-[linear-gradient(115deg,#22232b_0%,#1a1b22_100%)] p-3 shadow-[0_8px_24px_rgba(0,0,0,.12)] transition-colors hover:border-white/20 sm:min-h-[128px] sm:gap-5 sm:p-4">
        <button type="button" aria-label={"Открыть профиль " + displayName(person)} onClick={() => onOpenProfile(person.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left sm:gap-5">
          <PersonAvatar person={person} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="block min-w-0 max-w-full truncate text-base font-bold leading-tight text-white sm:text-lg">{displayName(person)}</span>
              {Boolean(person.is_plus) && <span className="inline-flex shrink-0 items-center rounded-full bg-gradient-to-r from-[#ff7a24] to-[#f05a24] px-2.5 py-1 text-[10px] font-extrabold leading-none tracking-wide text-white shadow-[0_2px_8px_rgba(255,111,42,.22)]">PLUS</span>}
            </span>
            <span className="mt-1 block truncate text-sm leading-tight text-white/55">{person.telegram_username ? "@" + person.telegram_username : ""}</span>
            {Number.isFinite(level) && level > 0 && (
              <span className="mt-2 flex min-w-0 items-center gap-2 text-sm leading-tight text-white/85 sm:text-base">
                <Layers3 className="h-5 w-5 shrink-0 text-[#ff8a24]" strokeWidth={2.2} />
                <span className="truncate">Уровень {level}</span>
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          disabled={busyUserId !== null}
          onClick={() => void toggleFollow(person)}
          aria-label={isFollowing ? "Отписаться" : "Подписаться"}
          className={isFollowing
            ? "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[15px] border border-white/35 bg-white/[0.025] px-3 text-xs font-semibold text-white/90 transition-colors hover:border-[#ff8b6a]/70 hover:bg-white/[0.06] disabled:opacity-50 sm:min-h-12 sm:px-4 sm:text-sm"
            : "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[15px] border border-[#ff762f] bg-gradient-to-r from-[#ff7b24] to-[#f15a24] px-3 text-xs font-semibold text-white shadow-[0_3px_14px_rgba(255,118,47,.2)] transition hover:brightness-110 disabled:opacity-50 sm:min-h-12 sm:px-4 sm:text-sm"}
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : isFollowing ? <Check className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.5} /> : <UserPlus className="h-4 w-4 sm:h-5 sm:w-5" />}
          <span className="whitespace-nowrap">{busy ? "..." : isFollowing ? "Подписаны" : "Подписаться"}</span>
        </button>
      </article>
    );
  };

  const renderList = (mode: "following" | "followers") => {
    const isFollowingList = mode === "following";
    const items = isFollowingList ? following : followers;
    const loading = isFollowingList ? followingLoading : followersLoading;
    const error = isFollowingList ? followingError : followersError;
    const hasMore = isFollowingList ? followingHasMore : followersHasMore;
    const page = isFollowingList ? followingPage : followersPage;
    const load = isFollowingList ? loadFollowing : loadFollowers;
    if (loading && !items.length) return <div className="space-y-2" aria-label="Загрузка списка">{[0, 1, 2].map((item) => <div key={item} className="h-[112px] animate-pulse rounded-[22px] bg-white/[0.045]" />)}</div>;
    if (error && !items.length) return <div className="py-6 text-center"><p className="text-sm text-red-200">{error}</p><button type="button" onClick={() => void load()} className="mt-3 text-sm text-[#ff9a7f]">Повторить</button></div>;
    if (!items.length) return <div className="py-7 text-center"><UsersRound className="mx-auto mb-2 h-7 w-7 text-white/25" /><p className="text-sm font-medium text-white/75">{isFollowingList ? "Вы пока ни на кого не подписаны" : "На вас пока никто не подписан"}</p><p className="mt-1 text-xs text-white/45">{isFollowingList ? "Найдите пользователей YUBERA и подпишитесь на интересные профили" : "Когда пользователи подпишутся на вас, они появятся здесь"}</p></div>;
    return <><div className="space-y-2">{items.map(personCard)}</div>{hasMore && <button type="button" disabled={loading} onClick={() => void load(page + 1, true)} className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-xs text-white/65 transition hover:border-white/20 disabled:opacity-50">{loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Загрузить ещё"}</button>}</>;
  };

  const tabClass = (active: boolean) => active
    ? "flex min-h-[64px] min-w-0 items-center justify-center gap-2 rounded-[18px] border border-[#ff8a3d] bg-gradient-to-r from-[#ff7b24] to-[#f45d24] px-2 text-white shadow-[0_5px_18px_rgba(255,111,42,.2)] sm:min-h-[72px] sm:gap-3 sm:px-4"
    : "flex min-h-[64px] min-w-0 items-center justify-center gap-2 rounded-[18px] border border-white/[0.14] bg-[linear-gradient(115deg,#202129_0%,#191a21_100%)] px-2 text-white/90 transition-colors hover:border-white/25 sm:min-h-[72px] sm:gap-3 sm:px-4";

  const chooseList = (mode: "following" | "followers") => {
    setListMode(mode);
    if (search) setSearch("");
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <label className="flex h-[56px] items-center gap-3 rounded-[17px] border border-white/[0.16] bg-[linear-gradient(110deg,#202129_0%,#191a21_100%)] px-4 transition focus-within:border-white/30 sm:h-[64px] sm:px-5">
        <Search className="h-6 w-6 shrink-0 text-white/90" strokeWidth={2.1} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-base text-white outline-none focus-visible:outline-2 focus-visible:outline-white/40 focus-visible:outline-offset-2 placeholder:text-white/55 sm:text-lg" placeholder="Найти пользователя" aria-label="Найти пользователя" />
        {searchLoading && <LoaderCircle className="h-5 w-5 animate-spin text-[#ff8a3d]" />}
        {search && <button type="button" onClick={() => setSearch("")} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white" aria-label="Очистить поиск"><X className="h-4 w-4" /></button>}
      </label>

      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        <button type="button" onClick={() => chooseList("following")} aria-pressed={listMode === "following"} className={tabClass(listMode === "following")}>
          <UserRound className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" strokeWidth={1.8} />
          <span className="min-w-0 truncate text-xs font-semibold sm:text-base">Мои подписки</span>
          <span className={"rounded-full px-2 py-1 text-xs font-bold tabular-nums sm:px-3 sm:text-sm " + (listMode === "following" ? "bg-black/15 text-white" : "bg-white/[0.13] text-white")}>{followingTotal}</span>
        </button>
        <button type="button" onClick={() => chooseList("followers")} aria-pressed={listMode === "followers"} className={tabClass(listMode === "followers")}>
          <UsersRound className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" strokeWidth={1.8} />
          <span className="min-w-0 truncate text-xs font-semibold sm:text-base">Мои подписчики</span>
          <span className={"rounded-full px-2 py-1 text-xs font-bold tabular-nums sm:px-3 sm:text-sm " + (listMode === "followers" ? "bg-black/15 text-white" : "bg-white/[0.13] text-white")}>{followersTotal}</span>
        </button>
      </div>

      {search.trim() ? (
        <section aria-label="Результаты поиска">
          {searchLoading ? <div className="space-y-2"><div className="h-[112px] animate-pulse rounded-[22px] bg-white/[0.045]" /><div className="h-[112px] animate-pulse rounded-[22px] bg-white/[0.045]" /></div>
            : searchError ? <div role="alert" className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-200">{searchError}<button type="button" onClick={() => setSearch((value) => value + " ")} className="ml-2 underline">Повторить</button></div>
            : searchResults.length ? <div className="space-y-3">{searchResults.map(personCard)}</div>
            : <div className="rounded-[22px] border border-white/10 bg-[#1c1d24] px-4 py-8 text-center"><Search className="mx-auto mb-2 h-7 w-7 text-white/30" /><p className="text-sm text-white/80">Пользователи не найдены</p><p className="mt-1 text-xs text-white/45">Попробуйте изменить имя или username</p></div>}
        </section>
      ) : (
        <section>
          {renderList(listMode)}
        </section>
      )}

      {actionError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-200">{actionError}</p>}
    </div>
  );
}
