import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Header } from "@/components/yume/Header";

const haptics = vi.hoisted(() => ({ impact: vi.fn() }));
vi.mock("@/data/preferences", () => ({
  useYumePreferences: () => ({ language: "ru" }),
}));
vi.mock("@/lib/telegram-mini-app", () => ({
  telegramHapticImpact: haptics.impact,
}));

describe("Header notification navigation", () => {
  it("opens the notification section when the bell is pressed", () => {
    const setView = vi.fn();
    render(<Header setView={setView} />);

    fireEvent.click(screen.getByRole("button", { name: "Уведомления" }));

    expect(setView).toHaveBeenCalledWith("notifications");
    expect(haptics.impact).toHaveBeenCalledWith("light");
  });
});
