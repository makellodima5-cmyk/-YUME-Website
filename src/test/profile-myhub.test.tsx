/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Anime } from "@/data/anime";
import { YumePreferencesProvider } from "@/data/preferences";
import { FAVORITES_STORAGE_KEY, WATCHLIST_STORAGE_KEY } from "@/data/profile-storage";
import { MyHub } from "@/components/yume/MyHub";
import { Profile } from "@/components/yume/Profile";

vi.mock("@/components/yume/Poster", () => ({
  PosterArt: ({ anime }: { anime: { id: string } }) => (
    <span data-testid="poster-art" data-anime-id={anime.id} />
  ),
}));

function anime(id: string, title: string): Anime {
  return {
    id,
    title,
    original: title,
    year: 2025,
    episodes: 12,
    rating: 8,
    genres: [],
    status: "Вышел",
    description: "",
    hue: 180,
    glyph: "ア",
  };
}

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as Response;
}

function withPreferences(children: ReactNode) {
  return <YumePreferencesProvider>{children}</YumePreferencesProvider>;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ authenticated: false, items: [] })));
});

describe("Profile and My library pages", () => {
  it("renders all saved favorites in the 3D ring on the My screen without an All link", async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(["1", "2", "3", "4"]));
    const animeList = [
      anime("1", "Anime One"),
      anime("2", "Anime Two"),
      anime("3", "Anime Three"),
      anime("4", "Anime Four"),
    ];
    const { container } = render(withPreferences(
      <MyHub animeList={animeList} onNavigate={vi.fn()} onSelect={vi.fn()} />,
    ));

    const ring = await screen.findByTestId("favorites-3d-ring");
    expect(ring).toBeInTheDocument();
    expect(ring).toHaveClass("h-[278px]", "max-w-[500px]");
    const centerCard = ring.querySelector('[data-carousel-slot="0"]')?.closest(".yubera-favorites-card");
    const sideCard = ring.querySelector('[data-carousel-slot="1"]')?.closest(".yubera-favorites-card");
    expect(centerCard).toHaveStyle({ transition: expect.stringContaining("540ms") });
    expect(centerCard?.getAttribute("style")).toContain("scale(1.000)");
    expect(sideCard?.getAttribute("style")).toContain("scale(0.820)");
    expect(screen.getByRole("region", { name: "Избранное" })).toBeInTheDocument();
    expect(container.querySelectorAll('[aria-label="Избранное"] .mt-1.flex.justify-center > span')).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Все" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "All" })).not.toBeInTheDocument();
  });

  it("renders the guest profile gate when Telegram authentication is absent", async () => {
    render(withPreferences(
      <Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />,
    ));

    expect(await screen.findByRole("heading", { name: "Личный профиль" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Войти" })).toBeInTheDocument();
  });

  it("opens the YUBERA personal hub directly for authenticated users", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "Люблю аниме, собираю подборки и делюсь впечатлениями о просмотренных историях. Это длинное описание должно раскрываться по нажатию и полностью помещаться в карточке профиля.",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(["1"]));
    render(withPreferences(<Profile animeList={[anime("1", "Favorite Anime")]} onSelect={vi.fn()} onCatalog={vi.fn()} />));

    expect(await screen.findByRole("button", { name: /Уровень 1/ })).toBeInTheDocument();
    expect(screen.queryByTestId("favorites-3d-ring")).not.toBeInTheDocument();
    expect(screen.getByText("Начинающий зритель")).toBeInTheDocument();
    expect((screen.getAllByText("Поддержка").length)).toBeGreaterThan(0);
    expect(screen.getByText("Статус поддержки")).toBeInTheDocument();
    const bioToggle = screen.getByRole("button", { name: "Читать полностью" });
    expect(bioToggle).toHaveTextContent("Читать полностью");
    expect(bioToggle).toHaveClass("text-xs", "font-semibold");
    expect(bioToggle.querySelector("svg")).toBeInTheDocument();
    fireEvent.click(bioToggle);
    const bioDialog = screen.getByRole("dialog", { name: "Описание профиля" });
    expect(bioDialog).toBeInTheDocument();
    expect(within(bioDialog).getByText(/полностью помещаться в карточке профиля/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть описание профиля" }));
    expect(screen.queryByRole("dialog", { name: "Описание профиля" })).not.toBeInTheDocument();
    expect(screen.getByText("Мои подборки")).toBeInTheDocument();
    expect(screen.getAllByText("Dima")).toHaveLength(1);
    expect(screen.queryByText("Профиль, уровень, подборки и друзья")).not.toBeInTheDocument();
    const settingsButton = screen.getByRole("button", { name: /Настройки приложения/ });
    expect(settingsButton).toHaveAttribute("aria-expanded", "false");

  });

  it("renders the profile reference layout with level/support icons, XP progress and collection counters", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      if (String(input).includes("/api/yubera/community?action=me")) return jsonResponse({
        profile: { id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "Аниме, манга и многое другое.", avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false, followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0, xp: { total: 53, level: 2, title: "Любитель аниме", nextThreshold: 150, progress: 3 }, support: { level: 4, title: "Почётный покровитель", asset: "YUBERA_Support_Status_Level_04_Pochetnyy_Pokrovitel.webp" }, stats: { favorites: 4, watchlist: 3, history: 6 } },
        collections: [],
      });
      return jsonResponse({ authenticated: true, items: [] });
    }));
    const { container } = render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    const levelCard = await screen.findByRole("button", { name: "Уровень 2: Любитель аниме" });
    const hero = container.querySelector<HTMLElement>('[aria-label="Профиль пользователя"]');
    expect(hero).toBeInTheDocument();
    expect(hero).not.toHaveClass("rounded-[24px]", "border", "bg-[#17181e]", "p-4");
    expect(hero?.querySelector('img[src="/images/yubera/yubera_banner.webp"]')).not.toBeInTheDocument();
    expect(levelCard).toHaveTextContent("Уровень 2");
    expect(levelCard).toHaveTextContent("Любитель аниме");
    expect(container.querySelector('[data-testid="profile-xp-progress"] span')).toHaveStyle({ width: "3%" });
    const supportCard = screen.getByRole("button", { name: "Статус поддержки: Почётный покровитель" });
    expect(supportCard).toHaveTextContent("Почётный покровитель");
    expect(supportCard).toHaveTextContent("Поддержка проекта");
    const counters = container.querySelector('[aria-label="Счётчики профиля"]');
    expect(counters).toHaveTextContent("Подборок");
    expect(counters).toHaveTextContent("Тайтлов");
    expect(counters).toHaveTextContent("Лайков");
    expect(counters).toHaveTextContent("0");
    expect(counters?.querySelector("div")).toHaveClass("border-l-2", "border-l-[#FF704F]", "flex");
    const collectionsHeading = screen.getByText("Мои подборки").closest("h3");
    expect(collectionsHeading?.querySelector("span")).toHaveClass("bg-[#FF704F]");
    expect(collectionsHeading?.parentElement?.parentElement).not.toHaveClass("rounded-[22px]", "border");
  });

  it("shows the compact Plus badge and omits progress for the maximum XP level", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: true,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 3200, level: 10, title: "Легенда YUBERA" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    const { container } = render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    expect(await screen.findByText("PLUS")).toBeInTheDocument();
    expect(screen.queryByText("YUBERA Plus")).not.toBeInTheDocument();
    const levelCard = await screen.findByRole("button", { name: /Легенда YUBERA/ });
    expect(levelCard).toHaveTextContent("Уровень 10");
    expect(levelCard).toHaveTextContent("Легенда YUBERA");
    expect(levelCard.querySelector("[data-testid=profile-xp-progress]")).not.toBeInTheDocument();
    expect(container).toHaveTextContent("Максимальный уровень достигнут");
    expect(container.querySelector('[aria-label="Профиль пользователя"]')).toBeInTheDocument();
  });

  it("uses a random poster from each collection and shows collection/title/like counts and privacy", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.6);
    const ownedCollections = [
      { id: "c1", title: "Первая подборка", description: "", cover_key: "YUBERA_Collection_Cover_Action.webp", is_public: 1, is_pinned: 0, title_count: 2, like_count: 4, liked: 0, animeIds: ["1", "2"] },
      { id: "c2", title: "Скрытая подборка", description: "", cover_key: null, is_public: 0, is_pinned: 0, title_count: 1, like_count: 5, liked: 0, animeIds: ["3"] },
    ];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      if (String(input).includes("/api/yubera/community?action=me")) return jsonResponse({
        profile: { id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "", avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false, followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0, xp: { total: 0, level: 1, title: "Начинающий зритель", nextThreshold: 100, progress: 0 }, support: { level: 0, title: "Без статуса", asset: null }, stats: { favorites: 0, watchlist: 0, history: 0 } },
        collections: ownedCollections,
      });
      return jsonResponse({ authenticated: true, items: [] });
    }));
    const animeList = [anime("1", "Anime One"), anime("2", "Anime Two"), anime("3", "Anime Three")].map((item) => ({ ...item, posterUrl: "https://example.com/" + item.id + ".jpg" }));
    const { container } = render(withPreferences(<Profile animeList={animeList} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    const counterSection = await screen.findByLabelText("Счётчики профиля");
    expect(counterSection).toHaveTextContent("2");
    expect(counterSection).toHaveTextContent("3");
    expect(counterSection).toHaveTextContent("9");
    const posterIds = Array.from(container.querySelectorAll('[data-testid="poster-art"]')).map(node => node.getAttribute("data-anime-id"));
    expect(posterIds).toEqual(["2", "3"]);
    expect(screen.getByText("Публичная")).toBeInTheDocument();
    expect(screen.getByText("Приватная")).toBeInTheDocument();
    expect(container.querySelector('[aria-label="Профиль пользователя"]')).not.toHaveTextContent("yubera_banner");
  });

  it("uses the Telegram profile photo and does not offer custom avatar uploads", async () => {
    const postBodies: Array<Record<string, unknown>> = [];
    const telegramPhoto = "https://telegram.example/avatar.jpg";
    const profilePayload = {
      id: "user-1", displayName: "Dima", username: "dima", photoUrl: telegramPhoto,
      // Old values may still exist in a response from an older deployment; they must never override Telegram.
      avatarUrl: "https://old.example/custom-avatar.jpg", avatarDataUrl: "data:image/jpeg;base64,legacy",
      bio: "", avatarFrame: null, availableSupportFrames: [], visibility: "public" as const, isPlus: false, followers: 0, following: 0,
      publicCollections: 0, publicTitles: 0, collectionLikes: 0, xp: { total: 0, level: 1, title: "Начинающий зритель", nextThreshold: 100, progress: 0 }, support: { level: 0, title: "Без статуса", asset: null },
      stats: { favorites: 0, watchlist: 0, history: 0 },
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/telegram/init-data")) return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima", photoUrl: telegramPhoto } });
      if (String(input).includes("/api/yubera/community?action=me")) return jsonResponse({ profile: profilePayload, collections: [] });
      if (String(input) === "/api/yubera/community" && init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));
    const { container } = render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    fireEvent.click(await screen.findByRole("button", { name: "Редактировать профиль" }));
    const visibilitySwitch = await screen.findByRole("switch", { name: "Публичный профиль" });
    expect(visibilitySwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(visibilitySwitch);
    expect(await screen.findByRole("switch", { name: "Закрытый профиль" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Ваш профиль не виден в общем поиске и недоступен для общего просмотра.")).toBeInTheDocument();
    const closedSwitch = screen.getByRole("switch", { name: "Закрытый профиль" });
    expect(closedSwitch).toHaveClass("bg-white/20");
    fireEvent.click(closedSwitch);
    expect(screen.getByRole("switch", { name: "Публичный профиль" })).toHaveAttribute("aria-checked", "true");
    expect(visibilitySwitch).toHaveClass("duration-300", "ease-in-out", "bg-[#FF5738]");
    const thumb = visibilitySwitch.querySelector("span");
    expect(thumb).toHaveClass("left-1", "translate-x-6");
    expect(thumb).not.toHaveClass("translate-x-7");
    fireEvent.click(screen.getByRole("switch", { name: "Публичный профиль" }));
    expect(screen.getByRole("switch", { name: "Закрытый профиль" })).toHaveAttribute("aria-checked", "false");

    expect(container.querySelector('img[src="https://telegram.example/avatar.jpg"]')).toBeInTheDocument();
    expect(container.querySelector('img[src="https://old.example/custom-avatar.jpg"]')).not.toBeInTheDocument();
    expect(container.querySelector('img[src^="data:image/jpeg;base64,"]')).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Загрузить" })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    await waitFor(() => expect(postBodies).toHaveLength(1));
    expect(postBodies[0]).not.toHaveProperty("avatarDataUrl");
    expect(postBodies[0]).not.toHaveProperty("avatarAnimeId");
    expect(postBodies[0].visibility).toBe("private");
    expect(await screen.findByLabelText("Профиль пользователя")).toBeInTheDocument();
  });

  it("fits the selected avatar frame to the avatar and removes the default orange outline", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: "https://example.com/avatar.jpg", bio: "",
            avatarFrame: "YUBERA_Plus_Avatar_Frame_05_Cyberpunk_Neon.webp", availableSupportFrames: [], visibility: "public", isPlus: true,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    const { container } = render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    const frame = await waitFor(() => {
      const image = container.querySelector<HTMLImageElement>('img[src="/images/yubera/YUBERA_Plus_Avatar_Frame_05_Cyberpunk_Neon.webp"]');
      expect(image).toBeInTheDocument();
      return image as HTMLImageElement;
    });
    const avatarWrapper = frame.parentElement;
    expect(avatarWrapper).not.toHaveClass("border-2");
    expect(frame).toHaveClass("absolute", "inset-0", "h-full", "w-full");
    const photo = avatarWrapper?.querySelector<HTMLImageElement>('img[src="https://example.com/avatar.jpg"]');
    expect(photo).toHaveClass("inset-[14%]", "h-[72%]", "w-[72%]");
  });

  it("keeps the Telegram account panel exclusive to the profile home screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    expect(await screen.findByRole("heading", { name: "Аккаунт Telegram" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Редактировать профиль" })).toBeInTheDocument();

    const accountHeading = () => screen.queryByRole("heading", { name: "Аккаунт Telegram" });
    const expectAccountPanelHidden = () => expect(accountHeading()).not.toBeInTheDocument();

    // Every nested YUBERA view must hide the account controls, not just Friends.
    for (const [label, heading] of [
      [/Все подборки/, "Мои подборки"],
      [/Друзья/, "Друзья"],
      [/Уровень 1/, "Уровень пользователя"],
      [/Статус поддержки/, "Статус поддержки"],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect((await screen.findAllByRole("heading", { name: heading })).length).toBeGreaterThan(0);
      expectAccountPanelHidden();
      fireEvent.click(screen.getByRole("button", { name: "Назад" }));
      expect(await screen.findByRole("heading", { name: "Аккаунт Telegram" })).toBeInTheDocument();
    }

    // Return to profile home before opening the create/edit forms.
    expect(await screen.findByRole("heading", { name: "Аккаунт Telegram" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Создать подборку" }));
    expect(await screen.findByRole("heading", { name: "Создать подборку" })).toBeInTheDocument();
    expectAccountPanelHidden();
    fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
    expect(await screen.findByRole("heading", { name: "Аккаунт Telegram" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Редактировать профиль" }));
    expect(await screen.findByRole("heading", { name: "Редактирование профиля" })).toBeInTheDocument();
    expectAccountPanelHidden();
  });

  it("uses Telegram BackButton to return from profile subpages and hides the in-page back link", async () => {
    render(withPreferences(
      <Profile animeList={[]} initialPanel="documents" onSelect={vi.fn()} onCatalog={vi.fn()} telegramMiniApp />,
    ));

    expect(await screen.findByRole("heading", { name: "Правовая информация" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "В профиль" })).not.toBeInTheDocument();

    const backEvent = new Event("yume-telegram-back", { cancelable: true });
    await act(async () => { window.dispatchEvent(backEvent); });
    expect(backEvent.defaultPrevented).toBe(true);
    expect(await screen.findByRole("heading", { name: "Личный профиль" })).toBeInTheDocument();
  });

  it("keeps the in-page profile back link in a regular browser", async () => {
    render(withPreferences(
      <Profile animeList={[]} initialPanel="documents" onSelect={vi.fn()} onCatalog={vi.fn()} />,
    ));

    expect(await screen.findByRole("heading", { name: "Правовая информация" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "В профиль" })).toBeInTheDocument();
  });

  it("keeps Watch Later reachable and explains the empty list to guests", async () => {
    render(withPreferences(
      <Profile animeList={[]} initialPanel="watchlist" onSelect={vi.fn()} onCatalog={vi.fn()} />,
    ));

    expect(await screen.findByRole("heading", { name: "Смотреть позже" })).toBeInTheDocument();
    expect(screen.getByText(/Добавляй в список аниме/i)).toBeInTheDocument();
  });

  it("shows the Telegram notifications entry and unread indicator when requested", async () => {
    const onNavigate = vi.fn();
    render(withPreferences(
      <MyHub
        animeList={[]}
        onNavigate={onNavigate}
        onSelect={vi.fn()}
        showNotifications
        unreadNotificationCount={2}
      />,
    ));

    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const notificationsCard = screen.getByRole("button", { name: /Уведомления/ });
    expect(notificationsCard).toHaveTextContent("Непрочитанных: 2");
    expect(notificationsCard.querySelector('[aria-label="Есть непрочитанные уведомления"]')).toBeInTheDocument();
    fireEvent.click(notificationsCard);
    expect(onNavigate).toHaveBeenCalledWith("notifications");
  });

  it.each([1, 2, 3, 4])(
    "shows the exact preview size for %i unique history titles",
    async titleCount => {
      const allIds = ["123", "456", "789", "987"];
      const historyIds = allIds.slice(0, titleCount);
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(["999"]));
      window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify([]));
      window.localStorage.setItem("yume-playback-progress-v1", JSON.stringify([
        { animeId: "999", title: "Favorite Only", episode: 1, positionSeconds: 100, durationSeconds: null, completed: false, updatedAt: "2026-11-03T10:00:00.000Z" },
      ]));
      vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/telegram/history")) {
          return jsonResponse({
            authenticated: true,
            items: [
              ...historyIds.map((animeId, index) => ({
                animeId,
                viewedAt: `2026-11-${String(index + 1).padStart(2, "0")}T10:00:00.000Z`,
              })),
              ...(historyIds.length ? [{ animeId: historyIds[0], viewedAt: "2026-11-01T10:00:00.000Z" }] : []),
            ],
          });
        }
        return jsonResponse({ authenticated: false, items: [] });
      }));

      render(withPreferences(
        <MyHub
          animeList={[
            ...allIds.map(id => anime(id, `History ${id}`)),
            anime("999", "Favorite Only"),
          ]}
          onNavigate={vi.fn()}
          onSelect={vi.fn()}
        />,
      ));

      const historyCard = await screen.findByRole("button", { name: /История просмотра/ });
      await waitFor(() => {
        const posterIds = Array.from(historyCard.querySelectorAll("[data-anime-id]"))
          .map(node => node.getAttribute("data-anime-id"));
        expect(posterIds).toHaveLength(Math.min(titleCount, 3));
        expect(posterIds.every(id => historyIds.includes(id ?? ""))).toBe(true);
      });
      expect(historyCard).toHaveTextContent(`${titleCount} тайтлов`);

      const watchLaterCard = screen.getByRole("button", { name: /Смотреть позже/ });
      expect(watchLaterCard).toHaveTextContent("0 тайтлов");
      expect(watchLaterCard.querySelectorAll("[data-anime-id]")).toHaveLength(0);
    },
  );
});


