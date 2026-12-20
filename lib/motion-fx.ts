"use client";

export type MotionMode = "full" | "subtle" | "off";

export const MOTION_STORAGE_KEY = "jianti-motion-mode";
const MOTION_EVENT_NAME = "jianti-motion-mode";

export const MOTION_MODES: ReadonlyArray<{ value: MotionMode; label: string; shortLabel: string }> = [
  { value: "full", label: "炫彩动效", shortLabel: "✨ 炫彩" },
  { value: "subtle", label: "轻柔动效", shortLabel: "🌿 轻柔" },
  { value: "off", label: "关闭动效", shortLabel: "⏻ 关闭" },
];

export function readMotionMode(): MotionMode {
  if (typeof window === "undefined") return "full";
  try {
    const saved = window.localStorage.getItem(MOTION_STORAGE_KEY);
    if (saved === "full" || saved === "subtle" || saved === "off") return saved;
  } catch {}
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return "off";
  }
  return "full";
}

export function setMotionMode(next: MotionMode): void {
  if (typeof window === "undefined") return;
  document.documentElement.dataset.motion = next;
  try {
    window.localStorage.setItem(MOTION_STORAGE_KEY, next);
  } catch {}
  window.dispatchEvent(new Event(MOTION_EVENT_NAME));
}

export function nextMotionMode(current: MotionMode): MotionMode {
  if (current === "full") return "subtle";
  if (current === "subtle") return "off";
  return "full";
}

export function subscribeMotionMode(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("storage", callback);
  window.addEventListener(MOTION_EVENT_NAME, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(MOTION_EVENT_NAME, callback);
  };
}

export function triggerSeventhDew(x?: number, y?: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("seventhdew:easter", { detail: { x, y } }));
}

export function triggerCelebration(x?: number, y?: number, count = 32): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("seventhdew:celebrate", { detail: { x, y, count } }));
}

export function flyDewToTarget(
  fromRect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  primarySelector: string,
  fallbackSelector?: string
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("seventhdew:fly", {
      detail: {
        fromRect: {
          left: fromRect.left,
          top: fromRect.top,
          width: fromRect.width,
          height: fromRect.height,
        },
        primarySelector,
        fallbackSelector,
      },
    })
  );
}
