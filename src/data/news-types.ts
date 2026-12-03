export type NewsMediaImage = { url: string; alt: string };
export type NewsTrailer = { url: string; embedUrl: string | null; platform: string };

export type YuberaNewsArticle = {
  id: number;
  title: string;
  summary: string;
  createdAt: string;
  authorName: string;
  authorAvatarUrl: string | null;
  commentsCount: number;
  linkedTitle: string | null;
  linkedId: number | null;
  linkedType: string | null;
  linkedPosterUrl: string | null;
  coverImageUrl: string | null;
  category: "ANNOUNCEMENTS" | "NEW_SEASONS" | "INDUSTRY" | "EVENTS" | "INTERVIEWS";
  sourceUrl: string;
  sourceName: "Shikimori";
};

export type YuberaNewsArticleDetails = {
  id: number;
  bodyHtml: string;
  bodyText: string;
  footerHtml: string;
  youtubeVideoId: string | null;
  youtubeEmbedInBody: boolean;
  trailerEmbedUrl?: string | null;
  trailers: NewsTrailer[];
  mediaImages: NewsMediaImage[];
};
