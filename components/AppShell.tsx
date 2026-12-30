"use client";
import { educationScopeCookie, normalizeEducationScope, type EducationScope } from "../lib/education-scope";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BarChart3,
  BookMarked,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ClipboardCheck,
  Compass,
  FilePlus2,
  FolderOpen,
  GitBranch,
  House,
  Layers,
  LibraryBig,
  Menu,
  Minus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Users,
  WandSparkles,
} from "lucide-react";
import { educationStages, subjects, type EducationStage } from "../lib/education-taxonomy";
import type { TeacherMode } from "../lib/school-workflow";
import {
  MOTION_MODES,
  readMotionMode,
  setMotionMode,
  subscribeMotionMode,
  triggerSeventhDew,
  type MotionMode,
} from "../lib/motion-fx";
import {
  VISUAL_STYLES,
  readVisualStyle,
  setVisualStyle,
  subscribeVisualStyle,
  type VisualStyle,
} from "../lib/visual-style";
import {
  HUB_DEFINITIONS,
  SETTINGS_TABS,
  getVisibleSectionTabs,
  isReviewWorkspacePath,
  isSectionTabActive,
  resolveActiveSectionId,
  type ActiveSectionId,
  type HubId,
} from "../lib/navigation-hubs";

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
const TeacherModeContext = createContext<TeacherModeValue>({
  mode: "personal",
  setMode: async () => undefined,
  changing: false,
});
export function useTeacherMode() {
  return useContext(TeacherModeContext);
}

const HUB_ICONS: Record<HubId, typeof House> = {
  workbench: House,
  bank: LibraryBig,
  lessons: BookOpen,
  studio: WandSparkles,
  papers: FilePlus2,
};

const SECTION_ICONS: Record<ActiveSectionId, typeof House> = {
  ...HUB_ICONS,
  settings: Settings2,
};

const TAB_ICONS: Record<string, typeof House> = {
  "workbench-home": House,
  "bank-main": LibraryBig,
  "bank-wrong": BookMarked,
  "bank-dup": Layers,
  "lessons-outline": BookOpen,
  "lessons-starmap": Sparkles,
  "lessons-mathlab": Compass,
  "studio-question": PenTool,
  "studio-topic": WandSparkles,
  "papers-builder": FilePlus2,
  "papers-library": FolderOpen,
  "papers-handwriting": Camera,
  "papers-classes": Users,
  "papers-assignments": ClipboardCheck,
  "settings-models": SlidersHorizontal,
  "settings-skills": BookOpen,
  "settings-usage": BarChart3,
  "settings-backups": ShieldCheck,
  "settings-branding": Tag,
};

const COMMAND_NAV_ITEMS: Array<{
  href: string;
  label: string;
  hint: string;
  icon: typeof House;
  schoolOnly?: boolean;
}> = [
  { href: "/", label: "工作台（套卷导入与备课总览）", hint: "工作台", icon: House },
  { href: "/bank", label: "我的题库", hint: "题库中心", icon: LibraryBig },
  { href: "/wrong-book", label: "错题本", hint: "题库中心", icon: BookMarked },
  { href: "/duplicates", label: "题库查重", hint: "题库中心", icon: Layers },
  { href: "/knowledge-map?view=mindmap", label: "40 节翻书式新课目录讲义", hint: "新课与画板", icon: GitBranch },
  { href: "/knowledge-map", label: "知识星图", hint: "新课与画板", icon: Sparkles },
  { href: "/math-lab", label: "动态数学画板 2.0", hint: "新课与画板", icon: Compass },
  { href: "/question-studio", label: "原创命题工坊", hint: "AI 教研工坊", icon: PenTool },
  { href: "/topic-factory", label: "微专题讲义工厂", hint: "AI 教研工坊", icon: WandSparkles },
  { href: "/papers/new", label: "智能组卷", hint: "组卷与批改", icon: FilePlus2 },
  { href: "/papers/new?master=1", label: "整卷智能命题大师（8+3+3+5 难度曲线）", hint: "组卷与批改", icon: Compass },
  { href: "/papers", label: "试卷库", hint: "组卷与批改", icon: FolderOpen },
  { href: "/handwriting-grade", label: "AI 手写批改", hint: "组卷与批改", icon: Camera },
  { href: "/classes", label: "班级学生", hint: "组卷与批改", icon: Users, schoolOnly: true },
  { href: "/assignments", label: "作业批改", hint: "组卷与批改", icon: ClipboardCheck, schoolOnly: true },
  { href: "/settings/models", label: "模型配置", hint: "设置", icon: SlidersHorizontal },
  { href: "/settings/skills", label: "识题规则", hint: "设置", icon: BookOpen },
  { href: "/settings/usage", label: "模型用量", hint: "设置", icon: BarChart3 },
  { href: "/settings/backups", label: "备份时光机", hint: "设置", icon: ShieldCheck },
  { href: "/settings/branding", label: "品牌文案", hint: "设置", icon: Tag },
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

const readUrlSearch = (): string => (typeof window === "undefined" ? "" : window.location.search);
const subscribeUrlSearch = (callback: () => void) => {
  window.addEventListener("popstate", callback);
  window.addEventListener("qimo:url-change", callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener("qimo:url-change", callback);
  };
};

function BrandDewMark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} fill="none" aria-hidden="true">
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
  );
}

