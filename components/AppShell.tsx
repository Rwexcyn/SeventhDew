"use client";
import { educationScopeCookie, normalizeEducationScope, type EducationScope } from "../lib/education-scope";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type MouseEvent as ReactMouseEvent } from "react";
import {BarChart3,
  BookOpen,
  BookMarked,
  Camera,
  Check,
  ChevronDown,
  Compass,
  LibraryBig,
  FilePlus2,
  FolderOpen,
  GitBranch,
  House,
  ClipboardCheck,
  Layers,
  Moon,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Menu,
  Sun,
  WandSparkles,
  X,
  SlidersHorizontal,
  Users, Tag } from "lucide-react";
import { educationStages, subjects, type EducationStage } from "../lib/education-taxonomy";
import type { TeacherMode } from "../lib/school-workflow";
import { MOTION_MODES, readMotionMode, setMotionMode, subscribeMotionMode, triggerSeventhDew, type MotionMode } from "../lib/motion-fx";
import {
  VISUAL_STYLES,
  readSidebarCollapsed,
  readVisualStyle,
  setSidebarCollapsed,
  setVisualStyle,
  subscribeSidebarCollapsed,
  subscribeVisualStyle,
  type VisualStyle,
} from "../lib/visual-style";
const SeventhDewCanvas = dynamic(
  () => import("./SeventhDewCanvas").then((m) => m.SeventhDewCanvas),
  { ssr: false },
);

type EducationScopeValue = {
  subject: string;
  stage: EducationStage;
  setSubject: (value: string) => void;
  setStage: (value: EducationStage) => void;
};

const EducationScopeContext = createContext<EducationScopeValue>({
  subject: "数学",
  stage: "middle",
  setSubject: () => undefined,
  setStage: () => undefined,
});

export function useEducationScope() {
  return useContext(EducationScopeContext);
}

type TeacherModeValue = { mode: TeacherMode; setMode: (mode: TeacherMode) => Promise<void>; changing: boolean };
const TeacherModeContext = createContext<TeacherModeValue>({ mode: "personal", setMode: async () => undefined, changing: false });
export function useTeacherMode() { return useContext(TeacherModeContext); }

type NavGroupId = "daily" | "studio" | "papers" | "settings";

const NAV_GROUPS: ReadonlyArray<{ id: Exclude<NavGroupId, "settings">; label: string }> = [
  { id: "daily", label: "日常备课" },
  { id: "studio", label: "AI 教研工坊" },
  { id: "papers", label: "试卷与整理" },
];

const navigation: Array<{
  href: string;
  label: string;
  icon: typeof House;
  group: NavGroupId;
  schoolOnly?: boolean;
}> = [
  { href: "/", label: "工作台", icon: House, group: "daily" },
  { href: "/bank", label: "题库", icon: LibraryBig, group: "daily" },
  { href: "/handwriting-grade", label: "手写批改", icon: Camera, group: "daily" },
  { href: "/wrong-book", label: "错题本", icon: BookMarked, group: "daily" },
  { href: "/question-studio", label: "原创命题", icon: PenTool, group: "studio" },
  { href: "/topic-factory", label: "讲义工厂", icon: WandSparkles, group: "studio" },
  { href: "/knowledge-map", label: "知识星图", icon: Sparkles, group: "studio" },
  { href: "/math-lab", label: "动态画板", icon: Compass, group: "studio" },
  { href: "/papers/new", label: "组卷", icon: FilePlus2, group: "papers" },
  { href: "/papers", label: "试卷库", icon: FolderOpen, group: "papers" },
  { href: "/duplicates", label: "题库查重", icon: Layers, group: "papers" },
  { href: "/classes", label: "班级学生", icon: Users, group: "papers", schoolOnly: true },
  { href: "/assignments", label: "作业批改", icon: ClipboardCheck, group: "papers", schoolOnly: true },
  { href: "/settings/backups", label: "备份时光机", icon: ShieldCheck, group: "settings" },
  { href: "/settings/skills", label: "识题规则", icon: BookOpen, group: "settings" },
  { href: "/settings/models", label: "模型配置", icon: SlidersHorizontal, group: "settings" },
  { href: "/settings/usage", label: "模型用量", icon: BarChart3, group: "settings" },
  { href: "/settings/branding", label: "品牌文案", icon: Tag, group: "settings" },
];

