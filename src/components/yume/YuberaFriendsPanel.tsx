import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Crown, LoaderCircle, Search, Sparkles, UserPlus, Users, UserRound } from "lucide-react";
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
    <span className={"relative block h-14 w-14 shrink-0 rounded-full " + (hasFrame ? "bg-transparent" : "border border-white/20 bg-[#252630] p-1")}>
      <TelegramAvatarImage
        src={person.telegram_photo_url}
        className={hasFrame ? "absolute inset-[13%] h-[74%] w-[74%] rounded-full object-cover" : "h-full w-full rounded-full object-cover"}
        fallback={<span className={hasFrame ? "absolute inset-[13%] grid h-[74%] w-[74%] place-items-center rounded-full bg-white/5 text-white/55" : "grid h-full w-full place-items-center rounded-full bg-white/5 text-white/55"}><UserRound className="h-7 w-7" /></span>}
      />
      {person.avatar_frame && <img src={"/images/yubera/" + person.avatar_frame} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-contain" />}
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
    const nextFollowing = !Boolean(person.is_following);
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
    return (
      <div key={person.id} className="flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#1d1e25] p-3 transition-colors hover:border-white/15">
        <button type="button" aria-label={"Открыть профиль " + displayName(person)} onClick={() => onOpenProfile(person.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <PersonAvatar person={person} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="block min-w-0 truncate text-sm font-semibold text-white">{displayName(person)}</span>
              {Boolean(person.is_plus) && <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#ff815d]/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-[#ff997e]"><Crown className="h-2.5 w-2.5" />PLUS</span>}
            </span>
            <span className="block truncate text-xs text-white/50">{person.telegram_username ? "@" + person.telegram_username : ""}</span>
            <span className="mt-1 flex min-w-0 items-center gap-1 text-[11px] text-[#ff9a7f]"><Sparkles className="h-3 w-3 shrink-0" /><span className="truncate">Уровень {Math.max(1, Number(person.level) || 1)}</span></span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-white/30" />
        </button>
        <button
          type="button"
          disabled={busyUserId !== null}
          onClick={() => void toggleFollow(person)}
          aria-label={isFollowing ? "Отписаться" : "Подписаться"}
          className={isFollowing
            ? "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-white/75 transition-colors hover:border-[#ff8b6a]/50 hover:text-white disabled:opacity-50"
            : "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#ff7658]/60 bg-[#ff7658] px-3 text-xs font-semibold text-white shadow-[0_3px_14px_rgba(255,118,88,.18)] transition hover:brightness-110 disabled:opacity-50"}
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : isFollowing ? <Check className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
          <span>{busy ? "..." : isFollowing ? "Подписаны" : "Подписаться"}</span>
        </button>
      </div>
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
    if (loading && !items.length) return <div className="space-y-2" aria-label="Загрузка списка">{[0, 1, 2].map((item) => <div key={item} className="h-[82px] animate-pulse rounded-2xl bg-white/[0.04]" />)}</div>;
    if (error && !items.length) return <div className="py-6 text-center"><p className="text-sm text-red-200">{error}</p><button type="button" onClick={() => void load()} className="mt-3 text-sm text-[#ff9a7f]">Повторить</button></div>;
    if (!items.length) return <div className="py-7 text-center"><Users className="mx-auto mb-2 h-7 w-7 text-white/25" /><p className="text-sm font-medium text-white/75">{isFollowingList ? "Вы пока ни на кого не подписаны" : "На вас пока никто не подписан"}</p><p className="mt-1 text-xs text-white/45">{isFollowingList ? "Найдите пользователей YUBERA и подпишитесь на интересные профили" : "Когда пользователи подпишутся на вас, они появятся здесь"}</p></div>;
    return <><div className="space-y-2">{items.map(personCard)}</div>{hasMore && <button type="button" disabled={loading} onClick={() => void load(page + 1, true)} className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-xs text-white/65 transition hover:border-white/20 disabled:opacity-50">{loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Загрузить ещё"}</button>}</>;
  };

  return (
    <div className="space-y-4">
      <div className="relative isolate overflow-hidden rounded-2xl border border-white/10 bg-[#17181e] px-4 py-5">
        <img src="/images/yubera/yubera_banner.webp" alt="" className="pointer-events-none absolute inset-0 -z-10 h-full w-full object-cover object-[center_38%] opacity-90" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgba(12,13,17,.76)_0%,rgba(12,13,17,.34)_62%,rgba(12,13,17,.12)_100%)]" />
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#ff805c] to-[#ff5035] text-white shadow-[0_4px_18px_rgba(255,91,61,.24)]"><Users className="h-6 w-6" /></span>
          <span><h2 className="text-xl font-bold text-white">Друзья</h2><p className="text-sm text-white/70">Подписки, подписчики и поиск пользователей</p></span>
        </div>
      </div>

      <label className="flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-[#17181e] px-4 transition focus-within:border-[#ff7658]/60">
        <Search className="h-4 w-4 shrink-0 text-white/40" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" placeholder="Найти пользователя по нику или @username" aria-label="Поиск пользователей" />
        {searchLoading && <LoaderCircle className="h-4 w-4 animate-spin text-[#ff8a69]" />}
        {search && <button type="button" onClick={() => setSearch("")} className="text-xs text-white/55 transition hover:text-white">Очистить</button>}
      </label>

      {search.trim() ? (
        <section>
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-white"><Search className="h-4 w-4 text-[#ff7658]" />Результаты поиска</h3>
          {searchLoading ? <div className="space-y-2"><div className="h-[82px] animate-pulse rounded-2xl bg-white/[0.04]" /><div className="h-[82px] animate-pulse rounded-2xl bg-white/[0.04]" /></div>
            : searchError ? <div role="alert" className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-200">{searchError}<button type="button" onClick={() => setSearch((value) => value + " ")} className="ml-2 underline">Повторить</button></div>
            : searchResults.length ? <div className="space-y-2">{searchResults.map(personCard)}</div>
            : <div className="rounded-2xl border border-white/10 bg-[#17181e] px-4 py-7 text-center"><Search className="mx-auto mb-2 h-7 w-7 text-white/25" /><p className="text-sm text-white/75">Пользователи не найдены</p><p className="mt-1 text-xs text-white/45">Попробуйте изменить имя или username</p></div>}
        </section>
      ) : (
        <section className="rounded-2xl border border-white/10 bg-[#17181e] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-semibold text-white"><Users className="h-4 w-4 text-[#ff7658]" />{listMode === "following" ? "Мои подписки" : "Мои подписчики"}</h3>
          </div>
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/20 p-1">
            <button type="button" onClick={() => setListMode("following")} aria-pressed={listMode === "following"} className={"rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors " + (listMode === "following" ? "bg-[#ff7658] text-white shadow-[0_3px_14px_rgba(255,118,88,.18)]" : "text-white/55 hover:text-white")}>Мои подписки <span className="ml-1 opacity-75">{followingTotal}</span></button>
            <button type="button" onClick={() => setListMode("followers")} aria-pressed={listMode === "followers"} className={"rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors " + (listMode === "followers" ? "bg-[#ff7658] text-white shadow-[0_3px_14px_rgba(255,118,88,.18)]" : "text-white/55 hover:text-white")}>Мои подписчики <span className="ml-1 opacity-75">{followersTotal}</span></button>
          </div>
          {renderList(listMode)}
        </section>
      )}

      {actionError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-200">{actionError}</p>}
    </div>
  );
}
