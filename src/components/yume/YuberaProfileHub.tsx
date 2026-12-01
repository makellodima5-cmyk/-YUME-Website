import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Bookmark, Check, ChevronRight, ChevronDown, Crown, Eye, FileText, Globe2, Heart, Image as ImageIcon, Info, Layers3, LifeBuoy, LockKeyhole, LogOut, Pencil, Pin, Plus, Search, Settings, Shield, ShieldCheck, Sparkles, Star, Trash2, Type, Users, X } from "lucide-react";
import { TelegramStarsDonation } from "./TelegramStarsDonation";
import { getTelegramWebApp } from "@/lib/telegram-mini-app";
import { YuberaPlusPanel } from "./YuberaPlusPanel";
import { YuberaFriendsPanel } from "./YuberaFriendsPanel";
import { TelegramAvatarImage } from "./TelegramAvatarImage";
import type { Anime } from "@/data/anime";
import { PosterArt } from "./Poster";
import { YUBERA_SUPPORT_LEVELS, YUBERA_XP_LEVELS, YUBERA_XP_REWARDS, YUBERA_XP_RULES } from "@/data/yubera-config";

type Screen = "home" | "edit" | "collections" | "collection-detail" | "create" | "edit-collection" | "friends" | "level" | "support-status" | "plus" | "public-profile" | "public-collections";
type ProfileData = {
  id: string; displayName: string; username: string | null; photoUrl: string | null; avatarUrl?: string | null; avatarDataUrl?: string | null; bio: string;
  avatarFrame: string | null; availableSupportFrames?: string[]; availableAdminFrames?: string[]; isAdmin?: boolean; visibility: "public" | "private"; isPlus: boolean; isFollowing?: boolean;
  followers: number; following: number; publicCollections: number; publicTitles: number; collectionLikes: number;
  xp: { total?: number; level: number; title: string; nextLevel?: number | null; nextTitle?: string | null; nextThreshold?: number | null; progress?: number; remaining?: number };
  support: { level: number; title: string; asset: string | null; total?: number; nextThreshold?: number | null; progress?: number; remaining?: number };
  stats?: { favorites: number; watchlist: number; history: number } | null;
  adminControls?: boolean;
};
type Collection = { id: string; title: string; description: string; cover_key: string | null; is_public: number; is_pinned: number; title_count: number; like_count: number; liked: number; animeIds?: string[] };
type CollectionFormSnapshot = { title: string; description: string; cover: string | null; isPublic: boolean; editingCollectionId: string | null };
type ProfileFormSnapshot = { bio: string; visibility: "public" | "private"; frame: string | null; avatarDataUrl: string | null };
type Props = { animeList: Anime[]; onSelect: (anime: Anime) => void; onBack: () => void; onSettings?: () => void; settingsExpanded?: boolean; onLegal?: () => void; onAbout?: () => void; onAdmin?: () => void; onSupport?: () => void; onAccount?: () => void; onScreenChange?: (screen: Screen) => void; adminUserId?: string | null };

const covers = [
  "YUBERA_Collection_Cover_Action.webp",
  "YUBERA_Collection_Cover_Adventure_Fantasy.webp",
  "YUBERA_Collection_Cover_Romance.webp",
  "YUBERA_Collection_Cover_Slice_of_Life.webp",
  "YUBERA_Collection_Cover_Thriller_Mystery.webp",
];
const levelAssets = ["YUBERA_Level_01_Option_A.webp","YUBERA_Level_02.webp","YUBERA_Level_03.webp","YUBERA_Level_04.webp","YUBERA_Level_05_Transparent.webp","YUBERA_Level_06.webp","YUBERA_Level_07_Transparent.webp","YUBERA_Level_08_Transparent.webp","YUBERA_Level_09_Transparent.webp","YUBERA_Level_10_New_Design.webp"];
const levels = YUBERA_XP_LEVELS.map(({ title, min, max }) => [
  title,
  max === null ? `${min.toLocaleString("ru-RU")}+ XP` : `${min.toLocaleString("ru-RU")}–${max.toLocaleString("ru-RU")} XP`,
] as const);
const adminFrameOptions = ["Admin_Frame_01.webp","Admin_Frame_02.webp","Admin_Frame_03.webp","Admin_Frame_04.webp","Admin_Frame_05.webp","Admin_Frame_06.webp","Admin_Frame_07.webp","Admin_Frame_08.webp"] as const;
const supportFrameOptions = [
  ["YUBERA_Contribution_Avatar_Frame_01_Soyuznik.webp.webp", "Союзник"],
  ["YUBERA_Contribution_Avatar_Frame_02_Storonnik.webp.webp", "Сторонник"],
  ["YUBERA_Contribution_Avatar_Frame_03_Predanniy_Uchastnik.webp.webp", "Преданный участник"],
  ["YUBERA_Contribution_Avatar_Frame_04_Pochetnyy_Pokrovitel.webp", "Почётный покровитель"],
  ["YUBERA_Contribution_Avatar_Frame_05_Legenda_YUBERA.webp", "Легенда YUBERA"],
];
const plusFrameOptions = [
  ["YUBERA_Plus_Avatar_Frame_01_Sakura_Gold.webp", "Sakura Gold"],
  ["YUBERA_Plus_Avatar_Frame_02_Mystic_Kitsune.webp", "Mystic Kitsune"],
  ["YUBERA_Plus_Avatar_Frame_03_Samurai_Steel.webp", "Samurai Steel"],
  ["YUBERA_Plus_Avatar_Frame_04_Celestial_Archive.webp", "Celestial Archive"],
  ["YUBERA_Plus_Avatar_Frame_05_Cyberpunk_Neon.webp", "Cyberpunk Neon"],
];
const supportLevels = YUBERA_SUPPORT_LEVELS.filter((item) => item.level > 0).map(({ title, min, asset }) => [
  title,
  `${min.toLocaleString("ru-RU")} ⭐`,
  asset ?? "",
] as const);
function YuberaCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[18px] border border-white/10 bg-[#17181e] p-3 ${className}`}>{children}</section>;
}

function AdminUserControls({user,onRefresh}:{user:{id:string;username:string;isPlus:boolean;plusExpiresAt:number|null;xpOverride:number|null;supportOverride:number|null;xpLevel:number;supportLevel:number};onRefresh:()=>Promise<void>}){
 const [days,setDays]=useState("30"),[busy,setBusy]=useState(false),[levelBusy,setLevelBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [xp,setXp]=useState(user.xpOverride===null?"":String(user.xpOverride)),[support,setSupport]=useState(user.supportOverride===null?"":String(user.supportOverride));
 const submitPlus=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const amount=Number(days);if(!Number.isSafeInteger(amount)||amount<1||amount>1000000){setError("Срок должен быть целым числом от 1 до 1 000 000 дней.");return;}setBusy(true);setError("");setMessage("");try{const response=await fetch("/api/admin/yubera-plus",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"grant-by-username",username:user.username,days:amount})});const result=await response.json().catch(()=>({})) as {granted?:boolean;expiresAt?:number;error?:string};if(!response.ok||result.granted!==true||typeof result.expiresAt!=="number")throw new Error(result.error==="invalid_duration"?"Некорректный срок выдачи.":result.error??"Не удалось выдать Plus.");setMessage("YUBERA Plus выдан на "+amount+" дн. До "+new Date(result.expiresAt).toLocaleString("ru-RU")+".");await onRefresh();}catch(error){setError(error instanceof Error?error.message:"Ошибка выдачи Plus.");}finally{setBusy(false);}};
 const submitLevels=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();setLevelBusy(true);setError("");setMessage("");try{const response=await fetch("/api/admin/yubera-plus",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"set-user-level-overrides",username:user.username,xpLevel:xp===""?null:Number(xp),supportLevel:support===""?null:Number(support)})});const result=await response.json().catch(()=>({})) as {saved?:boolean;error?:string};if(!response.ok||result.saved!==true)throw new Error(result.error??"Не удалось сохранить назначения.");setMessage("Уровень и статус сохранены.");await onRefresh();}catch(error){setError(error instanceof Error?error.message:"Ошибка сохранения.");}finally{setLevelBusy(false);}};
 return <div className="space-y-4">
  <section><h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Crown className="h-4 w-4 text-[#FF704F]"/>YUBERA Plus</h4>{user.isPlus&&user.plusExpiresAt&&<p className="mb-2 text-xs text-emerald-300">Подписка активна до {new Date(user.plusExpiresAt).toLocaleString("ru-RU")}</p>}<form onSubmit={submitPlus} className="grid gap-2 sm:grid-cols-[1fr_auto]"><label className="grid gap-1 text-sm">Срок подписки, дней<input type="number" min="1" max="1000000" step="1" value={days} onChange={e=>setDays(e.target.value)} required className="min-h-11 rounded-xl border border-white/15 bg-[#191a20] px-3 text-base"/></label><button disabled={busy} className="inline-flex min-h-11 items-center justify-center gap-2 self-end rounded-xl bg-[#FF6847] px-4 py-2 text-sm font-semibold disabled:opacity-50"><Crown className="h-4 w-4"/>{busy?"Выдаём…":"Выдать Plus"}</button></form><p className="mt-1 text-xs text-white/45">При активном Plus новый срок добавляется к текущей дате окончания.</p></section>
  <div className="border-t border-white/10"/>
  <section><h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-[#FF704F]"/>Назначение уровня и статуса</h4><form onSubmit={submitLevels} className="grid gap-3"><label className="grid gap-1 text-sm">Уровень YUBERA<select value={xp} onChange={e=>setXp(e.target.value)} className="min-h-11 rounded-xl border border-white/15 bg-[#191a20] px-3 text-base"><option value="">Автоматически по XP</option>{YUBERA_XP_LEVELS.map(level=><option key={level.level} value={level.level}>{level.level}. {level.title}</option>)}</select></label><label className="grid gap-1 text-sm">Статус поддержки<select value={support} onChange={e=>setSupport(e.target.value)} className="min-h-11 rounded-xl border border-white/15 bg-[#191a20] px-3 text-base"><option value="">Автоматически по пожертвованиям</option>{YUBERA_SUPPORT_LEVELS.map(level=><option key={level.level} value={level.level}>{level.level===0?"Без статуса":level.title}</option>)}</select></label><p className="text-xs text-white/45">Автоматический режим возвращает расчёт по XP и пожертвованиям. Ручное назначение не меняет историю пользователя.</p><button disabled={levelBusy} className="min-h-11 rounded-xl bg-[#FF6847] px-4 py-2 text-sm font-semibold disabled:opacity-50">{levelBusy?"Сохраняем…":"Выдать выбранные назначения"}</button></form></section>
  {message&&<p role="status" className="text-sm text-emerald-300">{message}</p>}{error&&<p role="alert" className="break-words text-sm text-red-300">{error}</p>}
 </div>;
}
async function prepareAvatarDataUrl(file: File): Promise<string> {
  if (file.size > 2 * 1024 * 1024) throw new Error("Изображение должно быть не больше 2 МБ.");
  if (!["image/jpeg", "image/png"].includes(file.type)) throw new Error("Выберите изображение JPG или PNG.");
  if (typeof createImageBitmap !== "function") throw new Error("Браузер не поддерживает обработку изображения. Попробуйте другое устройство.");
  const bitmap = await createImageBitmap(file);
  try {
    const sourceSize = Math.min(bitmap.width, bitmap.height);
    const sx = Math.floor((bitmap.width - sourceSize) / 2);
    const sy = Math.floor((bitmap.height - sourceSize) / 2);
    for (const size of [512, 384, 320, 256]) {
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Не удалось обработать изображение.");
      context.drawImage(bitmap, sx, sy, sourceSize, sourceSize, 0, 0, size, size);
      for (const quality of [0.82, 0.72, 0.62, 0.52]) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= 180_000) return dataUrl;
      }
    }
  } finally { bitmap.close?.(); }
  throw new Error("Не удалось подготовить изображение. Выберите фотографию попроще.");
}

