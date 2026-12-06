/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { YumePreferencesProvider } from "@/data/preferences";
import { News } from "@/components/yume/News";

vi.mock("@/components/yume/Poster", () => ({
  PosterArt: () => <span data-testid="poster-art" />,
}));

const article = {
  id: 126619,
  title: "Тестовая публикация",
  summary: "Краткое описание новости",
  createdAt: "2026-11-09T10:00:00.000Z",
  authorName: "vibrant",
  authorAvatarUrl: null,
  commentsCount: 5,
  linkedTitle: null,
  linkedId: null,
  linkedType: null,
  linkedPosterUrl: null,
  coverImageUrl: "https://shikimori.io/system/user_images_h/original/news-cover.jpg",
  category: "ANNOUNCEMENTS" as const,
  sourceUrl: "https://shikimori.one/",
  sourceName: "Shikimori" as const,
};

function jsonResponse(payload: unknown): Response {
  return { ok: true, status: 200, json: async () => payload } as Response;
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).includes("?id=")) {
      return jsonResponse({
        id: article.id,
        bodyHtml: "<p>Полный текст публикации</p>",
        bodyText: "",
        youtubeVideoId: null,
        youtubeEmbedInBody: false,
      });
    }
    return jsonResponse({ articles: [article] });
  }));
});

describe("News article navigation", () => {
  it("refreshes the news feed in place without reloading the document", async () => {
    const fetchMock = vi.mocked(fetch);
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    expect(await screen.findByRole("button", { name: /Тестовая публикация/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Обновить" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: /Тестовая публикация/ })).toBeInTheDocument();
  });


  it("opens a Telegram article at the top and leaves back navigation to Telegram", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.spyOn(window, "scrollTo").mockImplementation(scrollTo);

    render(<YumePreferencesProvider><News animeList={[]} telegramMiniApp /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));

    expect(await screen.findByRole("heading", { name: "Тестовая публикация" })).toBeInTheDocument();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 0));
    expect(screen.queryByRole("button", { name: /К новостям/ })).not.toBeInTheDocument();
  });

  it("keeps the in-page back control in a regular browser", async () => {
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));

    expect(await screen.findByRole("heading", { name: "Тестовая публикация" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /К новостям/ })).toBeInTheDocument();
  });
  it("embeds a Shikimori trailer link in the news article player when present", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("?id=")) return jsonResponse({
        id: article.id, bodyHtml: "<p>Full article</p>", bodyText: "", youtubeVideoId: "dQw4w9WgXcQ", youtubeEmbedInBody: false, trailerEmbedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
      });
      return jsonResponse({ articles: [article] });
    }));
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));
    const player = await screen.findByTitle("YouTube trailer");
    expect(player).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
    expect(player).toHaveAttribute("allowfullscreen");
  });


  it("renders a trailer player using the embed URL supplied by Shikimori", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("?id=")) return jsonResponse({
        id: article.id, bodyHtml: "<p>Full article</p>", bodyText: "", youtubeVideoId: null, youtubeEmbedInBody: false,
        trailerEmbedUrl: "https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef",
      });
      return jsonResponse({ articles: [article] });
    }));
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));
    const player = await screen.findByTitle("Rutube trailer");
    expect(player).toHaveAttribute("src", "https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef");
  });

  it("does not render a video player when a news article has no trailer link", async () => {
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));
    await screen.findByRole("heading", { name: "Тестовая публикация" });
    expect(screen.queryByTitle("YouTube trailer")).not.toBeInTheDocument();
  });
  it("renders VK trailers and full-size images supplied in the news footer", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("?id=")) return jsonResponse({
        id: article.id,
        bodyHtml: "<p>Full article</p>",
        bodyText: "",
        footerHtml: '<div><a href="https://shikimori.io/system/user_images_h/original/news-banner.jpg"><img src="https://shikimori.io/system/user_images_h/preview/news-banner.jpg" alt="News banner"></a></div>',
        youtubeVideoId: null,
        youtubeEmbedInBody: false,
        trailerEmbedUrl: null,
        trailers: [{ url: "https://vk.com/video_ext.php?oid=-123&id=456&hash=abc", embedUrl: "https://vk.com/video_ext.php?oid=-123&id=456&hash=abc", platform: "VK" }],
        mediaImages: [{ url: "https://shikimori.io/system/user_images_h/original/news-banner.jpg", alt: "News banner" }],
      });
      return jsonResponse({ articles: [article] });
    }));
    render(<YumePreferencesProvider><News animeList={[]} /></YumePreferencesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Тестовая публикация/ }));
    expect(await screen.findByTitle("VK trailer")).toHaveAttribute("src", "https://vk.com/video_ext.php?oid=-123&id=456&hash=abc");
    expect(await screen.findByAltText("News banner")).toHaveAttribute("src", "https://shikimori.io/system/user_images_h/preview/news-banner.jpg");
  });


});
