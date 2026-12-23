"use client";

export type VisualStyle = "vivid" | "minimal";

export const VISUAL_STYLE_STORAGE_KEY = "qimo-visual-style";
const VISUAL_STYLE_EVENT_NAME = "qimo-visual-style";

export const SIDEBAR_COLLAPSED_KEY = "qimo-sidebar-collapsed";
const SIDEBAR_EVENT_NAME = "qimo-sidebar-collapsed";

export const VISUAL_STYLES: ReadonlyArray<{ value: VisualStyle; label: string; description: string }> = [
  { value: "minimal", label: "简约", description: "纯净平面、低干扰、专注阅读" },
  { value: "vivid", label: "炫彩", description: "晨露光晕、磨砂层次、灵动微光" },
];

export function readVisualStyle(): VisualStyle {
  if (typeof window === "undefined") return "vivid";
  try {
    const saved = window.localStorage.getItem(VISUAL_STYLE_STORAGE_KEY);
    if (saved === "minimal" || saved === "vivid") return saved;
  } catch {}
  return "vivid";
}

export function setVisualStyle(next: VisualStyle): void {
  if (typeof window === "undefined") return;
  document.documentElement.dataset.visualStyle = next;
  try {
    window.localStorage.setItem(VISUAL_STYLE_STORAGE_KEY, next);
  } catch {}
  window.dispatchEvent(new Event(VISUAL_STYLE_EVENT_NAME));
}

export function subscribeVisualStyle(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("storage", callback);
  window.addEventListener(VISUAL_STYLE_EVENT_NAME, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(VISUAL_STYLE_EVENT_NAME, callback);
  };
}

export function readSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {}
  return false;
}

export function setSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  document.documentElement.dataset.sidebar = collapsed ? "collapsed" : "expanded";
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {}
  window.dispatchEvent(new Event(SIDEBAR_EVENT_NAME));
}

export function subscribeSidebarCollapsed(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("storage", callback);
  window.addEventListener(SIDEBAR_EVENT_NAME, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SIDEBAR_EVENT_NAME, callback);
  };
}