const APPEARANCE_KEY = "jianti-appearance";
type AppearanceMode = "light" | "paper" | "dark";
const readAppearance = (): AppearanceMode => {
  try {
    const saved = window.localStorage.getItem(APPEARANCE_KEY);
    return saved === "paper" || saved === "dark" ? saved : "light";
  } catch {
    return "light";
  }
};
const subscribeAppearance = (callback: () => void) => {
  window.addEventListener("storage", callback);
  window.addEventListener(APPEARANCE_KEY, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(APPEARANCE_KEY, callback);
  };
};

export function AppShell({ children, initialMode, initialScope, branding }: { children: React.ReactNode; initialMode: TeacherMode; initialScope: EducationScope; branding?: { title: string; subtitle: string; footnote: string } }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mode, setModeState] = useState<TeacherMode>(initialMode);
  const [modeChanging, setModeChanging] = useState(false);
  const [modeError, setModeError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const appearance = useSyncExternalStore<AppearanceMode>(subscribeAppearance, readAppearance, () => "light");
  const motionMode = useSyncExternalStore<MotionMode>(subscribeMotionMode, readMotionMode, () => "full");
  const visualStyle = useSyncExternalStore<VisualStyle>(subscribeVisualStyle, readVisualStyle, () => "vivid");
  const sidebarCollapsed = useSyncExternalStore<boolean>(subscribeSidebarCollapsed, readSidebarCollapsed, () => false);
  const { subject, stage } = initialScope;
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const brandClicksRef = useRef(0);
  const brandTimerRef = useRef<number>(0);
  const dewClicksRef = useRef(0);
  const dewTimerRef = useRef<number>(0);

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
  }, [appearance]);

  useEffect(() => {
    document.documentElement.dataset.motion = motionMode;
  }, [motionMode]);

  useEffect(() => {
    document.documentElement.dataset.visualStyle = visualStyle;
  }, [visualStyle]);

  useEffect(() => {
    document.documentElement.dataset.sidebar = sidebarCollapsed ? "collapsed" : "expanded";
  }, [sidebarCollapsed]);

  useEffect(() => {
    console.debug(
      "%c💧 SeventhDew %c· 清晨第七滴露珠",
      "color:#4b9be0;font-weight:700;font-size:12px;",
      "color:#7fa8cc;font-weight:400;font-size:11px;"
    );

    // Silent secret keyboard trigger: type "seventhdew" outside form inputs
    const secret = "seventhdew";
    let buffer = "";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key.length !== 1) return;
      buffer = (buffer + event.key.toLowerCase()).slice(-secret.length);
      if (buffer === secret) {
        buffer = "";
        triggerSeventhDew(true);
      }
    };
    // Global Cmd+K / Ctrl+K command palette + Cmd+\ sidebar toggle + Escape closes modals
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((open) => !open);
        setCmdQuery("");
        setCmdIndex(0);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        setSidebarCollapsed(!readSidebarCollapsed());
        return;
      }
      if (event.key === "Escape") {
        setCmdOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onGlobalKey);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onGlobalKey);
      if (brandTimerRef.current) window.clearTimeout(brandTimerRef.current);
      if (dewTimerRef.current) window.clearTimeout(dewTimerRef.current);
    };
  }, []);

  // Liquid spring-gliding sidebar active indicator across all groups
  useLayoutEffect(() => {
    const nav = navRef.current;
    const pill = indicatorRef.current;
    if (!nav || !pill) return;
    const sync = () => {
      const activeLink = nav.querySelector<HTMLAnchorElement>("a.active");
      if (!activeLink) {
        pill.style.opacity = "0";
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      const top = linkRect.top - navRect.top + nav.scrollTop;
      pill.style.opacity = "1";
      pill.style.left = `${activeLink.offsetLeft}px`;
      pill.style.width = `${linkRect.width}px`;
      pill.style.height = `${linkRect.height}px`;
      pill.style.transform = `translate3d(0, ${top.toFixed(1)}px, 0)`;
    };
    sync();
    const raf = window.requestAnimationFrame(sync);
    const timer = window.setTimeout(sync, 260);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(nav);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      ro?.disconnect();
    };
  }, [pathname, mode, motionMode, visualStyle, sidebarCollapsed]);

  // Delegated card pointer spotlight (rAF-throttled, cached bounds, skipped in minimal/off modes)
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    let activeCard: HTMLElement | null = null;
    let activeRect: DOMRect | null = null;
    let pendingRaf = 0;
    let lastX = 0;
    let lastY = 0;
    let lastTarget: EventTarget | null = null;

    const clearActive = () => {
      if (activeCard) {
        activeCard.style.setProperty("--mx", "-999px");
        activeCard.style.setProperty("--my", "-999px");
        activeCard = null;
        activeRect = null;
      }
    };

    const invalidateRect = () => {
      activeRect = null;
    };

    const flush = () => {
      pendingRaf = 0;
      const ds = document.documentElement.dataset;
      if (ds.motion === "off" || ds.visualStyle === "minimal") {
        clearActive();
        return;
      }
      const target = (lastTarget as Element | null)?.closest<HTMLElement>(
        ".wb-overview > button, .model-profile-card, .question-card",
      );
      if (!target) {
        clearActive();
        return;
      }
      if (activeCard !== target) {
        if (activeCard) {
          activeCard.style.setProperty("--mx", "-999px");
          activeCard.style.setProperty("--my", "-999px");
        }
        activeCard = target;
        activeRect = target.getBoundingClientRect();
      } else if (!activeRect) {
        activeRect = target.getBoundingClientRect();
      }
      target.style.setProperty("--mx", `${(lastX - activeRect.left).toFixed(1)}px`);
      target.style.setProperty("--my", `${(lastY - activeRect.top).toFixed(1)}px`);
    };

    const onMove = (event: PointerEvent) => {
      const ds = document.documentElement.dataset;
      if (ds.motion === "off" || ds.visualStyle === "minimal") return;
      lastX = event.clientX;
      lastY = event.clientY;
      lastTarget = event.target;
      if (!pendingRaf) {
        pendingRaf = window.requestAnimationFrame(flush);
      }
    };

    const onLeave = () => {
      if (pendingRaf) {
        window.cancelAnimationFrame(pendingRaf);
        pendingRaf = 0;
      }
      clearActive();
    };

    root.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave, { passive: true });
    root.addEventListener("scroll", invalidateRect, { passive: true, capture: true });
    window.addEventListener("resize", invalidateRect, { passive: true });
    return () => {
      if (pendingRaf) window.cancelAnimationFrame(pendingRaf);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("scroll", invalidateRect, true);
      window.removeEventListener("resize", invalidateRect);
    };
  }, []);

  function applyAppearance(next: AppearanceMode) {
    document.documentElement.dataset.appearance = next;
    try { window.localStorage.setItem(APPEARANCE_KEY, next); } catch {}
    window.dispatchEvent(new Event(APPEARANCE_KEY));
  }

  function changeAppearance(next: AppearanceMode, event?: ReactMouseEvent<HTMLButtonElement>) {
    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (next === appearance || motionMode === "off" || typeof docWithVT.startViewTransition !== "function" || !event) {
      applyAppearance(next);
      return;
    }
    const x = event.clientX || window.innerWidth / 2;
    const y = event.clientY || window.innerHeight / 2;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = docWithVT.startViewTransition(() => applyAppearance(next));
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius.toFixed(1)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 520,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
  }

  function changeVisualStyle(next: VisualStyle, event?: ReactMouseEvent<HTMLButtonElement>) {
    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (next === visualStyle || motionMode === "off" || typeof docWithVT.startViewTransition !== "function" || !event) {
      setVisualStyle(next);
      return;
    }
    const x = event.clientX || window.innerWidth / 2;
    const y = event.clientY || window.innerHeight / 2;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = docWithVT.startViewTransition(() => setVisualStyle(next));
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius.toFixed(1)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 480,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
  }

  function handleBrandClick() {
    brandClicksRef.current += 1;
    if (brandTimerRef.current) window.clearTimeout(brandTimerRef.current);
    if (brandClicksRef.current >= 7) {
      brandClicksRef.current = 0;
      triggerSeventhDew(true);
    } else {
      brandTimerRef.current = window.setTimeout(() => {
        brandClicksRef.current = 0;
      }, 3000);
    }
  }

  function handleDewDropClick() {
    dewClicksRef.current += 1;
    if (dewTimerRef.current) window.clearTimeout(dewTimerRef.current);
    if (dewClicksRef.current >= 7) {
      dewClicksRef.current = 0;
      triggerSeventhDew(true);
    } else {
      triggerSeventhDew(false);
      dewTimerRef.current = window.setTimeout(() => {
        dewClicksRef.current = 0;
      }, 8000);
    }
  }
  const [scopeChanging, startScopeTransition] = useTransition();
  const [scopeOpen, setScopeOpen] = useState(false);
  const [subjectOpen, setSubjectOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (document.cookie.split(";").some(item => item.trim().startsWith(`${educationScopeCookie}=`))) return;
    const savedSubject = window.localStorage.getItem("teacher-db-subject");
    const savedStage = window.localStorage.getItem("teacher-db-stage");
    const saved = savedSubject || savedStage
      ? normalizeEducationScope({ subject: savedSubject ?? subject, stage: savedStage ?? stage })
      : { subject, stage };
    document.cookie = `${educationScopeCookie}=${encodeURIComponent(JSON.stringify(saved))}; Path=/; Max-Age=31536000; SameSite=Lax`;
    window.localStorage.setItem("teacher-db-subject", saved.subject);
    window.localStorage.setItem("teacher-db-stage", saved.stage);
    if (saved.subject !== subject || saved.stage !== stage) startScopeTransition(() => router.refresh());
  }, [router, subject, stage]);

  useEffect(() => {
    if (!scopeOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!switcherRef.current?.contains(event.target as Node)) {
        setScopeOpen(false);
        setSubjectOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (subjectOpen) setSubjectOpen(false);
      else setScopeOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [scopeOpen, subjectOpen]);

  const scope = useMemo<EducationScopeValue>(() => {
    const change = (next: EducationScope) => {
      if (next.subject === subject && next.stage === stage) return;
      setScopeOpen(false);
      setSubjectOpen(false);
      document.cookie = `${educationScopeCookie}=${encodeURIComponent(JSON.stringify(next))}; Path=/; Max-Age=31536000; SameSite=Lax`;
      window.localStorage.setItem("teacher-db-subject", next.subject);
      window.localStorage.setItem("teacher-db-stage", next.stage);
      startScopeTransition(() => {
        const destination = pathname.startsWith("/review") ? "/" : pathname.startsWith("/papers/") && pathname !== "/papers/new" ? "/papers" : pathname;
        if (destination !== pathname || window.location.search) router.replace(destination);
        router.refresh();
      });
    };
    return { subject, stage, setSubject: value => change({ subject: value, stage }), setStage: value => change({ subject, stage: value }) };
  }, [stage, subject, pathname, router]);

  const modeValue = useMemo<TeacherModeValue>(() => ({
    mode,
    changing: modeChanging,
    setMode: async (nextMode) => {
      if (nextMode === mode || modeChanging) return;
      setModeChanging(true);
      setModeError("");
      try {
        const response = await fetch("/api/teacher-mode", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: nextMode }) });
        if (!response.ok) throw new Error("切换失败");
        setModeState(nextMode);
        if (nextMode === "personal" && (pathname.startsWith("/classes") || pathname.startsWith("/assignments"))) router.push("/");
        router.refresh();
      } catch { setModeError("切换失败，请稍后重试。"); }
      finally { setModeChanging(false); }
    },
  }), [mode, modeChanging, pathname, router]);

  if (/^\/papers\/[^/]+\/print$/.test(pathname) || /^\/assignments\/[^/]+\/answer-sheet$/.test(pathname)) return <>{children}</>;

  return (
    <TeacherModeContext.Provider value={modeValue}><EducationScopeContext.Provider value={scope}>
      <SeventhDewCanvas appearance={appearance} motionMode={motionMode} visualStyle={visualStyle} />
      {motionMode !== "off" && visualStyle === "vivid" && <div key={pathname} className="route-progress-bar" aria-hidden="true" />}
      <div className={`app-frame shell-ui${sidebarCollapsed ? " is-collapsed" : ""}`}>
        <aside className={`sidebar${mobileNavOpen ? " mobile-open" : ""}`}>
          <div className="shell-brand-row">
          <Link href="/" className="brand" onClick={handleBrandClick} title={branding?.title || "柒墨"}>
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
                <path
                  d="M14 3.2C14 3.2 6.8 11.4 6.8 16.5C6.8 20.6 10.02 23.8 14 23.8C17.98 23.8 21.2 20.6 21.2 16.5C21.2 11.4 14 3.2 14 3.2Z"
                  fill="currentColor"
                  fillOpacity="0.16"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 8.2L14 19.6M10.4 13.4C11.9 12.2 13.6 11.5 16.9 10.8"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="17.2" cy="17.2" r="1.4" fill="currentColor" fillOpacity="0.82" />
              </svg>
            </span>
            <span className="brand-copy"><strong>{branding?.title || "柒墨"}</strong><small>{branding?.subtitle || "教师智能工作台"}</small></span>
          </Link>
          <button
            type="button"
            className="sidebar-collapse-btn"
            aria-label={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
            title={sidebarCollapsed ? "展开侧边栏 (⌘\\)" : "收起侧边栏 (⌘\\)"}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
          <button type="button" className="shell-menu-toggle" aria-label={mobileNavOpen ? "收起导航" : "展开导航"} aria-expanded={mobileNavOpen} aria-controls="shell-navigation" onClick={() => setMobileNavOpen(value => !value)}>{mobileNavOpen ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
          <div className="shell-navigation" id="shell-navigation">
          <button
            type="button"
            className="cmd-trigger-pill"
            onClick={() => { setCmdOpen(true); setCmdQuery(""); setCmdIndex(0); }}
            title="快速跳转任意页面或切换主题 (⌘K)"
          >
            <Search size={13} />
            <span className="cmd-trigger-label">快速跳转…</span>
            <kbd>⌘K</kbd>
          </button>
          <div ref={switcherRef} className={`education-switcher${scopeOpen ? " open" : ""}`} aria-label="教学范围">
            <button
              type="button"
              className="scope-trigger"
              aria-expanded={scopeOpen}
              aria-controls="education-scope-settings"
              title={`${educationStages.find((item) => item.value === stage)?.label} · ${subject}`}
              onClick={() => { setScopeOpen((value) => !value); setSubjectOpen(false); }}
            >
              <span><small>教学范围</small><strong>{educationStages.find((item) => item.value === stage)?.label} · {subject}</strong></span>
              <i><Settings2 size={15} aria-hidden="true" /></i>
            </button>
            {scopeOpen && (
              <div id="education-scope-settings" className="scope-settings">
                <div className="scope-field-heading"><span>学段</span><small>工作台、题库、试卷库独立</small></div>
                <div className="stage-switch" role="group" aria-label="学段">
                  {educationStages.map((item) => (
                    <button
                      type="button"
                      key={item.value}
                      className={stage === item.value ? "active" : ""}
                      aria-pressed={stage === item.value}
                      onClick={() => scope.setStage(item.value)}
                    >{item.label}</button>
                  ))}
                </div>
                <div className={`subject-picker${subjectOpen ? " open" : ""}`}>
                  <span id="subject-picker-label">学科</span>
                  <button
                    type="button"
                    className="subject-trigger"
                    aria-haspopup="listbox"
                    aria-expanded={subjectOpen}
                    aria-labelledby="subject-picker-label subject-current-value"
                    onClick={() => setSubjectOpen((value) => !value)}
                  >
                    <strong id="subject-current-value">{subject}</strong><ChevronDown size={14} aria-hidden="true" />
                  </button>
                  {subjectOpen && (
                    <div className="subject-menu" role="listbox" aria-labelledby="subject-picker-label">
                      {subjects.map((item) => (
                        <button
                          type="button"
                          role="option"
                          aria-selected={subject === item}
                          key={item}
                          onClick={() => { scope.setSubject(item); setSubjectOpen(false); }}
                        ><span>{item}</span>{subject === item && <Check size={13} aria-hidden="true" />}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          {mode === "school" && (
            <div className="teacher-mode-switch" role="group" aria-label="教师工作模式">
              <button type="button" aria-pressed={false} disabled={modeChanging} onClick={() => void modeValue.setMode("personal")}>个人教师</button>
              <button type="button" aria-pressed={true} className="active" disabled={modeChanging} onClick={() => void modeValue.setMode("school")}>学校教师</button>
            </div>
          )}
          {modeError && <p className="shell-mode-error" role="alert">{modeError}</p>}
          <nav className="side-nav" aria-label="主导航" ref={navRef}>
            <span className="side-nav-indicator" ref={indicatorRef} aria-hidden="true" />
            {NAV_GROUPS.map((group) => {
              const items = navigation.filter(
                (item) => item.group === group.id && (!item.schoolOnly || mode === "school")
              );
              if (!items.length) return null;
              return (
                <div className="nav-group" key={group.id} data-group={group.id}>
                  <span className="nav-kicker">{group.label}</span>
                  {items.map(({ href, label, icon: Icon }) => {
                    const active = href === "/"
                      ? pathname === "/" || pathname.startsWith("/review")
                      : href === "/papers/new"
                        ? pathname === href
                        : href === "/papers"
                          ? pathname === "/papers" || (/^\/papers\/(?!new$|sets$)[^/]+$/.test(pathname))
                          : pathname.startsWith(href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        title={label}
                        className={active ? "active" : ""}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setMobileNavOpen(false)}
                      >
                        <i><Icon size={17} /></i>
                        <span>{label}</span>
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          {(() => {
            const settingsItems = navigation.filter((item) => item.href.startsWith("/settings/") && (!item.schoolOnly || mode === "school"));
            const settingsActive = settingsItems.some((item) => pathname.startsWith(item.href));
            return (
              <>
                <button type="button" className={`side-settings-btn${settingsActive ? " active" : ""}`} title="设置与用量" aria-label="设置与用量" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
                  <i><Settings2 size={17} /></i>
                  <span>设置与用量</span>
                </button>
                {settingsOpen && (
                  <div className="settings-modal-backdrop" onClick={() => setSettingsOpen(false)}>
                    <div className="settings-modal" role="dialog" aria-modal="true" aria-label="设置与用量" onClick={(event) => event.stopPropagation()}>
                      <header className="settings-modal-head">
                        <span>设置与用量</span>
                        <button type="button" className="settings-modal-close" aria-label="关闭" onClick={() => setSettingsOpen(false)}>×</button>
                      </header>
                      <div className="settings-modal-list">
                        {settingsItems.map(({ href, label, icon: Icon }) => (
                          <Link key={href} href={href} className={pathname.startsWith(href) ? "active" : ""} onClick={() => setSettingsOpen(false)}>
                            <i><Icon size={18} /></i>
                            <span>{label}</span>
                          </Link>
                        ))}
                      </div>
                      <div className="settings-modal-mode">
                        <span>工作模式</span>
                        <div className="settings-mode-pills" role="group" aria-label="切换工作模式">
                          <button type="button" className={mode === "personal" ? "active" : ""} disabled={modeChanging} onClick={() => void modeValue.setMode("personal")}>个人教师</button>
                          <button type="button" className={mode === "school" ? "active" : ""} disabled={modeChanging} onClick={() => void modeValue.setMode("school")}>学校教师</button>
                        </div>
                      </div>
                      <div className="settings-modal-mode">
                        <span>界面风格</span>
                        <div className="settings-mode-pills" role="group" aria-label="切换界面风格">
                          {VISUAL_STYLES.map((item) => (
                            <button
                              key={item.value}
                              type="button"
                              className={visualStyle === item.value ? "active" : ""}
                              aria-pressed={visualStyle === item.value}
                              title={item.description}
                              onClick={(e) => changeVisualStyle(item.value, e)}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="settings-modal-mode">
                        <span>界面动效</span>
                        <div className="settings-mode-pills" role="group" aria-label="切换界面动效">
                          {MOTION_MODES.map((item) => (
                            <button key={item.value} type="button" className={motionMode === item.value ? "active" : ""} onClick={() => setMotionMode(item.value)}>
                              {item.value === "full" ? "炫彩" : item.value === "subtle" ? "轻柔" : "关闭"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
          <div className="sidebar-control-bar" role="group" aria-label="界面风格与护眼主题">
            <button
              type="button"
              className={`visual-style-toggle${visualStyle === "vivid" ? " is-vivid" : ""}`}
              aria-pressed={visualStyle === "vivid"}
              aria-label={visualStyle === "vivid" ? "当前：炫彩风格，点击切换为简约" : "当前：简约风格，点击切换为炫彩"}
              title={visualStyle === "vivid" ? "当前：炫彩风格（点击切换为简约）" : "当前：简约风格（点击切换为炫彩）"}
              onClick={(e) => changeVisualStyle(visualStyle === "vivid" ? "minimal" : "vivid", e)}
            >
              {visualStyle === "vivid" ? <Sparkles size={13} /> : <Minus size={13} />}
              <span>{visualStyle === "vivid" ? "炫彩" : "简约"}</span>
            </button>
            <div className="appearance-icons" role="group" aria-label="界面护眼主题">
              <button
                type="button"
                className={appearance === "light" ? "active" : ""}
                aria-pressed={appearance === "light"}
                aria-label="清透白"
                title="清透白"
                onClick={(e) => changeAppearance("light", e)}
              >
                <Sun size={14} />
              </button>
              <button
                type="button"
                className={appearance === "paper" ? "active" : ""}
                aria-pressed={appearance === "paper"}
                aria-label="暖纸护眼模式"
                title="暖纸护眼模式"
                onClick={(e) => changeAppearance("paper", e)}
              >
                <BookOpen size={14} />
              </button>
              <button
                type="button"
                className={appearance === "dark" ? "active" : ""}
                aria-pressed={appearance === "dark"}
                aria-label="深色夜间模式"
                title="深色夜间模式"
                onClick={(e) => changeAppearance("dark", e)}
              >
                <Moon size={14} />
              </button>
            </div>
          </div>
          <div className="sidebar-bottom-meta">
            <button
              type="button"
              className="dew-drop-btn"
              aria-label="晨露微光"
              onClick={handleDewDropClick}
            >
              <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
                <path
                  d="M12 3.2C12 3.2 5.8 10.4 5.8 14.9C5.8 18.35 8.58 21 12 21C15.42 21 18.2 18.35 18.2 14.9C18.2 10.4 12 3.2 12 3.2Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <div className="sidebar-footnote">
              {mode === "school" ? "出题 · 批改 · 教学分析" : (branding?.footnote || "从原卷到题库")}
            </div>
          </div>
          </div>
        </aside>
        <main className="app-main" ref={mainRef} key={`${stage}:${subject}`} aria-busy={scopeChanging}>{scopeChanging ? <p role="status">正在切换教学范围…</p> : children}</main>
      </div>
      {cmdOpen && (() => {
        const navItems = navigation
          .filter((item) => !item.schoolOnly || mode === "school")
          .map((item) => ({
            id: `nav:${item.href}`,
            label: item.label,
            hint: item.href.startsWith("/settings/") ? "设置" : "页面",
            icon: item.icon,
            run: () => { router.push(item.href); setCmdOpen(false); setMobileNavOpen(false); },
          }));
        const quickActions = [
          { id: "nav:mindmap", label: "新课目录与讲义（翻书式配例题）", hint: "页面", icon: GitBranch, run: () => { router.push("/knowledge-map?view=mindmap"); setCmdOpen(false); setMobileNavOpen(false); } },
          { id: "nav:paper-master", label: "整卷智能命题大师（8+3+3+5 难度曲线）", hint: "组卷", icon: Compass, run: () => { router.push("/papers/new?master=1"); setCmdOpen(false); setMobileNavOpen(false); } },
          { id: "style:minimal", label: "切换到简约风格", hint: "风格", icon: Minus, run: () => { setVisualStyle("minimal"); setCmdOpen(false); } },
          { id: "style:vivid", label: "切换到炫彩风格", hint: "风格", icon: Sparkles, run: () => { setVisualStyle("vivid"); setCmdOpen(false); } },
          { id: "sidebar:toggle", label: sidebarCollapsed ? "展开侧边栏" : "收起侧边栏", hint: "布局", icon: sidebarCollapsed ? PanelLeftOpen : PanelLeftClose, run: () => { setSidebarCollapsed(!sidebarCollapsed); setCmdOpen(false); } },
          { id: "theme:light", label: "切换到清透白主题", hint: "外观", icon: Sun, run: () => { applyAppearance("light"); setCmdOpen(false); } },
          { id: "theme:paper", label: "切换到暖纸护眼主题", hint: "外观", icon: BookOpen, run: () => { applyAppearance("paper"); setCmdOpen(false); } },
          { id: "theme:dark", label: "切换到深色夜间主题", hint: "外观", icon: Moon, run: () => { applyAppearance("dark"); setCmdOpen(false); } },
        ];
        const q = cmdQuery.trim().toLowerCase();
        const filtered = [...navItems, ...quickActions].filter(
          (item) => !q || item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q) || item.id.toLowerCase().includes(q),
        );
        const safeIdx = Math.min(cmdIndex, Math.max(0, filtered.length - 1));
        return (
          <div className="cmd-backdrop" onClick={() => setCmdOpen(false)}>
            <div className="cmd-dialog" role="dialog" aria-modal="true" aria-label="快速跳转指令面板" onClick={(e) => e.stopPropagation()}>
              <div className="cmd-input-row">
                <Search size={16} />
                <input
                  value={cmdQuery}
                  onChange={(e) => { setCmdQuery(e.target.value); setCmdIndex(0); }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") { e.preventDefault(); setCmdIndex((i) => Math.min(filtered.length - 1, i + 1)); }
                    if (e.key === "ArrowUp") { e.preventDefault(); setCmdIndex((i) => Math.max(0, i - 1)); }
                    if (e.key === "Enter" && filtered[safeIdx]) { e.preventDefault(); filtered[safeIdx].run(); }
                  }}
                  placeholder="输入页面名称（如 星图、讲义、画板、备份、错题本）或主题…"
                  autoFocus
                />
                <kbd>ESC</kbd>
              </div>
              <div className="cmd-list" role="listbox">
                {filtered.length === 0 ? (
                  <div className="cmd-empty">未找到匹配指令</div>
                ) : filtered.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={idx === safeIdx}
                      className={`cmd-item${idx === safeIdx ? " active" : ""}`}
                      onMouseEnter={() => setCmdIndex(idx)}
                      onClick={item.run}
                    >
                      <span className="cmd-item-left"><Icon size={15} /> {item.label}</span>
                      <span className="cmd-item-hint">{item.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    </EducationScopeContext.Provider></TeacherModeContext.Provider>
  );
}
