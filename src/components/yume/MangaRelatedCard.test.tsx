import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MangaRelatedCard } from "@/components/yume/MangaRelatedCard";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ params, children, ...props }: { params: { mangaId: string }; children: React.ReactNode }) => (
    <a href={`/manga/${params.mangaId}`} {...props}>{children}</a>
  ),
}));

describe("MangaRelatedCard", () => {
  it("renders a fixed poster card with rating and age badges over the artwork", () => {
    const { container } = render(
      <MangaRelatedCard
        id="manga-1"
        title="A Very Long Manga Title That Should Be Visually Truncated"
        coverUrl="https://example.com/cover.jpg"
        sourceRating={8.7}
        ageRating="16+"
      />,
    );

    expect(screen.getByRole("link", { name: "A Very Long Manga Title That Should Be Visually Truncated" }))
      .toHaveAttribute("href", "/manga/manga-1");
    expect(screen.getByText("8.7")).toBeInTheDocument();
    expect(screen.getByText("16+")).toBeInTheDocument();
    expect(screen.getByText("A Very Long Manga Title That Should Be Visually Truncated"))
      .toHaveClass("yubera-manga-related-title");
    expect(container.querySelector(".yubera-manga-related-poster img"))
      .toHaveAttribute("src", "https://example.com/cover.jpg");
    expect(container.querySelector(".yubera-manga-related-title"))
      .not.toHaveClass("yubera-manga-related-scrim");
  });

  it("keeps the card usable when artwork and metadata are unavailable", () => {
    render(
      <MangaRelatedCard id="manga-2" title="Untitled" coverUrl={null} sourceRating={null} ageRating={null} />,
    );

    expect(screen.getByRole("link", { name: "Untitled" })).toHaveAttribute("href", "/manga/manga-2");
    expect(screen.getByText("Y")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Rating/)).not.toBeInTheDocument();
  });
});