function formatCollectionTitleCount(value: number): string {
  const remainder100 = value % 100;
  const remainder10 = value % 10;
  const word = remainder100 >= 11 && remainder100 <= 14 ? "тайтлов"
    : remainder10 === 1 ? "тайтл"
    : remainder10 >= 2 && remainder10 <= 4 ? "тайтла"
    : "тайтлов";
  return `${value} ${word}`;
}

export function YuberaProfileHub({ animeList, onSelect, onBack, onSettings, settingsExpanded = false, onLegal, onAbout, onAdmin, onSupport, onAccount, onScreenChange, adminUserId = null }: Props) {
  const [screen, setScreen] = useState<Screen>("home");
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [bio, setBio] = useState("");
  const [bioSheet, setBioSheet] = useState<{ title: string; bio: string } | null>(null);
  const [visibility, setVisibility] = useState<"public" | "private">("private");
  const [frame, setFrame] = useState<string | null>(null);
  const [frameCategory, setFrameCategory] = useState<"support" | "plus" | "admin">("support");
  const [profileFormInitial, setProfileFormInitial] = useState<ProfileFormSnapshot>({ bio: "", visibility: "private", frame: null, avatarDataUrl: null });
  const [avatarUploadDataUrl, setAvatarUploadDataUrl] = useState<string | null>(null);
  const [avatarUploadBusy, setAvatarUploadBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [discardProfileOpen, setDiscardProfileOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(true);
  const [collectionFormInitial, setCollectionFormInitial] = useState<CollectionFormSnapshot>({ title: "", description: "", cover: null, isPublic: true, editingCollectionId: null });
  const [collectionFormReturnScreen, setCollectionFormReturnScreen] = useState<Screen>("home");
  const [discardCollectionOpen, setDiscardCollectionOpen] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Collection | null>(null);
  const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
  const [activeCollection, setActiveCollection] = useState<Collection | null>(null);
  const [activeCollectionIsOwner, setActiveCollectionIsOwner] = useState(true);
  const [activeCollectionItems, setActiveCollectionItems] = useState<string[]>([]);
  const [activeCollectionTitleLimit, setActiveCollectionTitleLimit] = useState(50);
  const [collectionReturnScreen, setCollectionReturnScreen] = useState<Screen>("home");
  const [publicProfileReturnScreen, setPublicProfileReturnScreen] = useState<Screen>("home");

  const [animeSearch, setAnimeSearch] = useState("");

  const [publicProfile, setPublicProfile] = useState<ProfileData | null>(null);
  const [adminProfile, setAdminProfile] = useState<{id:string;username:string;displayName:string;xpTotal:number;supportTotal:number;xpLevel:number;xpTitle:string;supportLevel:number;supportTitle:string;xpOverride:number|null;supportOverride:number|null;automaticXpLevel:number;automaticSupportLevel:number;isPlus:boolean;plusExpiresAt:number|null} | null>(null);
  const [publicCollections, setPublicCollections] = useState<Collection[]>([]);
  const [likeBusyCollectionId, setLikeBusyCollectionId] = useState<string | null>(null);
  const [donationOpen, setDonationOpen] = useState(false);



  useEffect(() => {
    if (!bioSheet) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBioSheet(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [bioSheet]);

  useEffect(() => {
    const resetToProfileHome = () => {
      setMenuId(null);
      setScreen("home");
      onScreenChange?.("home");
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("yume-reset-current-tab", resetToProfileHome);
    return () => window.removeEventListener("yume-reset-current-tab", resetToProfileHome);
  }, [onScreenChange]);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/yubera/community?action=me", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось загрузить профиль");
      setProfile(data.profile);
      setCollections(Array.isArray(data.collections) ? data.collections : []);
      setBio(data.profile.bio || "");
      setVisibility(data.profile.visibility || "private");
      setFrame(data.profile.avatarFrame || null);
      setAvatarUploadDataUrl(null);
      setProfileFormInitial({ bio: data.profile.bio || "", visibility: data.profile.visibility || "private", frame: data.profile.avatarFrame || null, avatarDataUrl: null });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ошибка загрузки"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const request = async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/yubera/community", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      const messages: Record<string, string> = {
        invalid_collection: "Проверьте название и описание подборки.",
        collection_limit_reached: "Достигнут лимит подборок для вашего тарифа.",
        collection_title_limit_reached: "Достигнут лимит тайтлов в этой подборке.",
        not_found: "Подборка не найдена или у вас нет доступа.",
        catalog_unavailable: "Каталог временно недоступен. Попробуйте позже.",
        anime_not_found: "Не удалось найти выбранное аниме в каталоге.",
      };
      if (!response.ok) throw new Error(messages[String(data.error)] || "Не удалось выполнить действие. Попробуйте ещё раз.");
      return data;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ошибка запроса"); return null; }
    finally { setBusy(false); }
  };
  const changeScreen = (next: Screen) => { setMenuId(null); setError(""); setScreen(next); onScreenChange?.(next); window.scrollTo({ top: 0, behavior: "auto" }); };
  const orderedCollections = useMemo(() => [...collections].sort((a,b) => Number(b.is_pinned)-Number(a.is_pinned)), [collections]);
  const collectionPosterById = useMemo(() => {
    const posters: Record<string, Anime> = {};
    for (const item of orderedCollections) {
      const candidates = (item.animeIds ?? []).map(id => animeList.find(anime => anime.id === id)).filter((anime): anime is Anime => Boolean(anime?.posterUrl));
      if (candidates.length) posters[item.id] = candidates[Math.floor(Math.random() * candidates.length)];
    }
    return posters;
  }, [orderedCollections, animeList]);
  const pinned = orderedCollections.filter(item => item.is_pinned);
  const rest = orderedCollections.filter(item => !item.is_pinned);


  const viewPublicProfile = async (id: string, adminMode = false) => {
    try {
      if (adminMode && !profile?.isAdmin) throw new Error("Недостаточно прав для администрирования пользователя");
      if (id === profile?.id) { changeScreen("home"); return; }
      const response = await fetch(`/api/yubera/community?action=profile&userId=${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({})) as {profile?:ProfileData;collections?:Collection[];error?:string};
      if (response.ok && data.profile) {
        setPublicProfileReturnScreen(screen);
        setBioSheet(null);
        setPublicProfile(data.profile);
        setPublicCollections(Array.isArray(data.collections) ? data.collections : []);
        setAdminProfile(null);
        if (adminMode && profile?.isAdmin) {
          const adminResponse=await fetch("/api/admin/yubera-plus?userId="+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store"});
          const adminData=await adminResponse.json().catch(()=>({})) as {target?:typeof adminProfile};
          if(adminResponse.ok&&adminData.target)setAdminProfile(adminData.target);
        }
        changeScreen("public-profile");
        return;
      }
      if (adminMode && profile?.isAdmin) {
        const adminResponse = await fetch("/api/admin/yubera-plus?userId=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
        const adminData = await adminResponse.json().catch(() => ({})) as { target?: NonNullable<typeof adminProfile>; error?: string };
        if (adminResponse.ok && adminData.target) {
          setPublicProfileReturnScreen(screen);
          setBioSheet(null);
          setAdminProfile(adminData.target);
          setPublicProfile({
            id: adminData.target.id, displayName: adminData.target.displayName || adminData.target.username, username: adminData.target.username,
            photoUrl: null, bio: "", avatarFrame: null, visibility: "private", isPlus: adminData.target.isPlus,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: adminData.target.xpTotal, level: adminData.target.xpLevel, title: adminData.target.xpTitle },
            support: { level: adminData.target.supportLevel, title: adminData.target.supportTitle, asset: null, total: adminData.target.supportTotal },
          });
          setPublicCollections([]);
          changeScreen("public-profile");
          return;
        }
      }
      throw new Error(data.error || "Профиль недоступен");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Профиль недоступен"); }
  };
  useEffect(() => {
    if (!adminUserId || !profile?.id || !profile.isAdmin) return;
    void viewPublicProfile(adminUserId, true);
  }, [adminUserId, profile?.id, profile?.isAdmin]);
  const follow = async (id: string, following: boolean) => {
    const result = await request({ action: "follow", userId: id, following });
    if (result) {
      await load();
      if (publicProfile?.id === id) setPublicProfile((current) => current ? { ...current, isFollowing: following } : current);
    }
  };
  const togglePublicCollectionLike = async (item: Collection) => {
    if (!publicProfile || likeBusyCollectionId) return;
    const nextLiked = !item.liked;
    const countDelta = nextLiked ? 1 : -1;
    setLikeBusyCollectionId(item.id);
    setPublicCollections((current) => current.map((collection) => collection.id === item.id
      ? { ...collection, liked: nextLiked ? 1 : 0, like_count: Math.max(0, collection.like_count + countDelta) }
      : collection));
    setPublicProfile((current) => current ? { ...current, collectionLikes: Math.max(0, current.collectionLikes + countDelta) } : current);
    try {
      const response = await fetch("/api/yubera/community", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "collection.like", id: item.id, liked: nextLiked }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Не удалось обновить отметку «Нравится»");
    } catch (cause) {
      setPublicCollections((current) => current.map((collection) => collection.id === item.id
        ? { ...collection, liked: item.liked, like_count: item.like_count }
        : collection));
      setPublicProfile((current) => current ? { ...current, collectionLikes: Math.max(0, current.collectionLikes - countDelta) } : current);
      setError(cause instanceof Error ? cause.message : "Не удалось обновить отметку «Нравится»");
    } finally {
      setLikeBusyCollectionId(null);
    }
  };
  const publicCollectionRow = (item: Collection) => (
    <div key={item.id} className="flex items-center gap-3 border-b border-white/5 py-3 last:border-0">
      <button type="button" onClick={() => void openCollection(item, false)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-white/5">
          {item.cover_key ? <img src={"/images/yubera/" + item.cover_key} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center text-white/25"><Layers3 className="h-6 w-6" /></span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">{item.title}</span>
          <span className="block text-xs text-white/45">{formatCollectionTitleCount(item.title_count)}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-white/35" />
      </button>
      <button type="button" disabled={likeBusyCollectionId === item.id} onClick={() => void togglePublicCollectionLike(item)} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-xs text-[#FF5738] disabled:opacity-50" aria-label={item.liked ? "Убрать лайк" : "Поставить лайк"}>
        <Heart className="h-4 w-4" fill={item.liked ? "currentColor" : "none"} />
        <span>{item.like_count}</span>
      </button>
    </div>
  );

  const saveProfile = async () => {
    const result = await request({ action: "profile.update", bio, visibility, avatarFrame: frame, ...(avatarUploadDataUrl ? { avatarDataUrl: avatarUploadDataUrl } : {}) });
    if (result) { await load(); changeScreen("home"); }
  };
  const createCollection = async () => {
    if (!title.trim()) { setError("Укажите название подборки."); return; }
    const result = await request({ action: editingCollectionId ? "collection.update" : "collection.create", ...(editingCollectionId ? { id: editingCollectionId } : {}), title: title.trim(), description: description.trim(), coverKey: cover, isPublic });
    if (result) {
      setTitle(""); setDescription(""); setCover(null); setIsPublic(true); setEditingCollectionId(null);
      setCollectionFormInitial({ title: "", description: "", cover: null, isPublic: true, editingCollectionId: null });
      await load(); changeScreen("collections");
    }
  };
  const collectionAction = async (body: Record<string, unknown>) => {
    const result = await request(body);
    if (result) { setMenuId(null); await load(); }
  };
  const startCreateCollection = () => {
    setCollectionFormReturnScreen(screen);
    const initial = { title: "", description: "", cover: null, isPublic: true, editingCollectionId: null };
    setTitle(initial.title);
    setDescription(initial.description);
    setCover(initial.cover);
    setIsPublic(initial.isPublic);
    setEditingCollectionId(initial.editingCollectionId);
    setCollectionFormInitial(initial);
    changeScreen("create");
  };
  const cancelCollectionForm = () => {
    const dirty = title !== collectionFormInitial.title
      || description !== collectionFormInitial.description
      || cover !== collectionFormInitial.cover
      || isPublic !== collectionFormInitial.isPublic
      || editingCollectionId !== collectionFormInitial.editingCollectionId;
    if (dirty) setDiscardCollectionOpen(true);
    else changeScreen(collectionFormReturnScreen);
  };
  const confirmDiscardCollectionForm = () => {
    setDiscardCollectionOpen(false);
    setTitle("");
    setDescription("");
    setCover(null);
    setIsPublic(true);
    setEditingCollectionId(null);
    setCollectionFormInitial({ title: "", description: "", cover: null, isPublic: true, editingCollectionId: null });
    changeScreen(collectionFormReturnScreen);
  };
  const cancelProfileEdit = () => {
    const dirty = bio !== profileFormInitial.bio || visibility !== profileFormInitial.visibility || frame !== profileFormInitial.frame || avatarUploadDataUrl !== profileFormInitial.avatarDataUrl;
    if (dirty) setDiscardProfileOpen(true);
    else changeScreen("home");
  };
  const confirmDiscardProfileEdit = () => {
    setDiscardProfileOpen(false);
    setBio(profileFormInitial.bio);
    setVisibility(profileFormInitial.visibility);
    setFrame(profileFormInitial.frame);
    setAvatarUploadDataUrl(profileFormInitial.avatarDataUrl);
    changeScreen("home");
  };

  const onAvatarFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
    setAvatarUploadBusy(true); setError("");
    try { setAvatarUploadDataUrl(await prepareAvatarDataUrl(file)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось загрузить изображение."); }
    finally { setAvatarUploadBusy(false); }
  };

  const goBack = () => {
    if (screen === "home") onBack();
    else if (screen === "public-collections") changeScreen("public-profile");
    else if (screen === "public-profile") { setAdminProfile(null); changeScreen(publicProfileReturnScreen); }
    else if (screen === "collection-detail" && !activeCollectionIsOwner) changeScreen(collectionReturnScreen);
    else if (screen === "edit") cancelProfileEdit();
    else if (screen === "create" || screen === "edit-collection") cancelCollectionForm();
    else changeScreen("home");
  };
  useEffect(() => {
    if (screen === "home" || !getTelegramWebApp()?.initData) return;
    const handleTelegramBack = (event: Event) => {
      event.preventDefault();
      goBack();
    };
    window.addEventListener("yume-telegram-back", handleTelegramBack);
    return () => window.removeEventListener("yume-telegram-back", handleTelegramBack);
  }, [screen]);

  const Header = ({ title: heading, subtitle }: { title: string; subtitle?: string }) => (
    <div className="mb-3 flex items-center gap-3">
      {!getTelegramWebApp()?.initData && <button type="button" onClick={goBack} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-white" aria-label="Назад"><ArrowLeft className="h-5 w-5" /></button>}
      <div className="min-w-0"><h2 className="text-xl font-bold text-white">{heading}</h2>{subtitle && <p className="text-sm text-white/55">{subtitle}</p>}</div>
    </div>
  );
  const Action = ({ icon, label, onClick, detail, expanded, controls }: { icon: React.ReactNode; label: string; onClick: () => void; detail?: string; expanded?: boolean; controls?: string }) => (
    <button type="button" onClick={onClick} aria-expanded={expanded} aria-controls={controls} className={`flex min-h-[68px] w-full items-center gap-3 rounded-[14px] border px-3 py-2.5 text-left transition hover:border-white/20 ${label === "Панель администратора" ? "border-[#FF5738]/45 bg-[#FF5738]/[0.09]" : "border-white/10 bg-[#17181e]"}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${label === "Панель администратора" ? "bg-[#FF5738]/25 text-[#FF704F]" : "bg-[#FF5738]/15 text-[#FF6847]"}`}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-[14px] font-semibold leading-tight text-white">{label}</span>{detail && <span className="mt-0.5 block whitespace-normal break-words text-[12px] leading-snug text-white/55">{detail}</span>}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
    </button>
  );
  const avatar = (p: ProfileData | null, size = "h-[76px] w-[76px]") => {
    const avatarSource = p?.avatarDataUrl || p?.avatarUrl || p?.photoUrl;
    const hasFrame = Boolean(p?.avatarFrame);
    const adminFrame = Boolean(p?.avatarFrame?.startsWith("Admin_Frame_"));
    return (
      <div className={`relative ${size} shrink-0 rounded-full ${hasFrame ? "bg-transparent" : "border-2 border-[#FF5738] bg-[#252630] p-1"}`}>
        <TelegramAvatarImage
          src={avatarSource}
          loading="eager"
          className={hasFrame ? `absolute ${adminFrame ? "inset-[17%] h-[66%] w-[66%]" : "inset-[14%] h-[72%] w-[72%]"} rounded-full object-cover` : "h-full w-full rounded-full object-cover"}
          fallback={hasFrame
            ? <div className={`absolute ${adminFrame ? "inset-[17%] h-[66%] w-[66%]" : "inset-[14%] h-[72%] w-[72%]"} grid place-items-center rounded-full text-2xl text-white/50`}><Users /></div>
            : <div className="grid h-full w-full place-items-center rounded-full text-2xl text-white/50"><Users /></div>}
        />
        {p?.avatarFrame && <img src={`/images/yubera/${p.avatarFrame}`} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-contain" />}
      </div>
    );
  };
  const openCollection = async (item: Collection, isOwner = true) => {
    try {
      setCollectionReturnScreen(screen);
      const response = await fetch(`/api/yubera/community?action=collection&id=${encodeURIComponent(item.id)}`, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось открыть подборку");
      setActiveCollection(item);
      setActiveCollectionTitleLimit(data.titleLimit === 300 ? 300 : 50);
      setActiveCollectionIsOwner(isOwner);
      setActiveCollectionItems(Array.isArray(data.items) ? data.items.map((entry: { anime_id: string }) => entry.anime_id) : []);
      setAnimeSearch("");
      changeScreen("collection-detail");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось открыть подборку"); }
  };
  const collectionRow = (item: Collection) => (
    <div key={item.id} className="relative flex items-center gap-3 border-b border-white/5 py-3 last:border-0">
      <button type="button" onClick={() => void openCollection(item)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-white/5">{item.cover_key && <img src={`/images/yubera/${item.cover_key}`} alt="" className="h-full w-full object-cover" />}{Boolean(item.is_pinned) && <span className="absolute left-1 top-1 rounded-full bg-[#FF5738] p-1 text-white"><Pin className="h-3 w-3" /></span>}</div>
        <span className="min-w-0"><span className="block truncate font-semibold text-white">{item.title}</span><span className="text-xs text-white/50">{formatCollectionTitleCount(item.title_count)} · {item.like_count} лайков</span></span>
      </button>
      <button type="button" onClick={() => setMenuId(menuId === item.id ? null : item.id)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/5 text-white/70" aria-label="Действия подборки">•••</button>
      {menuId === item.id && <>
        <button type="button" aria-label="Закрыть меню" onClick={() => setMenuId(null)} className="fixed inset-0 z-10 cursor-default" />
        <div className="absolute right-10 top-12 z-20 w-52 rounded-xl border border-white/15 bg-[#202127] p-1 shadow-2xl">
          <button onClick={() => void collectionAction({action:"collection.pin",id:item.id,pinned:!item.is_pinned})} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-white hover:bg-white/5"><Pin className="h-4 w-4 text-white/55"/>{item.is_pinned ? "Открепить" : "Закрепить"}</button>
          <div className="mx-2 h-px bg-white/10" />
          <button onClick={() => {setCollectionFormReturnScreen("collections");setTitle(item.title);setDescription(item.description);setIsPublic(Boolean(item.is_public));setCover(item.cover_key);setEditingCollectionId(item.id);setCollectionFormInitial({title:item.title,description:item.description,cover:item.cover_key,isPublic:Boolean(item.is_public),editingCollectionId:item.id});setMenuId(null);changeScreen("edit-collection");}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-white hover:bg-white/5"><Pencil className="h-4 w-4 text-white/55"/>Редактировать</button>
          <div className="mx-2 h-px bg-white/10" />
          <button onClick={() => {setDeleteTarget(item);setMenuId(null);}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-[#FF5738] hover:bg-white/5"><Trash2 className="h-4 w-4"/>Удалить</button>
        </div>
      </>}
    </div>
  );

  if (!profile) return <div className="mx-auto max-w-3xl px-4 py-8 text-white"><Header title="YUBERA" />{error ? <p role="alert" className="text-sm text-red-300">{error}</p> : <div className="animate-pulse space-y-3"><div className="h-28 rounded-2xl bg-white/5"/><div className="h-20 rounded-2xl bg-white/5"/></div>}</div>;

  const xpTotal = profile.xp.total ?? 0;
  const currentXpLevel = YUBERA_XP_LEVELS.find((item) => item.level === profile.xp.level);
  const nextXpLevel = YUBERA_XP_LEVELS.find((item) => item.level === profile.xp.level + 1);
  const nextXpThreshold = profile.xp.nextThreshold ?? nextXpLevel?.min ?? null;
  const xpProgress = nextXpThreshold !== null && typeof profile.xp.progress === "number"
    ? Math.max(0, Math.min(100, profile.xp.progress))
    : null;
  const levelTitle = profile.xp.title || currentXpLevel?.title || `Уровень ${profile.xp.level}`;
  const levelAsset = levelAssets[profile.xp.level - 1] || levelAssets[0];

  return <div className="mx-auto w-full max-w-none px-0 pb-3 pt-0 text-white">
    {screen === "home" && !getTelegramWebApp()?.initData && <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80" aria-label="Назад"><ArrowLeft className="h-4 w-4" />Назад</button>}
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
    {screen === "home" && <>
      <section aria-label="Профиль пользователя" className="rounded-[24px] border border-white/10 bg-[#17181e] p-4 sm:p-5">
        <div className="flex items-start gap-3">
          {avatar(profile, "h-[88px] w-[88px] sm:h-[104px] sm:w-[104px]")}
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <h2 className="min-w-0 text-lg font-bold leading-tight sm:text-2xl">{profile.displayName}</h2>
              {profile.isPlus && <span className="rounded-full border border-[#ffc66d]/50 bg-[#ffc66d]/10 px-2 py-0.5 text-[10px] font-bold text-[#ffc66d]">PLUS</span>}
              {profile.isAdmin && <span className="rounded-full border border-[#FF5738]/45 bg-[#FF5738]/10 px-2 py-0.5 text-[10px] font-bold text-[#FF704F]">АДМИН</span>}
            </div>
            {profile.username && <p className="mt-1 break-words text-sm text-white/60">@{profile.username}</p>}
            {profile.bio.trim() && <div className="mt-2"><p className="line-clamp-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/75">{profile.bio}</p>{profile.bio.length > 100 && <button type="button" onClick={() => setBioSheet({ title: "Описание профиля", bio: profile.bio })} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#FF704F]">Читать полностью <ChevronDown className="h-3.5 w-3.5"/></button>}</div>}
          </div>
          <button type="button" onClick={() => changeScreen("edit")} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]" aria-label="Редактировать профиль"><Pencil className="h-4 w-4"/></button>
        </div>
      </section>
      <section aria-label="Уровень и поддержка проекта" className="mt-3 rounded-[22px] border border-white/10 bg-[#17181e] p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => changeScreen("level")} aria-label={`Уровень ${profile.xp.level}: ${levelTitle}`} className="flex min-w-0 items-center gap-2 text-left"><img src={`/images/yubera/${levelAsset}`} alt="" className="h-10 w-10 shrink-0 object-contain sm:h-12 sm:w-12"/><span className="min-w-0"><b className="block text-sm leading-tight sm:text-base">Уровень {profile.xp.level}</b><span className="mt-0.5 block line-clamp-2 text-xs leading-snug text-white/60">{levelTitle}</span></span></button>
          <button type="button" onClick={() => changeScreen("support-status")} aria-label={`Статус поддержки: ${profile.support.title}`} className="flex min-w-0 items-center gap-2 border-l border-white/10 pl-3 text-left">{profile.support.asset ? <img src={`/images/yubera/${profile.support.asset}`} alt="" className="h-10 w-10 shrink-0 object-contain sm:h-12 sm:w-12"/> : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FF5738]/15 text-[#FF704F]"><Star className="h-5 w-5"/></span>}<span className="min-w-0"><b className="block text-sm leading-tight sm:text-base">Поддержка проекта</b><span className="mt-0.5 block line-clamp-2 text-xs leading-snug text-[#FF9A77]">{profile.support.level > 0 ? profile.support.title : "Без статуса"}</span><span className="mt-0.5 block text-[10px] text-white/45">Статус поддержки</span></span></button>
        </div>
        {nextXpThreshold !== null && xpProgress !== null && <div className="mt-3"><div data-testid="profile-xp-progress" className="h-2 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-[#FF5738] transition-[width] duration-300" style={{width:`${xpProgress}%`}}/></div><div className="mt-2 flex items-start justify-between gap-2 text-[11px] leading-snug text-white/65 sm:text-xs"><span>{xpTotal.toLocaleString("ru-RU")} / {nextXpThreshold.toLocaleString("ru-RU")} XP</span><span className="text-right">До {profile.xp.nextLevel ?? profile.xp.level + 1} уровня: {Math.max(0, nextXpThreshold - xpTotal).toLocaleString("ru-RU")} XP</span></div></div>}
        {nextXpThreshold === null && <p className="mt-3 text-xs text-[#FF9A77]">Максимальный уровень достигнут</p>}
      </section>
      <section aria-label="Счётчики профиля" className="mt-3 grid grid-cols-3 gap-2">
        {[
          {label:"Подборок",value:collections.length,icon:<Layers3 className="h-5 w-5"/>},
          {label:"Тайтлов",value:collections.reduce((sum,item)=>sum+(item.animeIds?.length ?? item.title_count),0),icon:<Bookmark className="h-5 w-5"/>},
          {label:"Лайков",value:collections.reduce((sum,item)=>sum+item.like_count,0),icon:<Heart className="h-5 w-5"/>},
        ].map(stat=><div key={stat.label} className="rounded-[18px] border border-white/10 bg-[#202127] px-2 py-3 text-center"><span className="mx-auto mb-1 grid h-6 w-6 place-items-center text-[#FF704F]">{stat.icon}</span><b className="block text-xl font-bold leading-none sm:text-2xl">{stat.value.toLocaleString("ru-RU")}</b><span className="mt-1 block text-xs text-white/60">{stat.label}</span></div>)}
      </section>
      <section className="mt-3 rounded-[22px] border border-white/10 bg-[#17181e] p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-base font-semibold"><Layers3 className="h-5 w-5 text-[#FF704F]"/>Мои подборки</h3><button type="button" onClick={() => changeScreen("collections")} className="shrink-0 text-xs font-semibold text-[#FF704F]">Все подборки <ChevronRight className="inline h-3.5 w-3.5"/></button></div>
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"><button type="button" onClick={startCreateCollection} className="relative flex h-[235px] w-[176px] shrink-0 snap-start flex-col items-center justify-center rounded-[18px] border border-dashed border-white/25 bg-white/[0.025] text-center text-sm text-white/65"><Plus className="mb-2 h-8 w-8 text-[#FF704F]"/><span className="font-semibold">Создать подборку</span></button>
          {orderedCollections.slice(0,5).map(item=>{const poster=collectionPosterById[item.id];return <button type="button" key={item.id} onClick={() => void openCollection(item)} className="relative h-[235px] w-[176px] shrink-0 snap-start overflow-hidden rounded-[18px] border border-white/10 bg-[#202127] text-left">{poster ? <PosterArt anime={poster} className="absolute inset-0 h-full w-full object-cover"/> : <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-[#24242b] to-[#101116] text-white/20"><Layers3 className="h-10 w-10"/></div>}<div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/25 to-transparent"/><span className="absolute inset-x-3 bottom-3"><b className="block line-clamp-2 text-sm leading-tight text-white">{item.title}</b><span className="mt-2 flex items-center gap-1.5 text-[11px] text-white/75">{item.is_public ? <Globe2 className="h-3.5 w-3.5"/> : <LockKeyhole className="h-3.5 w-3.5"/>}{item.is_public ? "Публичная" : "Приватная"}</span><span className="mt-1.5 flex items-center gap-1 text-xs text-[#FF704F]"><Heart className="h-3.5 w-3.5" />{item.like_count.toLocaleString("ru-RU")}</span></span></button>;})}
        </div>
      </section>
      <div className="mt-3 space-y-2"><Action icon={<Users />} label="Друзья" detail="Подписки, подписчики и поиск" onClick={() => changeScreen("friends")} /><Action icon={<Settings />} label="Настройки приложения" detail="Тема, язык и другие параметры" onClick={() => onSettings?.()} expanded={settingsExpanded} controls="app-settings" /><Action icon={<ShieldCheck />} label="Правовая информация" detail="Пользовательское соглашение, политика конфиденциальности" onClick={() => onLegal?.()} /><Action icon={<Info />} label="О Yubera" detail="О проекте и версии сайта" onClick={() => onAbout?.()} />{profile.isAdmin && <Action icon={<Shield />} label="Панель администратора" detail="Управление сайтом и каталогом" onClick={() => onAdmin?.()} />}<Action icon={<LifeBuoy />} label="Поддержка" detail="Помощь и сообщения о проблемах" onClick={() => onSupport?.()} /></div>
    </>}
    {screen === "edit" && <>
      <Header title="Редактирование профиля" subtitle="Настройте описание, видимость и оформление профиля"/>
      <div className="space-y-3">
        <YuberaCard className="p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <div className="shrink-0">{avatar(avatarUploadDataUrl ? { ...profile, photoUrl: avatarUploadDataUrl, avatarUrl: null, avatarDataUrl: null } : profile,"h-[88px] w-[88px] sm:h-[104px] sm:w-[104px]")}</div>
            <div className="min-w-0 flex-1"><h3 className="truncate text-xl font-bold text-white sm:text-2xl">{profile.displayName}</h3><p className="mt-1 truncate text-sm text-white/55 sm:text-base">@{profile.username || "username"}</p><input ref={avatarInputRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={onAvatarFileChange}/><button type="button" disabled={avatarUploadBusy} onClick={()=>avatarInputRef.current?.click()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-sm font-semibold text-white/85 disabled:opacity-50"><ImageIcon className="h-4 w-4 text-[#FF704F]"/>{avatarUploadBusy?"Обрабатываем…":"Загрузить"}</button><p className="mt-1 text-[11px] text-white/40">JPG или PNG, до 2 МБ</p></div>
          </div>
          <div className="mt-4 flex items-start gap-3 rounded-2xl bg-white/[0.055] px-4 py-3 text-sm leading-relaxed text-white/65"><Info className="mt-0.5 h-5 w-5 shrink-0 text-white/60"/><span>Никнейм и Telegram username берутся из аккаунта. Загруженный аватар применится после сохранения.</span></div>
        </YuberaCard>
        <YuberaCard className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3"><label htmlFor="yubera-profile-bio" className="flex min-w-0 items-center gap-3 text-base font-semibold sm:text-lg"><FileText className="h-7 w-7 shrink-0 text-[#FF5738]"/><span>Описание профиля</span></label><span className="shrink-0 text-xs tabular-nums text-white/50 sm:text-sm">{bio.length} / 250</span></div>
          <textarea id="yubera-profile-bio" value={bio} onChange={e=>setBio(e.target.value)} maxLength={250} rows={3} className="min-h-[92px] w-full resize-y rounded-2xl border border-white/15 bg-black/20 px-4 py-3 text-[15px] leading-relaxed text-white outline-none placeholder:text-white/40 focus:border-[#FF704F]" placeholder="Расскажите о себе"/>
        </YuberaCard>
        <YuberaCard className="p-4 sm:p-5">
          <div className="mb-3 flex items-start gap-3"><Eye className="mt-0.5 h-8 w-8 shrink-0 text-[#FF5738]"/><div className="min-w-0"><h3 className="text-base font-bold sm:text-lg">Видимость профиля</h3><p className="mt-1 text-sm leading-relaxed text-white/55">Определите, кто может находить и просматривать ваш профиль.</p></div></div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <button type="button" aria-pressed={visibility==="public"} onClick={()=>setVisibility("public")} className={"flex min-h-[126px] min-w-0 flex-col rounded-2xl border p-3 text-left transition-all duration-200 sm:p-4 "+(visibility==="public"?"-translate-y-0.5 border-[#FF6847] bg-[#FF5738]/[0.13] shadow-[0_0_18px_rgba(255,87,56,0.10)]":"border-white/10 bg-white/[0.02] hover:border-white/20")}><Globe2 className={"mb-2 h-7 w-7 "+(visibility==="public"?"text-[#FF704F]":"text-white/45")}/><b className="text-sm sm:text-base">Публичный</b><span className="mt-1 flex-1 text-xs leading-snug text-white/55 sm:text-sm">Доступен в поиске и открыт для всех</span><span className={"mt-3 flex items-center gap-1.5 text-xs font-semibold "+(visibility==="public"?"text-[#FF704F]":"text-white/35")}><span className={"grid h-5 w-5 place-items-center rounded-full border "+(visibility==="public"?"border-[#FF704F] bg-[#FF5738]":"border-white/35")}>{visibility==="public"&&<Check className="h-3.5 w-3.5 text-white"/>}</span>{visibility==="public"?"Выбран":""}</span></button>
            <button type="button" aria-pressed={visibility==="private"} onClick={()=>setVisibility("private")} className={"flex min-h-[126px] min-w-0 flex-col rounded-2xl border p-3 text-left transition-all duration-200 sm:p-4 "+(visibility==="private"?"-translate-y-0.5 border-[#FF6847] bg-[#FF5738]/[0.13] shadow-[0_0_18px_rgba(255,87,56,0.10)]":"border-white/10 bg-white/[0.02] hover:border-white/20")}><LockKeyhole className={"mb-2 h-7 w-7 "+(visibility==="private"?"text-[#FF704F]":"text-white/45")}/><b className="text-sm sm:text-base">Закрытый</b><span className="mt-1 flex-1 text-xs leading-snug text-white/55 sm:text-sm">Не отображается в поиске и недоступен для общего доступа</span><span className={"mt-3 flex items-center gap-1.5 text-xs font-semibold "+(visibility==="private"?"text-[#FF704F]":"text-white/35")}><span className={"grid h-5 w-5 place-items-center rounded-full border "+(visibility==="private"?"border-[#FF704F] bg-[#FF5738]":"border-white/35")}>{visibility==="private"&&<Check className="h-3.5 w-3.5 text-white"/>}</span>{visibility==="private"?"Выбран":""}</span></button>
          </div>
        </YuberaCard>
        <YuberaCard className="p-4 sm:p-5">
          <div className="mb-3 flex items-start gap-3"><ImageIcon className="mt-0.5 h-8 w-8 shrink-0 text-[#FF5738]"/><div className="min-w-0"><h3 className="text-base font-bold sm:text-lg">Рамка аватара</h3><p className="mt-1 text-sm text-white/55">Выберите рамку для своего аватара.</p></div></div>
          <div className={`mb-3 grid ${profile.isAdmin?"grid-cols-3":"grid-cols-2"} rounded-full border border-white/15 bg-black/20 p-1`}>
            <button type="button" aria-pressed={frameCategory==="support"} onClick={()=>setFrameCategory("support")} className={"flex min-h-11 items-center justify-center gap-2 rounded-full px-2 text-xs font-semibold transition-all duration-200 sm:text-sm "+(frameCategory==="support"?"border border-[#FF704F] bg-[#FF5738]/15 text-white shadow-[0_0_14px_rgba(255,87,56,0.12)]":"text-white/50")}><Star className={"h-5 w-5 "+(frameCategory==="support"?"fill-[#FF5738] text-[#FF704F]":"")}/>За поддержку</button>
            <button type="button" aria-pressed={frameCategory==="plus"} onClick={()=>setFrameCategory("plus")} className={"flex min-h-11 items-center justify-center gap-2 rounded-full px-2 text-xs font-semibold transition-all duration-200 sm:text-sm "+(frameCategory==="plus"?"border border-[#FF704F] bg-[#FF5738]/15 text-white shadow-[0_0_14px_rgba(255,87,56,0.12)]":"text-white/50")}><Crown className={"h-5 w-5 "+(frameCategory==="plus"?"text-[#FF704F]":"")}/>YUBERA Plus</button>
            {profile.isAdmin && <button type="button" aria-pressed={frameCategory==="admin"} onClick={()=>setFrameCategory("admin")} className={"flex min-h-11 items-center justify-center gap-1 rounded-full px-1 text-[10px] font-semibold transition-all duration-200 sm:text-sm "+(frameCategory==="admin"?"border border-[#FF704F] bg-[#FF5738]/15 text-white shadow-[0_0_14px_rgba(255,87,56,0.12)]":"text-white/50")}><ShieldCheck className="h-4 w-4 shrink-0"/>Админ</button>}
          </div>
          <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain pb-3 pt-1 [scrollbar-width:thin]">
            <button type="button" aria-pressed={frame===null} onClick={()=>setFrame(null)} className={"relative flex w-[112px] shrink-0 snap-start flex-col items-center rounded-2xl border p-3 transition-all duration-200 sm:w-[128px] "+(frame===null?"-translate-y-0.5 scale-[1.02] border-[#FF6847] bg-[#FF5738]/[0.12] shadow-[0_0_18px_rgba(255,87,56,0.14)]":"border-white/10 bg-white/[0.025]")}><span className="relative grid h-[82px] w-[82px] place-items-center rounded-full transition-all duration-200" style={{boxShadow:frame===null?"0 0 0 3px #FF5738,0 0 18px rgba(255,87,56,.35)":"none"}}><span className="grid h-[68px] w-[68px] place-items-center rounded-full border border-white/15 bg-white/[0.04]"><Users className="h-8 w-8 text-white/45"/></span></span><span className="mt-2 text-xs font-medium text-white/80">Без рамки</span>{frame===null&&<span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-[#FF5738] text-white shadow-lg"><Check className="h-3.5 w-3.5"/></span>}</button>
            {(frameCategory==="support"?supportFrameOptions:frameCategory==="plus"?plusFrameOptions:adminFrameOptions.map((asset,index)=>[asset,`Административная ${index+1}`] as const)).map(([asset,label],index)=>{
              const unlocked=frameCategory==="support"?(profile.availableSupportFrames??[]).includes(asset):frameCategory==="plus"?profile.isPlus:profile.isAdmin&&(profile.availableAdminFrames??[]).includes(asset);
              const supportLevel=YUBERA_SUPPORT_LEVELS[index+1];
              const caption=frameCategory==="support"?(supportLevel?`От ${supportLevel.min.toLocaleString("ru-RU")} ⭐`:"Поддержка"):frameCategory==="plus"?"YUBERA Plus":"Администратор";
              return <button key={asset} type="button" aria-pressed={frame===asset} disabled={!unlocked} onClick={()=>setFrame(asset)} className={"relative flex w-[112px] shrink-0 snap-start flex-col items-center rounded-2xl border p-3 transition-all duration-200 sm:w-[128px] "+(frame===asset?"-translate-y-0.5 scale-[1.02] border-[#FF6847] bg-[#FF5738]/[0.12] shadow-[0_0_18px_rgba(255,87,56,0.14)]":"border-white/10 bg-white/[0.025]")+(unlocked?" hover:border-white/25":" cursor-not-allowed opacity-45")}>
                <span className="relative grid h-[82px] w-[82px] place-items-center"><span className="absolute inset-[10%] rounded-full bg-black/35"/><img src={`/images/yubera/${asset}`} alt="" className="absolute inset-0 h-full w-full object-contain"/></span>
                <span className="mt-2 text-center text-[11px] font-semibold leading-tight text-white/85">{caption}</span>
                {!unlocked&&<LockKeyhole className="absolute right-2 top-2 h-4 w-4 text-white/75 drop-shadow"/>}
                {frame===asset&&<span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-[#FF5738] text-white shadow-lg"><Check className="h-3.5 w-3.5"/></span>}
              </button>;
            })}
          </div>
          <div className="flex items-start gap-3 rounded-2xl bg-white/[0.055] px-4 py-3 text-xs leading-relaxed text-white/60 sm:text-sm">{frameCategory==="support"?<Sparkles className="mt-0.5 h-5 w-5 shrink-0"/>:<Crown className="mt-0.5 h-5 w-5 shrink-0"/>}<span>{frameCategory==="support"?"Рамки за поддержку открываются в зависимости от накопительного вклада в проект. Открытые рамки остаются у вас навсегда.":frameCategory==="plus"?"Рамки YUBERA Plus доступны при активной подписке. После её окончания такая рамка перестаёт отображаться.":"Административные рамки доступны только подтверждённому администратору YUBERA."}</span></div>
        </YuberaCard>
        <div className="space-y-2 pt-1">
          <button type="button" disabled={busy} onClick={()=>void saveProfile()} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FF5738] to-[#FF6245] px-4 py-3 text-base font-bold text-white shadow-[0_5px_20px_rgba(255,87,56,.18)] transition hover:brightness-110 disabled:opacity-50"><Check className="h-5 w-5"/>Сохранить изменения</button>
          <button type="button" disabled={busy} onClick={cancelProfileEdit} className="min-h-14 w-full rounded-full border border-white/20 bg-white/[0.025] px-4 py-3 text-base font-semibold text-white transition hover:bg-white/[0.07] disabled:opacity-50">Отменить</button>
        </div>
      </div>
    </>}
    {screen === "collection-detail" && activeCollection && <><Header title={activeCollection.title} subtitle={activeCollection.description || "Подборка аниме"}/><YuberaCard><div className="mb-3 flex items-center justify-between"><b>{activeCollectionItems.length} / {activeCollectionTitleLimit} тайтлов</b><span className="text-xs text-white/45">{activeCollection.is_public ? "Публичная" : "Приватная"}</span></div>{activeCollectionItems.length ? activeCollectionItems.map(id=>{const anime=animeList.find(item=>item.id===id);return <div key={id} className="flex items-center gap-3 border-b border-white/5 py-3 last:border-0">{anime?.posterUrl ? <img src={anime.posterUrl} alt="" className="h-16 w-12 rounded-lg object-cover"/> : <div className="h-16 w-12 rounded-lg bg-white/5"/>}<button onClick={()=>anime&&onSelect(anime)} className="min-w-0 flex-1 text-left"><b className="block truncate">{anime?.title || `Аниме #${id}`}</b><span className="text-xs text-white/45">{anime?.original || ""}</span></button>{activeCollectionIsOwner && <button disabled={busy} onClick={async()=>{const result=await request({action:"collection.item.remove",id:activeCollection.id,animeId:id});if(result){setActiveCollectionItems(items=>items.filter(value=>value!==id));await load();}}} className="rounded-lg bg-white/5 p-2 text-white/55" aria-label="Убрать из подборки"><Trash2 className="h-4 w-4"/></button>}</div>}) : <p className="py-5 text-center text-sm text-white/45">В этой подборке пока нет аниме</p>}</YuberaCard>{activeCollectionIsOwner && <YuberaCard className="mt-3"><h3 className="mb-3 font-semibold">Добавить аниме</h3><input value={animeSearch} onChange={e=>setAnimeSearch(e.target.value)} placeholder="Найти аниме в каталоге" className="mb-3 w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm"/><div className="max-h-80 space-y-1 overflow-y-auto">{animeList.filter(item=>!activeCollectionItems.includes(item.id)&&(!animeSearch.trim()||[item.title,item.englishTitle,item.original].filter(Boolean).some(value=>value!.toLocaleLowerCase().includes(animeSearch.toLocaleLowerCase())))).slice(0,30).map(anime=><div key={anime.id} className="flex items-center gap-3 rounded-lg p-2 hover:bg-white/5">{anime.posterUrl?<img src={anime.posterUrl} alt="" className="h-12 w-9 rounded object-cover"/>:<div className="h-12 w-9 rounded bg-white/5"/>}<span className="min-w-0 flex-1 truncate text-sm">{anime.title}</span><button disabled={busy||activeCollectionItems.length >= activeCollectionTitleLimit} onClick={async()=>{const result=await request({action:"collection.item.add",id:activeCollection.id,animeId:anime.id});if(result){setActiveCollectionItems(items=>[...items,anime.id]);await load();}}} className="rounded-lg bg-[#FF5738]/15 px-3 py-2 text-xs font-semibold text-[#FF5738]">Добавить</button></div>)}</div></YuberaCard>}</>}{screen === "collections" && <><Header title="Мои подборки" subtitle="Ваши личные подборки аниме"/>{pinned.length>0 && <YuberaCard className="mb-3"><h3 className="mb-2 font-semibold"><Pin className="mr-2 inline h-4 w-4 text-[#FF5738]"/>Закреплённые подборки <span className="float-right rounded-full bg-white/10 px-2 text-xs">{pinned.length}</span></h3>{pinned.map(collectionRow)}</YuberaCard>}<YuberaCard className="mb-4"><h3 className="mb-2 font-semibold"><Layers3 className="mr-2 inline h-4 w-4 text-[#FF5738]"/>Остальные подборки <span className="float-right rounded-full bg-white/10 px-2 text-xs">{rest.length}</span></h3>{rest.length?rest.map(collectionRow):<p className="py-4 text-center text-sm text-white/45">Пока нет подборок</p>}</YuberaCard><button onClick={startCreateCollection} className="w-full rounded-2xl border border-dashed border-white/30 py-4 font-semibold"><Plus className="mr-2 inline h-5 w-5"/>Создать подборку</button></>}
    {(screen === "create" || screen === "edit-collection") && <>
      <Header title={screen === "edit-collection" ? "Редактировать подборку" : "Создать подборку"} subtitle="Соберите аниме в одном месте" />
      <div className="space-y-3">
        <YuberaCard>
          <div className="mb-3 flex items-center justify-between gap-3">
            <label htmlFor="yubera-collection-title" className="flex items-center gap-2 text-sm font-semibold"><Type className="h-4 w-4 text-[#FF5738]" />Название подборки</label>
            <span className="text-xs tabular-nums text-white/40">{title.length} / 50</span>
          </div>
          <input id="yubera-collection-title" value={title} onChange={e=>setTitle(e.target.value)} maxLength={50} className="w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm outline-none focus:border-[#FF5738]" placeholder="Введите название" aria-required="true" aria-invalid={!title.trim() && Boolean(error)} />
          {!title.trim() && error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        </YuberaCard>
        <YuberaCard>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-[#FF5738]" />
            <label htmlFor="yubera-collection-description" className="text-sm font-semibold">Описание</label>
            <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-white/45">Необязательно</span>
            <span className="ml-auto text-xs tabular-nums text-white/40">{description.length} / 250</span>
          </div>
          <textarea id="yubera-collection-description" value={description} onChange={e=>setDescription(e.target.value)} maxLength={250} rows={4} className="w-full resize-y rounded-xl border border-white/10 bg-black/20 p-3 text-sm outline-none focus:border-[#FF5738]" placeholder="Расскажите о подборке" />
        </YuberaCard>
        <YuberaCard>
          <div className="mb-1 flex items-center gap-2"><ImageIcon className="h-4 w-4 text-[#FF5738]" /><h3 className="text-sm font-semibold">Обложка подборки</h3></div>
          <p className="mb-3 text-xs text-white/45">Выберите изображение для подборки</p>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {covers.map(asset=><button key={asset} type="button" onClick={()=>setCover(current=>current===asset?null:asset)} aria-pressed={cover===asset} aria-label={cover===asset?"Снять выбор обложки":"Выбрать обложку"} className={"relative h-28 w-24 shrink-0 overflow-hidden rounded-xl border-2 bg-white/5 transition " + (cover===asset?"border-[#FF5738] shadow-[0_0_0_2px_rgba(255,118,88,0.15)]":"border-white/10 hover:border-white/30")}>
              <img src={"/images/yubera/" + asset} alt="" className="h-full w-full object-cover" onError={event=>{event.currentTarget.style.display="none";}} />
              {cover===asset && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#FF5738] text-white"><Check className="h-3.5 w-3.5" /></span>}
            </button>)}
          </div>
          <p className="mt-1 text-[11px] text-white/35">Обложку можно не выбирать</p>
        </YuberaCard>
        <YuberaCard>
          <div className="mb-3 flex items-center gap-2"><Eye className="h-4 w-4 text-[#FF5738]" /><h3 className="text-sm font-semibold">Видимость</h3></div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={()=>setIsPublic(true)} aria-pressed={isPublic} className={"rounded-xl border p-3 text-left transition " + (isPublic?"border-[#FF5738] bg-[#FF5738]/10":"border-white/10 bg-white/[0.02]")}>
              <Globe2 className={"mb-2 h-5 w-5 " + (isPublic?"text-[#FF5738]":"text-white/45")} />
              <b className="block text-sm text-white">Публичная</b><span className="mt-1 block text-[11px] leading-snug text-white/45">Доступна всем пользователям</span>
            </button>
            <button type="button" onClick={()=>setIsPublic(false)} aria-pressed={!isPublic} className={"rounded-xl border p-3 text-left transition " + (!isPublic?"border-[#FF5738] bg-[#FF5738]/10":"border-white/10 bg-white/[0.02]")}>
              <LockKeyhole className={"mb-2 h-5 w-5 " + (!isPublic?"text-[#FF5738]":"text-white/45")} />
              <b className="block text-sm text-white">Приватная</b><span className="mt-1 block text-[11px] leading-snug text-white/45">Видна только вам</span>
            </button>
          </div>
        </YuberaCard>
        {error && title.trim() && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-200">{error}</p>}
        <button disabled={busy} onClick={()=>void createCollection()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FF5738] to-[#FF6245] py-3 font-semibold text-white disabled:opacity-50">
          {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <Plus className="h-5 w-5" />}
          {screen === "edit-collection" ? "Сохранить изменения" : "Создать подборку"}
        </button>
        <button type="button" disabled={busy} onClick={cancelCollectionForm} className="min-h-12 w-full rounded-xl border border-white/15 bg-white/[0.02] py-3 font-semibold text-white/80 disabled:opacity-50">Отменить</button>
      </div>
    </>}
    {screen === "friends" && <><Header title="Друзья" subtitle="Подписки и поиск пользователей YUBERA"/><YuberaFriendsPanel onOpenProfile={(id) => void viewPublicProfile(id)} onFollowChange={load}/></>}
    {screen === "level" && <>
      {!getTelegramWebApp()?.initData && <button type="button" onClick={goBack} className="mb-3 inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white" aria-label="Назад"><ArrowLeft className="h-4 w-4"/>Назад</button>}
      <div className="relative mb-3 flex min-h-[112px] items-center overflow-hidden rounded-[20px] border border-white/10 bg-[#17181e] px-4 py-4 sm:min-h-[132px] sm:px-6">
        <img src="/images/yubera/yubera_banner.webp" alt="" className="absolute inset-0 h-full w-full object-cover object-[center_38%]" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#101116]/95 via-[#101116]/75 to-[#101116]/35" />
        <div className="relative z-10 flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center text-[#FF5738] sm:h-14 sm:w-14"><Layers3 className="h-9 w-9 sm:h-11 sm:w-11" strokeWidth={1.7}/></span>
          <span className="min-w-0">
            <h2 className="text-xl font-bold leading-tight text-white sm:text-2xl">Уровень пользователя</h2>
            <p className="mt-1 text-sm text-white/70 sm:text-base">Ваш прогресс и система уровней</p>
          </span>
        </div>
      </div>

      {(() => {
        const totalXp = xpTotal;
        const currentThreshold = currentXpLevel?.min ?? 0;
        const nextThreshold = nextXpThreshold;
        const remainingXp = typeof profile.xp.remaining === "number"
          ? profile.xp.remaining
          : nextThreshold !== null ? Math.max(0, nextThreshold - totalXp) : 0;
        const progressPercent = nextThreshold !== null
          ? Math.max(0, Math.min(100, xpProgress ?? (nextThreshold > currentThreshold ? ((totalXp-currentThreshold)/(nextThreshold-currentThreshold))*100 : 100)))
          : 100;
        const rewards = [
          { label: "Оценка аниме", detail: "Ставьте оценки просмотренным тайтлам", value: `+${YUBERA_XP_REWARDS.firstAnimeRating} XP`, icon: Star },
          { label: "Добавление тайтлов в подборку", detail: "Добавляйте аниме в свои подборки", value: `+${YUBERA_XP_REWARDS.collectionTitleAdded} XP`, icon: Bookmark },
          { label: "Создание подборки", detail: `Создавайте подборки минимум из ${YUBERA_XP_RULES.collectionMilestoneTitleCount} тайтлов`, value: `+${YUBERA_XP_REWARDS.collectionThreeTitleMilestone} XP`, icon: Layers3 },
          { label: "Просмотр серии", detail: `Смотрите серии не менее чем на ${Math.round(YUBERA_XP_RULES.episodeCompletionRatio*100)}%`, value: `+${YUBERA_XP_REWARDS.episodeNinetyPercent} XP`, icon: Eye },
        ];
        return <>
          <YuberaCard className="p-3 sm:p-5">
            <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-5">
              <div className="flex items-center justify-center">
                <img src={`/images/yubera/${levelAssets[profile.xp.level - 1] || levelAssets[0]}`} alt={`Эмблема уровня ${profile.xp.level}`} className="h-[72px] w-[72px] object-contain sm:h-[104px] sm:w-[104px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#FF704F] sm:text-xs">Текущий уровень</p>
                <h3 className="mt-0.5 break-words text-lg font-bold leading-tight text-white sm:text-2xl">{levelTitle}</h3>
                <div className="mt-3 flex items-center justify-between gap-2 text-sm font-semibold sm:text-xl">
                  <span className="min-w-0 tabular-nums">{totalXp.toLocaleString("ru-RU")} / {nextThreshold !== null ? nextThreshold.toLocaleString("ru-RU") : "—"} XP</span>
                  <span className="shrink-0 tabular-nums text-white/75">{Math.round(progressPercent)}%</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#FFB84D] via-[#FF704F] to-[#FF3B3B] transition-[width]" style={{width:`${progressPercent}%`}}/>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/15 pt-3 sm:mt-5 sm:pt-4">
              <span className="flex min-w-0 items-center gap-3 text-sm font-semibold text-white sm:text-base">
                <Layers3 className="h-7 w-7 shrink-0 text-[#FF5738]" strokeWidth={1.8}/>
                <span>До следующего уровня</span>
              </span>
              <b className="shrink-0 text-lg font-bold text-[#FF704F] sm:text-2xl">{nextThreshold !== null ? `${remainingXp.toLocaleString("ru-RU")} XP` : "Максимальный уровень"}</b>
            </div>
          </YuberaCard>

          <YuberaCard className="mt-3 p-3 sm:p-5">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#FF5738]/10 text-[#FF704F]"><Sparkles className="h-8 w-8" strokeWidth={1.8}/></span>
              <span className="min-w-0">
                <h3 className="text-lg font-bold sm:text-xl">Как получить опыт?</h3>
                <p className="text-xs leading-snug text-white/55 sm:text-sm">Выполняйте действия в YUBERA и повышайте свой уровень.</p>
              </span>
            </div>
            <div className="mt-3 space-y-1">
              {rewards.map(({label,detail,value,icon:RewardIcon}) => <div key={label} className="flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2.5 sm:px-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FF5738]/[0.08] text-[#FF704F]"><RewardIcon className="h-7 w-7" strokeWidth={1.9}/></span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm leading-tight text-white sm:text-base">{label}</b>
                  <span className="mt-0.5 block text-[11px] leading-snug text-white/55 sm:text-sm">{detail}</span>
                </span>
                <b className="shrink-0 whitespace-nowrap text-sm font-bold text-[#FF704F] sm:text-lg">{value}</b>
              </div>)}
            </div>
          </YuberaCard>

          <YuberaCard className="mt-3 p-3 sm:p-5">
            <div className="mb-3 flex items-start gap-3">
              <Layers3 className="mt-0.5 h-9 w-9 shrink-0 text-[#FF5738]" strokeWidth={1.8}/>
              <span className="min-w-0">
                <h3 className="text-lg font-bold sm:text-xl">Система уровней YUBERA</h3>
                <p className="text-xs text-white/55 sm:text-sm">Список уровней, их названия и требуемое количество опыта.</p>
              </span>
            </div>
            <div className="space-y-1">
              {YUBERA_XP_LEVELS.map(({level,name,title,min,max}) => {
                const current = profile.xp.level === level;
                const unlocked = profile.xp.level >= level;
                const range = max === null ? `${min.toLocaleString("ru-RU")}+ XP` : `${min.toLocaleString("ru-RU")} – ${(max+1).toLocaleString("ru-RU")} XP`;
                return <div key={level} className={`flex min-w-0 items-center gap-2 rounded-2xl border px-2.5 py-2 sm:gap-3 sm:px-4 sm:py-2.5 ${current ? "border-[#FF704F]/80 bg-[#FF5738]/[0.12] shadow-[0_0_18px_rgba(255,87,56,0.10)]" : "border-white/[0.08] bg-black/[0.08]"}`}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center sm:h-14 sm:w-14">
                    <img src={`/images/yubera/${levelAssets[level-1] || levelAssets[0]}`} alt="" className={`h-full w-full object-contain ${unlocked ? "" : "grayscale opacity-65"}`}/>
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className={`block break-words text-sm font-semibold leading-tight sm:text-base ${current ? "text-white" : "text-white/85"}`}>{title}</b>
                    <span className="mt-1 block text-xs tabular-nums text-white/60 sm:text-sm">{range}</span>
                  </span>
                  <span className="ml-auto flex shrink-0 items-center justify-end">
                    {current
                      ? <span className="whitespace-nowrap rounded-full border border-[#FF704F]/80 px-3 py-1 text-[10px] font-semibold text-[#FF704F] sm:text-xs">Текущий уровень</span>
                      : unlocked
                        ? <Check className="h-5 w-5 text-emerald-400" aria-label="Уровень открыт"/>
                        : <LockKeyhole className="h-5 w-5 text-white/65" aria-label="Уровень закрыт"/>}
                  </span>
                </div>;
              })}
            </div>
          </YuberaCard>
        </>;
      })()}
    </>}

    {screen === "support-status" && <>
      <Header title="Статус поддержки" subtitle="Ваш вклад в развитие YUBERA"/>
      {(() => {
        const currentLevel = Math.max(0, Math.min(5, profile.support.level || 0));
        const total = Math.max(0, Number(profile.support.total ?? 0));
        const current = YUBERA_SUPPORT_LEVELS[currentLevel] ?? YUBERA_SUPPORT_LEVELS[0];
        const next = YUBERA_SUPPORT_LEVELS[currentLevel + 1];
        const remaining = next ? Math.max(0, next.min - total) : 0;
        const progress = next ? Math.max(0, Math.min(100, ((total - current.min) / Math.max(1, next.min - current.min)) * 100)) : 100;
        const accents = [
          { border: "#ff754f", glow: "rgba(255,104,65,.20)", fill: "rgba(255,93,57,.10)", line: "#ff704f" },
          { border: "#b65be8", glow: "rgba(178,85,235,.18)", fill: "rgba(145,68,194,.11)", line: "#c16cf2" },
          { border: "#57aaff", glow: "rgba(64,153,255,.18)", fill: "rgba(43,117,193,.11)", line: "#58aaff" },
          { border: "#eab34e", glow: "rgba(239,174,65,.18)", fill: "rgba(191,134,35,.11)", line: "#e8b34e" },
          { border: "#ff6548", glow: "rgba(255,68,45,.25)", fill: "rgba(145,34,27,.16)", line: "#ff6045" },
        ];
        return <div className="space-y-3 pb-5">
          <section className="relative isolate overflow-hidden rounded-[24px] border border-[#ff704f]/85 bg-[linear-gradient(135deg,#211714_0%,#151418_55%,#261512_100%)] p-4 shadow-[0_0_24px_rgba(255,91,59,.18),inset_0_0_28px_rgba(255,100,60,.08)] sm:p-5">
            <div aria-hidden="true" className="pointer-events-none absolute -right-7 -top-5 opacity-[.12]"><img src="/images/yubera/yubera_logo.webp" alt="" className="h-36 w-36 object-contain"/></div>
            <div className="relative flex min-w-0 items-center gap-3">
              <div className="grid h-[74px] w-[74px] shrink-0 place-items-center rounded-[19px] bg-[#28272a] text-white/65 shadow-inner">{current.asset ? <img src={`/images/yubera/${current.asset}`} alt="" className="h-[66px] w-[66px] object-contain"/> : <Star className="h-12 w-12" strokeWidth={1.8}/>}</div>
              <span className="h-[68px] w-px shrink-0" style={{backgroundColor: currentLevel === 0 ? "#85858d" : accents[currentLevel - 1].line}}/>
              <div className="min-w-0 flex-1"><h2 className="text-[clamp(18px,5vw,24px)] font-extrabold leading-tight text-white">{current.title}</h2><p className="mt-1.5 max-w-[440px] text-[13px] leading-[1.4] text-white/65">Статус присваивается за подтверждённую поддержку проекта в Telegram Stars.</p></div>
            </div>
            <div className="relative mt-5 h-3 overflow-hidden rounded-full bg-[#414147]"><div className="h-full rounded-full bg-gradient-to-r from-[#ff4f35] via-[#ff7547] to-[#ffac58] shadow-[0_0_12px_rgba(255,104,65,.45)] transition-[width]" style={{width:`${progress}%`}}/></div>
            <p className="relative mt-2 text-center text-[13px] font-medium text-white/65">{next ? <>До следующего статуса: {remaining.toLocaleString("ru-RU")} ⭐</> : "Достигнут высший статус поддержки"}</p>
            <p className="relative mt-1 text-center text-[11px] text-white/40">Подтверждено: {total.toLocaleString("ru-RU")} ⭐</p>
          </section>
          {YUBERA_SUPPORT_LEVELS.filter(level => level.level > 0).map(level => {
            const tone = accents[level.level - 1];
            const href = `?section=support&support=1&targetLevel=${level.level}&targetStars=${level.min}`;
            const reached = currentLevel >= level.level;
            return <a key={level.level} href={href} aria-label={`${level.level}. ${level.title}, от ${level.min.toLocaleString("ru-RU")} Stars. Перейти к поддержке`} className="group relative isolate flex min-h-[108px] min-w-0 items-center gap-3 overflow-hidden rounded-[23px] border px-3 py-3 transition-transform active:scale-[.99] sm:min-h-[116px] sm:px-4" style={{borderColor:tone.border+"88",background:`radial-gradient(ellipse at 92% 100%, ${tone.fill}, transparent 58%),linear-gradient(110deg,#1b1b21 0%,#15161c 68%,#211a1c 100%)`,boxShadow:`0 0 17px ${tone.glow},inset 0 -18px 34px ${tone.fill}`}}>
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-10 -right-5 h-24 w-44 rotate-[-12deg] rounded-[50%] border-t-2 opacity-50" style={{borderColor:tone.border,boxShadow:`0 -7px 19px ${tone.glow}`}}/>
              <img src={`/images/yubera/${level.asset}`} alt="" className="relative z-10 h-[76px] w-[76px] shrink-0 object-contain sm:h-[84px] sm:w-[84px]"/>
              <span aria-hidden="true" className="relative z-10 h-[66px] w-px shrink-0" style={{backgroundColor:tone.line}}/>
              <span className="relative z-10 min-w-0 flex-1"><b className="block whitespace-nowrap text-[clamp(14px,4.25vw,20px)] font-extrabold leading-tight text-white">{level.level}. {level.title}</b><span className="mt-1.5 block whitespace-nowrap text-[clamp(12px,3.6vw,16px)] text-white/65">От {level.min.toLocaleString("ru-RU")} ⭐</span></span>
              <ChevronRight className="relative z-10 h-6 w-6 shrink-0 text-white/75 transition-transform group-hover:translate-x-0.5"/>
              {reached && <span className="sr-only">Статус уже достигнут</span>}
            </a>;
          })}
        </div>;
      })()}
    </>}
    {screen === "plus" && <><Header title="YUBERA Plus" subtitle="Расширенные возможности личного пространства"/><YuberaPlusPanel /></>}
    {screen === "public-profile" && publicProfile && <>
      <Header title="Профиль пользователя" />
      <YuberaCard className="overflow-hidden p-0">
        <div className="relative h-[clamp(170px,46vw,190px)] overflow-hidden">
          <img src="/images/yubera/yubera_banner.webp" alt="" className="h-full w-full object-cover object-[center_38%]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#17181e] via-[#17181e]/20 to-transparent" />
          <div className="absolute inset-x-3 bottom-3 flex items-center gap-3">
            <div className="shrink-0">{avatar(publicProfile, "h-[72px] w-[72px]")}</div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-x-2">
                <h3 className="min-w-0 truncate whitespace-nowrap text-[clamp(15px,4vw,22px)] font-bold leading-tight text-white">{publicProfile.displayName}</h3>
                {publicProfile.isAdmin && <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#ff6347]/65 bg-[#281714]/90 px-1.5 py-1 text-[9px] font-bold leading-none text-[#ff6847]"><ShieldCheck className="h-3.5 w-3.5 shrink-0"/>АДМИН</span>}{publicProfile.isPlus && <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#ffc66d]/55 bg-[#ffc66d]/10 px-1.5 py-1 text-[9px] font-bold leading-none text-[#ffc66d]"><Crown className="h-4 w-4 shrink-0" strokeWidth={2.75}/>Plus</span>}
              </div>
              {publicProfile.username && <p className="mt-1 whitespace-nowrap text-[13px] leading-tight text-white/75">@{publicProfile.username}</p>}
              {publicProfile.bio && <div className="mt-1 min-w-0">
                <p className="line-clamp-2 whitespace-pre-wrap break-words text-[11px] leading-snug text-white/80">{publicProfile.bio}</p>
                {publicProfile.bio.length > 110 && <button type="button" onClick={() => setBioSheet({ title: "Описание профиля", bio: publicProfile.bio })} className="mt-1 inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-primary transition-colors hover:brightness-110">Читать полностью <ChevronDown className="h-3.5 w-3.5" /></button>}
              </div>}
            </div>
          </div>
        </div>
        <div className="space-y-2.5 px-3 pb-3 pt-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-white/10 bg-[#202127] px-2.5 py-2.5">
              <img src={"/images/yubera/" + levelAssets[publicProfile.xp.level - 1]} alt="" className="h-10 w-10 shrink-0 object-contain" />
              <span className="min-w-0">
                <b className="block break-words text-[12px] font-bold leading-tight text-white">{publicProfile.xp.title}</b>
                <span className="mt-1 block text-[10px] leading-tight text-white/60">Уровень {publicProfile.xp.level}</span>
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-white/10 bg-[#202127] px-2.5 py-2.5">
              {publicProfile.support.asset
                ? <img src={"/images/yubera/" + publicProfile.support.asset} alt="" className="h-10 w-10 shrink-0 object-contain" />
                : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FF5738]/15 text-[#FF704F]"><Star className="h-5 w-5" /></span>}
              <span className="min-w-0">
                <b className="block break-words text-[12px] font-bold leading-tight text-white">{publicProfile.support.title}</b>
                <span className="mt-1 block text-[10px] leading-tight text-white/60">Статус поддержки</span>
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/10 rounded-[18px] border border-white/10 bg-black/20 text-center">
            <div className="min-w-0 px-1 py-2"><b className="block text-xl leading-none text-white">{publicProfile.publicCollections}</b><span className="mt-1 block text-[10px] leading-tight text-white/60">Подборок</span></div>
            <div className="min-w-0 px-1 py-2"><b className="block text-xl leading-none text-white">{publicProfile.publicTitles}</b><span className="mt-1 block text-[10px] leading-tight text-white/60">Аниме в подборках</span></div>
            <div className="min-w-0 px-1 py-2"><b className="block text-xl leading-none text-white">{publicProfile.collectionLikes}</b><span className="mt-1 block text-[10px] leading-tight text-white/60">Лайков</span></div>
          </div>
          <button type="button" disabled={busy} onClick={() => void follow(publicProfile.id, !publicProfile.isFollowing)} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full border border-[#ff7658]/70 bg-gradient-to-r from-[#ff795b] to-[#ff5738] px-4 py-2 text-xs font-bold text-white shadow-[0_4px_16px_rgba(255,91,61,.2)] transition-colors hover:brightness-110 disabled:opacity-50">
            <Users className="h-4 w-4" />
            {publicProfile.isFollowing ? "Вы подписаны" : "Подписаться"}
          </button>
        </div>
      </YuberaCard>
      {profile?.isAdmin && adminProfile?.id === publicProfile.id && <YuberaCard className="mt-3 border-[#FF704F]/35">
        <div className="mb-3 flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-[#FF704F]"/><span><b className="block text-sm">Администрирование пользователя</b><span className="text-xs text-white/50">Видно только администраторам</span></span></div>
        <div className="mb-3 grid grid-cols-2 gap-2"><div className="rounded-xl bg-black/20 p-3"><span className="block text-xs text-white/50">Уровень YUBERA</span><b className="mt-1 block text-sm">{adminProfile.xpTitle}</b><span className="text-xs text-white/45">{adminProfile.xpTotal.toLocaleString("ru-RU")} XP</span></div><div className="rounded-xl bg-black/20 p-3"><span className="block text-xs text-white/50">Статус поддержки</span><b className="mt-1 block text-sm">{adminProfile.supportTitle}</b><span className="text-xs text-white/45">{adminProfile.supportTotal.toLocaleString("ru-RU")} ⭐</span></div></div>
        <AdminUserControls key={adminProfile.id} user={adminProfile} onRefresh={async()=>{const response=await fetch("/api/admin/yubera-plus?userId="+encodeURIComponent(adminProfile.id),{credentials:"same-origin",cache:"no-store"});const result=await response.json().catch(()=>({})) as {target?:NonNullable<typeof adminProfile>};if(response.ok&&result.target){setAdminProfile(result.target);setPublicProfile(current=>current?{...current,isPlus:result.target!.isPlus,xp:{...current.xp,level:result.target!.xpLevel,title:result.target!.xpTitle},support:{...current.support,level:result.target!.supportLevel,title:result.target!.supportTitle}}:current);}}}/>
      </YuberaCard>}
      <YuberaCard className="mt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div><h4 className="font-semibold">Публичные подборки</h4><p className="text-xs text-white/45">Подборки, доступные всем пользователям</p></div>
          {publicCollections.length > 4 && <button type="button" onClick={() => changeScreen("public-collections")} className="shrink-0 text-xs text-[#FF5738]">Все подборки <ChevronRight className="inline h-3 w-3" /></button>}
        </div>
        {publicCollections.length ? publicCollections.slice(0, 4).map(publicCollectionRow) : <p className="py-4 text-center text-sm text-white/45">Публичных подборок пока нет</p>}
      </YuberaCard>
    </>}
    {screen === "public-collections" && publicProfile && <>
      <Header title="Публичные подборки" subtitle={"Подборки пользователя " + publicProfile.displayName} />
      <YuberaCard>{publicCollections.length ? publicCollections.map(publicCollectionRow) : <p className="py-4 text-center text-sm text-white/45">Публичных подборок пока нет</p>}</YuberaCard>
    </>}
    {discardProfileOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="discard-profile-title"><div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#202127] p-5"><h3 id="discard-profile-title" className="text-lg font-bold">Отменить изменения профиля?</h3><p className="mt-2 text-sm text-white/60">Описание, видимость и выбранная рамка не будут сохранены.</p><div className="mt-5 flex gap-2"><button type="button" onClick={()=>setDiscardProfileOpen(false)} className="flex-1 rounded-xl bg-white/10 py-3">Продолжить</button><button type="button" onClick={confirmDiscardProfileEdit} className="flex-1 rounded-xl bg-[#FF5738] py-3 font-semibold text-white">Отменить</button></div></div></div>}
    {discardCollectionOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="discard-collection-title"><div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#202127] p-5"><h3 id="discard-collection-title" className="text-lg font-bold">Отменить изменения?</h3><p className="mt-2 text-sm text-white/60">Введённые данные и выбранные параметры не сохранятся.</p><div className="mt-5 flex gap-2"><button type="button" onClick={()=>setDiscardCollectionOpen(false)} className="flex-1 rounded-xl bg-white/10 py-3">Продолжить</button><button type="button" onClick={confirmDiscardCollectionForm} className="flex-1 rounded-xl bg-[#FF5738] py-3 font-semibold text-white">Отменить</button></div></div></div>}
    {deleteTarget && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#202127] p-5"><h3 className="text-lg font-bold">Удалить подборку?</h3><p className="mt-2 text-sm text-white/60">«{deleteTarget.title}» будет удалена. Тайтлы каталога и другие подборки не изменятся.</p><div className="mt-5 flex gap-2"><button onClick={()=>setDeleteTarget(null)} className="flex-1 rounded-xl bg-white/10 py-3">Отмена</button><button onClick={()=>{const target=deleteTarget;setDeleteTarget(null);void collectionAction({action:"collection.delete",id:target.id});}} className="flex-1 rounded-xl bg-red-500/90 py-3 font-semibold">Удалить</button></div></div></div>}
    {bioSheet && <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/65 sm:items-center sm:p-4" role="presentation" onClick={() => setBioSheet(null)}>
      <section role="dialog" aria-modal="true" aria-labelledby="profile-bio-sheet-title" className="flex max-h-[min(78dvh,680px)] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border border-white/10 bg-[#17181e] pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-16px_50px_rgba(0,0,0,.5)] sm:rounded-[28px]" onClick={event => event.stopPropagation()}>
        <div className="flex shrink-0 justify-center pb-1 pt-3" aria-hidden="true"><span className="h-1.5 w-16 rounded-full bg-white/35" /></div>
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-2">
          <h2 id="profile-bio-sheet-title" className="text-lg font-bold text-white">{bioSheet.title}</h2>
          <button type="button" onClick={() => setBioSheet(null)} aria-label="Закрыть описание профиля" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/15"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 text-[15px] leading-relaxed text-white/85">
          <p className="whitespace-pre-wrap break-words">{bioSheet.bio}</p>
        </div>
      </section>
    </div>}
    <TelegramStarsDonation open={donationOpen} onClose={()=>setDonationOpen(false)}/>
  </div>;
}
