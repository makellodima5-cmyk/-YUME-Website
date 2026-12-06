import { useEffect, useRef, useState, type PointerEvent } from "react";
import { MessageCircle, X } from "lucide-react";
import { useNavigate, useLocation } from "@tanstack/react-router";
import { useYumePreferences } from "@/data/preferences";

const LONG_PRESS_MS = 420;
const DRAG_THRESHOLD = 8;

export function YuberaAiFloatingButton() {
  const { language } = useYumePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const [entitled, setEntitled] = useState(false);
  const [checked, setChecked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [dragMode, setDragMode] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [overDismiss, setOverDismiss] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressOrigin = useRef({ x: 0, y: 0 });
  const dragging = useRef(false);
  const pressCancelled = useRef(false);
  const suppressClick = useRef(false);
  const dismissRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch("/api/yubera/ai/access", { credentials: "same-origin", cache: "no-store" });
        if (!cancelled) setEntitled(response.ok);
      } catch {
        if (!cancelled) setEntitled(false);
      } finally {
        if (!cancelled) setChecked(true);
      }
    };
    void check();
    const onAuthChanged = () => void check();
    window.addEventListener("yume-auth-state-changed", onAuthChanged);
    window.addEventListener("focus", onAuthChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("yume-auth-state-changed", onAuthChanged);
      window.removeEventListener("focus", onAuthChanged);
    };
  }, []);

  useEffect(() => () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  }, []);

  const clearPressTimer = () => {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType !== "touch") return;
    suppressClick.current = false;
    clearPressTimer();
    pressOrigin.current = { x: event.clientX, y: event.clientY };
    dragging.current = false;
    pressCancelled.current = false;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is progressive enhancement. */ }
    pressTimer.current = setTimeout(() => {
      dragging.current = true;
      setDragMode(true);
      setDragOffset({ x: 0, y: 0 });
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) {
      if (pressTimer.current && Math.hypot(event.clientX - pressOrigin.current.x, event.clientY - pressOrigin.current.y) > DRAG_THRESHOLD) {
        clearPressTimer();
        pressCancelled.current = true;
      }
      return;
    }
    const offset = { x: event.clientX - pressOrigin.current.x, y: event.clientY - pressOrigin.current.y };
    setDragOffset(offset);
    const target = dismissRef.current?.getBoundingClientRect();
    setOverDismiss(Boolean(target
      && event.clientX >= target.left && event.clientX <= target.right
      && event.clientY >= target.top && event.clientY <= target.bottom));
  };

  const finishPointer = (event: PointerEvent<HTMLButtonElement>) => {
    clearPressTimer();
    suppressClick.current = true;
    if (pressCancelled.current) { pressCancelled.current = false; return; }
    if (dragging.current) {
      const target = dismissRef.current?.getBoundingClientRect();
      const droppedOnDismiss = Boolean(target
        && event.clientX >= target.left && event.clientX <= target.right
        && event.clientY >= target.top && event.clientY <= target.bottom);
      if (droppedOnDismiss) {
        setHidden(true);
        setDragMode(false);
        setOverDismiss(false);
      }
      setDragOffset({ x: 0, y: 0 });
      dragging.current = false;
      return;
    }
    void navigate({ to: "/ai" });
  };

  if (!checked || !entitled || hidden || location.pathname === "/ai") return null;

  return (
    <div className="yubera-ai-fab-shell" data-dragging={dragMode ? "true" : "false"}>
      {dragMode && (
        <div
          ref={dismissRef}
          role="button"
          tabIndex={0}
          className={`yubera-ai-dismiss-target${overDismiss ? " is-active" : ""}`}
          aria-label={language === "ru" ? "Скрыть AI чат" : "Hide AI chat"}
          onClick={() => { setHidden(true); setDragMode(false); }}
          onKeyDown={event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setHidden(true);
              setDragMode(false);
            }
          }}
        >
          <X className="h-7 w-7" strokeWidth={2.8} />
        </div>
      )}
      <button
        type="button"
        aria-label={language === "ru" ? "Открыть YUBERA AI. Удерживайте, чтобы скрыть" : "Open YUBERA AI. Hold to hide"}
        title="YUBERA AI"
        className="yubera-ai-fab"
        style={dragMode ? { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(.96)` } : undefined}
        onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } void navigate({ to: "/ai" }); }}
        onContextMenu={event => event.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={() => {
          clearPressTimer();
          dragging.current = false;
          pressCancelled.current = false;
          setDragMode(false);
          setDragOffset({ x: 0, y: 0 });
          setOverDismiss(false);
        }}
      >
        <span className="relative grid place-items-center">
          <MessageCircle className="h-7 w-7" />
          <span className="absolute top-[9px] text-[9px] font-black leading-none tracking-tight">AI</span>
        </span>
      </button>
    </div>
  );
}