export function AppShell({
  children,
  initialMode,
  initialScope,
  branding,
}: {
  children: React.ReactNode;
  initialMode: TeacherMode;
  initialScope: EducationScope;
  branding?: { title: string; subtitle: string; footnote: string };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mode, setModeState] = useState<TeacherMode>(initialMode);
  const [modeChanging, setModeChanging] = useState(false);
  const [modeError, setModeError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setDrawerOpen(false);
  }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const appearance = useSyncExternalStore<AppearanceMode>(subscribeAppearance, readAppearance, () => "light");
  const motionMode = useSyncExternalStore<MotionMode>(subscribeMotionMode, readMotionMode, () => "full");
  const visualStyle = useSyncExternalStore<VisualStyle>(subscribeVisualStyle, readVisualStyle, () => "vivid");
  const urlSearch = useSyncExternalStore<string>(subscribeUrlSearch, readUrlSearch, () => "");
  const { subject, stage } = initialScope;

  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const reviewCapsuleRef = useRef<HTMLButtonElement>(null);
  const pathnameRef = useRef(pathname);
  useLayoutEffect(() => { pathnameRef.current = pathname; }, [pathname]);
  const brandClicksRef = useRef(0);
  const brandTimerRef = useRef<number>(0);
  const dewClicksRef = useRef(0);
  const dewTimerRef = useRef<number>(0);
  const hoverOpenTimerRef = useRef<number>(0);
  const hoverCloseTimerRef = useRef<number>(0);
  const openedByHoverRef = useRef(false);

  const clearHoverTimers = useCallback(() => {
    if (hoverOpenTimerRef.current) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = 0;
    }
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = 0;
    }
  }, []);

  const closeDrawer = useCallback(() => {
    clearHoverTimers();
    openedByHoverRef.current = false;
    setDrawerOpen(false);
  }, [clearHoverTimers]);

  const toggleDrawer = useCallback(() => {
    clearHoverTimers();
    openedByHoverRef.current = false;
    setDrawerOpen((open) => !open);
  }, [clearHoverTimers]);

  const notifyUrlChange = useCallback(() => {
    window.setTimeout(() => window.dispatchEvent(new Event("qimo:url-change")), 0);
    window.setTimeout(() => window.dispatchEvent(new Event("qimo:url-change")), 60);
  }, []);

  useEffect(() => {
    notifyUrlChange();
  }, [pathname, notifyUrlChange]);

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
    document.documentElement.dataset.drawer = drawerOpen ? "open" : "closed";
  }, [drawerOpen]);

  useEffect(() => {
    console.debug(
      "%c💧 SeventhDew %c· 清晨第七滴露珠",
      "color:#4b9be0;font-weight:700;font-size:12px;",
      "color:#7fa8cc;font-weight:400;font-size:11px;",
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

    // Global Cmd+K / Ctrl+K command palette + Cmd+\ / Ctrl+\ drawer toggle + Escape closes floating layers
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDrawerOpen(false);
        setCmdOpen((open) => !open);
        setCmdQuery("");
        setCmdIndex(0);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        openedByHoverRef.current = false;
        setDrawerOpen((open) => !open);
        return;
      }
      if (event.key === "Escape") {
        setDrawerOpen(false);
        openedByHoverRef.current = false;
        setCmdOpen(false);
        setSettingsOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onGlobalKey);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onGlobalKey);
      clearHoverTimers();
      if (brandTimerRef.current) window.clearTimeout(brandTimerRef.current);
      if (dewTimerRef.current) window.clearTimeout(dewTimerRef.current);
    };
  }, [clearHoverTimers]);

  // Liquid spring-gliding active indicator across the 5 consolidated hubs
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
      const top = activeLink.offsetTop;
      pill.style.opacity = "1";
      pill.style.left = `${activeLink.offsetLeft}px`;
      pill.style.width = `${activeLink.offsetWidth}px`;
      pill.style.height = `${activeLink.offsetHeight}px`;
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
  }, [pathname, mode, motionMode, visualStyle, drawerOpen]);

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

  const applyAppearance = useCallback((next: AppearanceMode) => {
    document.documentElement.setAttribute("data-appearance", next);
    try {
      window.localStorage.setItem(APPEARANCE_KEY, next);
    } catch {}
    window.dispatchEvent(new Event(APPEARANCE_KEY));
  }, []);

  const executeCmdItem = useCallback(
    (id: string, href?: string) => {
      if (href) {
        router.push(href);
        notifyUrlChange();
        setCmdOpen(false);
        closeDrawer();
        return;
      }
      switch (id) {
        case "drawer:toggle":
          setCmdOpen(false);
          toggleDrawer();
          break;
        case "style:minimal":
          setVisualStyle("minimal");
          setCmdOpen(false);
          break;
        case "style:vivid":
          setVisualStyle("vivid");
          setCmdOpen(false);
          break;
        case "theme:light":
          applyAppearance("light");
          setCmdOpen(false);
          break;
        case "theme:paper":
          applyAppearance("paper");
          setCmdOpen(false);
          break;
        case "theme:dark":
          applyAppearance("dark");
          setCmdOpen(false);
          break;
      }
    },
    [router, notifyUrlChange, closeDrawer, toggleDrawer, applyAppearance],
  );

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
          },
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
          },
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
      }, 3500);
    }
    if (pathname !== "/") {
      closeDrawer();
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

  function handleHotzoneEnter(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || event.buttons !== 0) return;
    if (drawerOpen || cmdOpen || settingsOpen) return;
    if (
      document.fullscreenElement ||
      document.querySelector(
        '.presenter-overlay, .image-studio-backdrop, .qm-master-backdrop, dialog[open], [role="dialog"][aria-modal="true"]',
      )
    ) {
      return;
    }
    clearHoverTimers();
    hoverOpenTimerRef.current = window.setTimeout(() => {
      hoverOpenTimerRef.current = 0;
      openedByHoverRef.current = true;
      setDrawerOpen(true);
    }, 85);
  }

  function handleHotzoneLeave() {
    if (hoverOpenTimerRef.current) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = 0;
    }
  }

  function handleDrawerPointerEnter() {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = 0;
    }
  }

  function handleDrawerPointerLeave() {
    if (!openedByHoverRef.current || settingsOpen) return;
    if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = 0;
      if (openedByHoverRef.current) {
        openedByHoverRef.current = false;
        setDrawerOpen(false);
      }
    }, 340);
  }

  const [scopeChanging, startScopeTransition] = useTransition();
  const [scopeOpen, setScopeOpen] = useState(false);
  const [subjectOpen, setSubjectOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (document.cookie.split(";").some((item) => item.trim().startsWith(`${educationScopeCookie}=`))) return;
    const savedSubject = window.localStorage.getItem("teacher-db-subject");
    const savedStage = window.localStorage.getItem("teacher-db-stage");
    const saved =
      savedSubject || savedStage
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
        const currentPathname = pathnameRef.current;
        const destination = currentPathname.startsWith("/review")
          ? "/"
          : currentPathname.startsWith("/papers/") && currentPathname !== "/papers/new"
            ? "/papers"
            : currentPathname;
        if (destination !== currentPathname || window.location.search) router.replace(destination);
        router.refresh();
      });
    };
    return {
      subject,
      stage,
      setSubject: (value) => change({ subject: value, stage }),
      setStage: (value) => change({ subject, stage: value }),
    };
  }, [stage, subject, router]);

  const modeValue = useMemo<TeacherModeValue>(
    () => ({
      mode,
      changing: modeChanging,
      setMode: async (nextMode) => {
        if (nextMode === mode || modeChanging) return;
        setModeChanging(true);
        setModeError("");
        try {
          const response = await fetch("/api/teacher-mode", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode: nextMode }),
          });
          if (!response.ok) throw new Error("切换失败");
          setModeState(nextMode);
          const currentPathname = pathnameRef.current;
          if (nextMode === "personal" && (currentPathname.startsWith("/classes") || currentPathname.startsWith("/assignments"))) {
            router.push("/");
          }
          router.refresh();
        } catch {
          setModeError("切换失败，请稍后重试。");
        } finally {
          setModeChanging(false);
        }
      },
    }),
    [mode, modeChanging, router],
  );

  const isPrintRoute = /^\/papers\/[^/]+\/print$/.test(pathname) || /^\/assignments\/[^/]+\/answer-sheet$/.test(pathname);
  const isReviewWorkspace = !isPrintRoute && isReviewWorkspacePath(pathname);

  // Dynamically measure floating review capsule width so custom brand titles (e.g. 5+ chars)
  // never overlap the ReviewWorkspace back button or ReviewPending header.
  // Kept above the early print-route return so React hook order is always identical.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!isReviewWorkspace) {
      root.style.removeProperty("--qm-review-capsule-offset");
      return;
    }
    const el = reviewCapsuleRef.current;
    if (!el) return;
    const syncOffset = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const offset = Math.ceil(rect.left + rect.width + 14);
        root.style.setProperty("--qm-review-capsule-offset", `${offset}px`);
      }
    };
    syncOffset();
    const raf = window.requestAnimationFrame(syncOffset);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncOffset) : null;
    ro?.observe(el);
    window.addEventListener("resize", syncOffset, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", syncOffset);
      root.style.removeProperty("--qm-review-capsule-offset");
    };
  }, [isReviewWorkspace, branding?.title]);

  const cmdFilteredItems = useMemo<CmdPaletteEntry[]>(() => {
    if (!cmdOpen) return [];
    const cmdNavItems: CmdPaletteEntry[] = COMMAND_NAV_ITEMS.filter(
      (item) => !item.schoolOnly || mode === "school",
    ).map((item) => ({
      id: `nav:${item.href}`,
      label: item.label,
      hint: item.hint,
      icon: item.icon,
      href: item.href,
    }));
    const cmdQuickActions: CmdPaletteEntry[] = [
      {
        id: "drawer:toggle",
        label: drawerOpen ? "收起导航抽屉 (⌘\\)" : "打开导航抽屉 (⌘\\)",
        hint: "布局",
        icon: drawerOpen ? PanelLeftClose : PanelLeftOpen,
      },
      { id: "style:minimal", label: "切换到简约风格", hint: "风格", icon: Minus },
      { id: "style:vivid", label: "切换到炫彩风格", hint: "风格", icon: Sparkles },
      { id: "theme:light", label: "切换到清透白主题", hint: "外观", icon: Sun },
      { id: "theme:paper", label: "切换到暖纸护眼主题", hint: "外观", icon: BookOpen },
      { id: "theme:dark", label: "切换到深色夜间主题", hint: "外观", icon: Moon },
    ];
    const cmdTrimmedQuery = cmdQuery.trim().toLowerCase();
    return [...cmdNavItems, ...cmdQuickActions].filter(
      (item) =>
        !cmdTrimmedQuery ||
        item.label.toLowerCase().includes(cmdTrimmedQuery) ||
        item.hint.toLowerCase().includes(cmdTrimmedQuery) ||
        item.id.toLowerCase().includes(cmdTrimmedQuery),
    );
  }, [cmdOpen, cmdQuery, mode, drawerOpen]);

  if (isPrintRoute) {
    return <>{children}</>;
  }

  const activeSectionId = resolveActiveSectionId(pathname);
  const activeSectionTabs = getVisibleSectionTabs(activeSectionId, mode);
  const activeHub = HUB_DEFINITIONS.find((item) => item.id === activeSectionId);
  const activeSectionLabel = activeSectionId === "settings" ? "设置与外观" : activeHub?.label ?? "工作台";
  const ActiveSectionIcon = SECTION_ICONS[activeSectionId];
  const isSettingsActive = activeSectionId === "settings";
  const currentStageLabel = educationStages.find((item) => item.value === stage)?.label ?? "初中";

  const renderMenuCapsule = (extraClass = "", isFloating = false) => (
    <button
      ref={isFloating ? reviewCapsuleRef : undefined}
      type="button"
      className={`qm-menu-capsule${drawerOpen ? " is-open" : ""}${extraClass ? ` ${extraClass}` : ""}`}
      aria-label={drawerOpen ? "收起柒墨导航菜单" : "打开柒墨导航菜单"}
      aria-expanded={drawerOpen}
      aria-controls="qimo-nav-drawer"
      title="打开导航抽屉 (⌘\ 或鼠标贴近屏幕左边缘)"
      onClick={() => {
        clearHoverTimers();
        openedByHoverRef.current = false;
        setDrawerOpen((open) => !open);
      }}
    >
      <span className="qm-capsule-mark" aria-hidden="true">
        <BrandDewMark size={17} />
      </span>
      <span className="qm-capsule-brand">{branding?.title || "柒墨"}</span>
      <span className="qm-capsule-sep" aria-hidden="true" />
      <span className="qm-capsule-icon" aria-hidden="true">
        <Menu size={14} />
      </span>
    </button>
  );

  return (
    <TeacherModeContext.Provider value={modeValue}>
      <EducationScopeContext.Provider value={scope}>
        <SeventhDewCanvas appearance={appearance} motionMode={motionMode} visualStyle={visualStyle} />
        {motionMode !== "off" && visualStyle === "vivid" && (
          <div key={pathname} className="route-progress-bar" aria-hidden="true" />
        )}

        {/* Left screen-edge hotzone for automatic slide-out drawer */}
        <div className={`app-frame shell-ui qm-immersive-frame${drawerOpen ? " drawer-open" : ""}`}>
          <div
            className="qm-drawer-hotzone no-print"
            aria-hidden="true"
            onPointerEnter={handleHotzoneEnter}
            onPointerLeave={handleHotzoneLeave}
          />

          {/* Click-away backdrop when floating drawer is open (shares .app-frame stacking context with drawer) */}
          <div
            className={`qm-drawer-backdrop no-print${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeDrawer}
          />

          {/* Compact leading-slot capsule on 100dvh review workspace (/review/[documentId]) */}
          {isReviewWorkspace && renderMenuCapsule("is-review-floating no-print", true)}

          <aside
            id="qimo-nav-drawer"
            className={`sidebar qm-nav-drawer no-print${drawerOpen ? " is-open" : ""}`}
            aria-label="柒墨主导航抽屉"
            aria-hidden={!drawerOpen}
            inert={!drawerOpen ? true : undefined}
            onPointerEnter={handleDrawerPointerEnter}
            onPointerLeave={handleDrawerPointerLeave}
            onPointerDown={() => {
              openedByHoverRef.current = false;
            }}
          >
            <div className="shell-brand-row">
              <Link href="/" className="brand" onClick={handleBrandClick} title={branding?.title || "柒墨"}>
                <span className="brand-mark" aria-hidden="true">
                  <BrandDewMark size={21} />
                </span>
                <span className="brand-copy">
                  <strong>{branding?.title || "柒墨"}</strong>
                  <small>{branding?.subtitle || `${currentStageLabel} · ${subject}`}</small>
                </span>
              </Link>
              <button
                type="button"
                className="sidebar-collapse-btn"
                aria-label="收起导航抽屉"
                title="收起导航抽屉 (⌘\ / Esc)"
                onClick={closeDrawer}
              >
                <PanelLeftClose size={16} />
              </button>
            </div>

            <div className="shell-navigation" id="shell-navigation">
              <button
                type="button"
                className="cmd-trigger-pill"
                onClick={() => {
                  closeDrawer();
                  setCmdOpen(true);
                  setCmdQuery("");
                  setCmdIndex(0);
                }}
                title="快速跳转任意子页面或切换主题 (⌘K)"
              >
                <Search size={13} />
                <span className="cmd-trigger-label">快速跳转…</span>
                <kbd>⌘K</kbd>
              </button>

              {modeError && (
                <p className="shell-mode-error" role="alert">
                  {modeError}
                </p>
              )}

              <nav className="side-nav qm-hub-drawer-nav" aria-label="主导航" ref={navRef}>
                <span className="side-nav-indicator" ref={indicatorRef} aria-hidden="true" />
                {HUB_DEFINITIONS.map((hub) => {
                  const Icon = HUB_ICONS[hub.id];
                  const active = activeSectionId === hub.id;
                  const summary = mode === "school" && hub.schoolSummary ? hub.schoolSummary : hub.summary;
                  return (
                    <Link
                      key={hub.id}
                      href={hub.href}
                      title={`${hub.label}：${summary}`}
                      className={`qm-hub-nav-item${active ? " active" : ""}`}
                      aria-current={active ? "page" : undefined}
                      onClick={() => {
                        closeDrawer();
                        notifyUrlChange();
                      }}
                    >
                      <i className="qm-hub-nav-icon">
                        <Icon size={18} />
                      </i>
                      <span className="qm-hub-nav-copy">
                        <strong>{hub.label}</strong>
                        <small>{summary}</small>
                      </span>
                    </Link>
                  );
                })}
              </nav>

              <div className="qm-drawer-footer">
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
                    {mode === "school" ? "出题 · 批改 · 教学分析" : branding?.footnote || "从原卷到题库"}
                    <span className="qm-drawer-shortcut-hint">⌘\</span>
                  </div>
                </div>
              </div>
            </div>
          </aside>

          <main className="app-main" ref={mainRef} key={`${stage}:${subject}`} aria-busy={scopeChanging}>
            {!isReviewWorkspace && (
              <div className="qm-hub-bar no-print" role="region" aria-label="顶部菜单与板块子功能">
                <div className="qm-hub-bar-left">
                  {renderMenuCapsule()}
                  {activeSectionTabs.length > 1 ? (
                    <nav className="qm-hub-tabs" aria-label={`${activeSectionLabel}功能切换`}>
                      {activeSectionTabs.map((tab) => {
                        const TabIcon = TAB_ICONS[tab.id] ?? House;
                        const active = isSectionTabActive(tab.id, pathname, urlSearch);
                        return (
                          <Link
                            key={tab.id}
                            href={tab.href}
                            className={`qm-hub-tab${active ? " active" : ""}`}
                            aria-current={active ? "page" : undefined}
                            onClick={notifyUrlChange}
                          >
                            <TabIcon size={14} aria-hidden="true" />
                            <span>{tab.label}</span>
                          </Link>
                        );
                      })}
                    </nav>
                  ) : (
                    <span className="qm-hub-current-pill" aria-label="当前板块">
                      <ActiveSectionIcon size={13} aria-hidden="true" />
                      <span>{activeSectionLabel}</span>
                    </span>
                  )}
                </div>

                <div className="qm-hub-bar-right">
                  <div
                    ref={switcherRef}
                    className={`education-switcher qm-top-scope${scopeOpen ? " open" : ""}`}
                    aria-label="教学范围"
                  >
                    <button
                      type="button"
                      className="scope-trigger"
                      aria-expanded={scopeOpen}
                      aria-controls="education-scope-settings"
                      title={`教学范围：${currentStageLabel} · ${subject}`}
                      onClick={() => {
                        setScopeOpen((value) => !value);
                        setSubjectOpen(false);
                      }}
                    >
                      <span>
                        <small>教学范围</small>
                        <strong>
                          {currentStageLabel} · {subject}
                        </strong>
                      </span>
                      <i>
                        <ChevronDown size={13} aria-hidden="true" />
                      </i>
                    </button>
                    {scopeOpen && (
                      <div id="education-scope-settings" className="scope-settings">
                        <div className="scope-field-heading">
                          <span>学段</span>
                          <small>工作台、题库、试卷库独立</small>
                        </div>
                        <div className="stage-switch" role="group" aria-label="学段">
                          {educationStages.map((item) => (
                            <button
                              type="button"
                              key={item.value}
                              className={stage === item.value ? "active" : ""}
                              aria-pressed={stage === item.value}
                              onClick={() => scope.setStage(item.value)}
                            >
                              {item.label}
                            </button>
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
                            <strong id="subject-current-value">{subject}</strong>
                            <ChevronDown size={14} aria-hidden="true" />
                          </button>
                          {subjectOpen && (
                            <div className="subject-menu" role="listbox" aria-labelledby="subject-picker-label">
                              {subjects.map((item) => (
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={subject === item}
                                  key={item}
                                  onClick={() => {
                                    scope.setSubject(item);
                                    setSubjectOpen(false);
                                  }}
                                >
                                  <span>{item}</span>
                                  {subject === item && <Check size={13} aria-hidden="true" />}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="qm-top-action-btn qm-top-cmd-btn"
                    aria-label="快速跳转指令面板"
                    title="快速跳转任意页面或切换主题 (⌘K)"
                    onClick={() => {
                      setCmdOpen(true);
                      setCmdQuery("");
                      setCmdIndex(0);
                    }}
                  >
                    <Search size={14} />
                    <kbd>⌘K</kbd>
                  </button>

                  <button
                    type="button"
                    className={`qm-top-action-btn qm-top-settings-btn${isSettingsActive ? " active" : ""}`}
                    aria-label="打开设置与外观面板"
                    aria-haspopup="dialog"
                    title="设置、模型配置与界面外观"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <Settings2 size={15} />
                  </button>
                </div>
              </div>
            )}

            {scopeChanging ? <p role="status">正在切换教学范围…</p> : children}
          </main>
        </div>

        {settingsOpen && (
          <div className="settings-modal-backdrop" onClick={() => setSettingsOpen(false)}>
            <div
              className="settings-modal qm-settings-panel"
              role="dialog"
              aria-modal="true"
              aria-label="设置与外观"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="settings-modal-head">
                <span>设置与外观</span>
                <button
                  type="button"
                  className="settings-modal-close"
                  aria-label="关闭"
                  onClick={() => setSettingsOpen(false)}
                >
                  ×
                </button>
              </header>

              <div className="settings-modal-list qm-settings-grid">
                {SETTINGS_TABS.map(({ id, href, label }) => {
                  const Icon = TAB_ICONS[id] ?? Settings2;
                  return (
                    <Link
                      key={href}
                      href={href}
                      className={pathname.startsWith(href) ? "active" : ""}
                      onClick={() => {
                        setSettingsOpen(false);
                        closeDrawer();
                      }}
                    >
                      <i>
                        <Icon size={17} />
                      </i>
                      <span>{label}</span>
                    </Link>
                  );
                })}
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
                      {item.value === "vivid" ? <Sparkles size={13} /> : <Minus size={13} />} {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-modal-mode">
                <span>护眼主题</span>
                <div className="settings-mode-pills" role="group" aria-label="切换界面护眼主题">
                  <button
                    type="button"
                    className={appearance === "light" ? "active" : ""}
                    aria-pressed={appearance === "light"}
                    onClick={(e) => changeAppearance("light", e)}
                  >
                    <Sun size={13} /> 清透白
                  </button>
                  <button
                    type="button"
                    className={appearance === "paper" ? "active" : ""}
                    aria-pressed={appearance === "paper"}
                    onClick={(e) => changeAppearance("paper", e)}
                  >
                    <BookOpen size={13} /> 暖纸护眼
                  </button>
                  <button
                    type="button"
                    className={appearance === "dark" ? "active" : ""}
                    aria-pressed={appearance === "dark"}
                    onClick={(e) => changeAppearance("dark", e)}
                  >
                    <Moon size={13} /> 深色夜间
                  </button>
                </div>
              </div>

              <div className="settings-modal-mode">
                <span>界面动效</span>
                <div className="settings-mode-pills" role="group" aria-label="切换界面动效">
                  {MOTION_MODES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={motionMode === item.value ? "active" : ""}
                      onClick={() => setMotionMode(item.value)}
                    >
                      {item.value === "full" ? "炫彩" : item.value === "subtle" ? "轻柔" : "关闭"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-modal-mode">
                <span>工作模式</span>
                <div className="settings-mode-pills" role="group" aria-label="切换工作模式">
                  <button
                    type="button"
                    className={mode === "personal" ? "active" : ""}
                    disabled={modeChanging}
                    onClick={() => void modeValue.setMode("personal")}
                  >
                    个人教师
                  </button>
                  <button
                    type="button"
                    className={mode === "school" ? "active" : ""}
                    disabled={modeChanging}
                    onClick={() => void modeValue.setMode("school")}
                  >
                    学校教师
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {cmdOpen && (
          <CommandPaletteDialog
            query={cmdQuery}
            index={cmdIndex}
            items={cmdFilteredItems}
            onQueryChange={setCmdQuery}
            onIndexChange={setCmdIndex}
            onClose={() => setCmdOpen(false)}
            onExecute={executeCmdItem}
          />
        )}
      </EducationScopeContext.Provider>
    </TeacherModeContext.Provider>
  );
}

type CmdPaletteEntry = {
  id: string;
  label: string;
  hint: string;
  icon: typeof House;
  href?: string;
};

function CommandPaletteDialog({
  query,
  index,
  items,
  onQueryChange,
  onIndexChange,
  onClose,
  onExecute,
}: {
  query: string;
  index: number;
  items: CmdPaletteEntry[];
  onQueryChange: (value: string) => void;
  onIndexChange: (value: number) => void;
  onClose: () => void;
  onExecute: (id: string, href?: string) => void;
}) {
  const safeIdx = items.length ? Math.max(0, Math.min(index, items.length - 1)) : 0;
  return (
    <div className="cmd-backdrop" onClick={onClose}>
      <div
        className="cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="快速跳转指令面板"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cmd-input-row">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              onIndexChange(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                onIndexChange(items.length ? Math.min(items.length - 1, safeIdx + 1) : 0);
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                onIndexChange(Math.max(0, safeIdx - 1));
              }
              if (e.key === "Enter" && items[safeIdx]) {
                e.preventDefault();
                const chosen = items[safeIdx];
                onExecute(chosen.id, chosen.href);
              }
            }}
            placeholder="输入页面名称（如 星图、讲义、画板、备份、错题本）或主题…"
            autoFocus
          />
          <kbd>ESC</kbd>
        </div>
        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmd-empty">未找到匹配指令</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === safeIdx}
                  className={`cmd-item${idx === safeIdx ? " active" : ""}`}
                  onMouseEnter={() => onIndexChange(idx)}
                  onClick={() => onExecute(item.id, item.href)}
                >
                  <span className="cmd-item-left">
                    <Icon size={15} /> {item.label}
                  </span>
                  <span className="cmd-item-hint">{item.hint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