describe("YUBERA profile navigation and public profile", () => {
  it("redirects the legacy Favorites entry to My home instead of opening a separate list", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima" } });
      if (String(input).includes("/api/yubera/community?action=me")) return jsonResponse({
        profile: { id: "user-1", displayName: "Dima", username: null, photoUrl: null, bio: "", avatarFrame: null, availableSupportFrames: [], visibility: "private", isPlus: false, followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0, xp: { total: 0, level: 1, title: "Начинающий зритель" }, support: { level: 0, title: "Без статуса", asset: null }, stats: { favorites: 0, watchlist: 0, history: 0 } },
        collections: [],
      });
      return jsonResponse({ authenticated: true, items: [] });
    }));
    render(withPreferences(
      <Profile initialPanel="favorites" animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} telegramMiniApp />,
    ));
    expect(await screen.findByRole("heading", { name: "Моё" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Избранное" })).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("resets an open profile subpage when the active Profile tab is tapped again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ users: [], total: 0, hasMore: false, authenticated: true, items: [] });
    }));
    render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    await screen.findByText("Мои подборки");
    await screen.findByRole("heading", { name: "Аккаунт Telegram" });
    fireEvent.click(screen.getByRole("button", { name: /Друзья/ }));
    expect((await screen.findAllByRole("heading", { name: "Друзья" })).length).toBeGreaterThan(0);
    await act(async () => { window.dispatchEvent(new Event("yume-reset-current-tab")); });
    expect(await screen.findByRole("heading", { name: "Аккаунт Telegram" })).toBeInTheDocument();
  });

  it("keeps the public profile summary, Plus badge, level, support and counters in one non-interactive profile card", async () => {
    const adminLookup = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "owner-1", firstName: "Owner", username: "owner" } });
      }
      if (url.includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "owner-1", displayName: "Owner", username: "owner", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false, isAdmin: true,
            followers: 0, following: 1, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      if (url.includes("/api/admin/yubera-plus")) { adminLookup(); return jsonResponse({ target: { id: "public-1", username: "public_user", displayName: "Public User", xpTotal: 100, supportTotal: 20, xpLevel: 2, xpTitle: "Любитель аниме", supportLevel: 1, supportTitle: "Союзник", xpOverride: null, supportOverride: null, automaticXpLevel: 2, automaticSupportLevel: 1, isPlus: true, plusExpiresAt: null } }); }
      if (url.includes("action=friends")) {
        return jsonResponse({ users: [{ id: "public-1", telegram_first_name: "Public", telegram_last_name: "User", telegram_username: "public_user", telegram_photo_url: "https://example.com/public.jpg", avatar_frame: null }], total: 1, hasMore: false });
      }
      if (url.includes("action=recommendations")) return jsonResponse({ users: [], total: 0, hasMore: false });
      if (url.includes("action=profile&userId=public-1")) {
        return jsonResponse({
          profile: {
            id: "public-1", displayName: "Public User", username: "public_user", photoUrl: "https://example.com/public.jpg",
            bio: "Описание публичного профиля", avatarFrame: null, isPlus: true, isFollowing: false,
            publicCollections: 5, publicTitles: 28, collectionLikes: 13,
            xp: { level: 2, title: "Любитель аниме" },
            support: { level: 4, title: "Почётный покровитель", asset: null },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    await screen.findByRole("button", { name: /Друзья/ });
    fireEvent.click(screen.getByRole("button", { name: /Друзья/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Public User/ }));
    expect(await screen.findByRole("heading", { name: "Профиль пользователя" })).toBeInTheDocument();

    const publicName = screen.getByText("Public User");
    const profileCard = publicName.closest("section");
    expect(profileCard).toHaveTextContent("Plus");
    expect(profileCard).toHaveTextContent("Любитель аниме");
    expect(profileCard).toHaveTextContent("Почётный покровитель");
    expect(profileCard).toHaveTextContent("5");
    expect(profileCard).toHaveTextContent("28");
    expect(profileCard).toHaveTextContent("13");
    expect(screen.getByRole("button", { name: "Подписаться" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Уровень 2/ })).not.toBeInTheDocument();
    expect(screen.getByText("Публичные подборки")).toBeInTheDocument();
    expect(publicName).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("@public_user")).toHaveClass("whitespace-nowrap");
    expect(adminLookup).not.toHaveBeenCalled();
    expect(screen.queryByText("Администрирование пользователя")).not.toBeInTheDocument();
  });

  it("opens the selected private account in administrator mode instead of returning to the current profile", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "admin-1", firstName: "Admin", username: "admin" } });
      }
      if (url.includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "admin-1", displayName: "Admin", username: "admin", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false, isAdmin: true,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      if (url.includes("action=profile&userId=private-target")) {
        return { ok: false, status: 403, json: async () => ({ error: "private_profile" }) } as Response;
      }
      if (url.includes("/api/admin/yubera-plus?userId=private-target")) {
        return jsonResponse({ target: {
          id: "private-target", username: "private_user", displayName: "Private User",
          xpTotal: 25, supportTotal: 0, xpLevel: 1, xpTitle: "Начинающий зритель",
          supportLevel: 0, supportTitle: "Без статуса", xpOverride: null, supportOverride: null,
          automaticXpLevel: 1, automaticSupportLevel: 0, isPlus: false, plusExpiresAt: null,
        } });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    render(withPreferences(
      <Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} isAdmin adminUserId="private-target" />,
    ));

    expect(await screen.findByRole("heading", { name: "Профиль пользователя" })).toBeInTheDocument();
    expect(await screen.findByText("Private User")).toBeInTheDocument();
    expect(screen.getByText("Администрирование пользователя")).toBeInTheDocument();
    expect(screen.queryByText("Admin", { selector: "h2" })).not.toBeInTheDocument();
  });

  it("keeps collection form fields focused while typing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/telegram/init-data")) {
        return jsonResponse({ authenticated: true, user: { id: "user-1", firstName: "Dima", username: "dima" } });
      }
      if (String(input).includes("/api/yubera/community?action=me")) {
        return jsonResponse({
          profile: {
            id: "user-1", displayName: "Dima", username: "dima", photoUrl: null, bio: "",
            avatarFrame: null, availableSupportFrames: [], visibility: "public", isPlus: false,
            followers: 0, following: 0, publicCollections: 0, publicTitles: 0, collectionLikes: 0,
            xp: { total: 10, level: 1, title: "Начинающий зритель" },
            support: { level: 0, title: "Без статуса", asset: null },
            stats: { favorites: 0, watchlist: 0, history: 0 },
          },
          collections: [],
        });
      }
      return jsonResponse({ authenticated: true, items: [] });
    }));

    render(withPreferences(<Profile animeList={[]} onSelect={vi.fn()} onCatalog={vi.fn()} />));
    await screen.findByText("Мои подборки");
    fireEvent.click(screen.getByRole("button", { name: /Создать подборку/ }));

    expect(screen.queryByText("Обложка подборки")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Выбрать обложку/ })).not.toBeInTheDocument();
    const titleInput = await screen.findByPlaceholderText("Введите название");
    titleInput.focus();
    fireEvent.change(titleInput, { target: { value: "P" } });
    expect(titleInput).toHaveValue("P");
    expect(document.activeElement).toBe(titleInput);

    const descriptionInput = screen.getByPlaceholderText("Расскажите о подборке");
    descriptionInput.focus();
    fireEvent.change(descriptionInput, { target: { value: "Описание" } });
    expect(descriptionInput).toHaveValue("Описание");
    expect(document.activeElement).toBe(descriptionInput);
  });
});
