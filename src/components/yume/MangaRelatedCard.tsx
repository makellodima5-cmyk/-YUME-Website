import { Link } from "@tanstack/react-router";
import { Star } from "lucide-react";

type Props = {
  id: string;
  title: string;
  coverUrl: string | null;
  sourceRating: number | null;
  ageRating: string | null;
};

/** Poster-first card used only by the related-manga strip on manga details. */
export function MangaRelatedCard({ id, title, coverUrl, sourceRating, ageRating }: Props) {
  return (
    <Link
      to="/manga/$mangaId"
      params={{ mangaId: id }}
      preload="intent"
      aria-label={title}
      className="yubera-manga-related-card group"
    >
      <div className="yubera-manga-related-poster">
        {coverUrl ? (
          <img src={coverUrl} alt={title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        ) : (
          <div className="yubera-manga-related-placeholder" aria-hidden="true">Y</div>
        )}
        {sourceRating !== null && sourceRating > 0 && (
          <span className="yubera-manga-related-rating" aria-label={`Rating ${sourceRating.toFixed(1)}`}>
            <Star aria-hidden="true" />
            {sourceRating.toFixed(1)}
          </span>
        )}
        {ageRating && <span className="yubera-manga-related-age">{ageRating}</span>}
        <span className="yubera-manga-related-title" title={title}>{title}</span>
      </div>
    </Link>
  );
}
