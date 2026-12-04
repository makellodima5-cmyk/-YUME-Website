import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YuberaAiFloatingButton } from "@/components/yume/YuberaAiFloatingButton";

const router = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("@/data/preferences", () => ({ useYumePreferences: () => ({ language: "ru" }) }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => router.navigate,
  useLocation: () => ({ pathname: "/catalog" }),
}));

describe("YuberaAiFloatingButton hide gesture", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    router.navigate.mockReset();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("opens the assistant on a regular click", async () => {
    render(<YuberaAiFloatingButton />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole("button", { name: /Открыть YUBERA AI/ }));
    expect(router.navigate).toHaveBeenCalledWith({ to: "/ai" });
  });

  it("reveals the red target on hold and hides only after dropping the icon on it", async () => {
    const first = render(<YuberaAiFloatingButton />);
    await act(async () => { await Promise.resolve(); });
    const button = screen.getByRole("button", { name: /Открыть YUBERA AI/ });
    fireEvent(button, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 24, clientY: 120 }));
    act(() => { vi.advanceTimersByTime(450); });
    const target = screen.getByRole("button", { name: "Скрыть AI чат" });
    expect(target).toBeInTheDocument();
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 56, bottom: 56, width: 56, height: 56, toJSON: () => ({}),
    });
    fireEvent(button, new MouseEvent("pointermove", { bubbles: true, clientX: 28, clientY: 28 }));
    fireEvent(button, new MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 28, clientY: 28 }));
    expect(screen.queryByRole("button", { name: /Открыть YUBERA AI/ })).not.toBeInTheDocument();
    expect(router.navigate).not.toHaveBeenCalled();

    first.unmount();
    render(<YuberaAiFloatingButton />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("button", { name: /Открыть YUBERA AI/ })).toBeInTheDocument();
  });

  it("does not navigate when the press is cancelled by moving before the hold threshold", async () => {
    render(<YuberaAiFloatingButton />);
    await act(async () => { await Promise.resolve(); });
    const button = screen.getByRole("button", { name: /Открыть YUBERA AI/ });
    fireEvent(button, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    fireEvent(button, new MouseEvent("pointermove", { bubbles: true, clientX: 30, clientY: 30 }));
    fireEvent(button, new MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 30, clientY: 30 }));
    expect(router.navigate).not.toHaveBeenCalled();
  });
});


describe("YuberaAiFloatingButton dismiss control", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    router.navigate.mockReset();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps the dismiss target available after a hold so it can be tapped", async () => {
    render(<YuberaAiFloatingButton />);
    await act(async () => { await Promise.resolve(); });
    const button = screen.getByRole("button", { name: /Открыть YUBERA AI/ });
    fireEvent(button, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 24, clientY: 120 }));
    act(() => { vi.advanceTimersByTime(450); });
    fireEvent(button, new MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 24, clientY: 120 }));
    const dismiss = screen.getByRole("button", { name: "Скрыть AI чат" });
    fireEvent.click(dismiss);
    expect(screen.queryByRole("button", { name: /Открыть YUBERA AI/ })).not.toBeInTheDocument();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
