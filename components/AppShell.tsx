"use client";
import { educationScopeCookie, normalizeEducationScope, type EducationScope } from "../lib/education-scope";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type MouseEvent as ReactMouseEvent } from "react";
import {BarChart3,
  BookOpen,
  BookMarked,
  Check,
  ChevronDown,
  LibraryBig,
  FilePlus2,
  FolderOpen,
  House,
  ClipboardCheck,
  Layers,
  Moon,
  Settings2,
  Menu,
  Sun,
  X,
  SlidersHorizontal,
  Users, Tag } from "lucide-react";
import { educationStages, subjects, type EducationStage } from "../lib/education-taxonomy";
import type { TeacherMode } from "../lib/school-workflow";
import { MOTION_MODES, nextMotionMode, readMotionMode, setMotionMode, subscribeMotionMode, triggerSeventhDew, type MotionMode } from "../lib/motion-fx";
import { SeventhDewCanvas } from "./SeventhDewCanvas";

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

const navigation = [
  { href: "/", label: "工作台", icon: House },
  { href: "/bank", label: "题库", icon: LibraryBig },
  { href: "/duplicates", label: "题库查重", icon: Layers },
  { href: "/wrong-book", label: "错题本", icon: BookMarked },
  { href: "/papers/new", label: "组卷", icon: FilePlus2 },
  { href: "/papers", label: "试卷库", icon: FolderOpen },
  { href: "/classes", label: "班级学生", icon: Users, schoolOnly: true },
  { href: "/assignments", label: "作业批改", icon: ClipboardCheck, schoolOnly: true },
  { href: "/settings/skills", label: "识题规则", icon: BookOpen },
  { href: "/settings/models", label: "模型配置", icon: SlidersHorizontal },
  { href: "/settings/usage", label: "模型用量", icon: BarChart3 },
  { href: "/settings/branding", label: "品牌文案", icon: Tag },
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
  const appearance = useSyncExternalStore<AppearanceMode>(subscribeAppearance, readAppearance, () => "light");
  const motionMode = useSyncExternalStore<MotionMode>(subscribeMotionMode, readMotionMode, () => "full");
  const { subject, stage } = initialScope;
  const navGroupRef = useRef<HTMLDivElement>(null);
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
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (brandTimerRef.current) window.clearTimeout(brandTimerRef.current);
      if (dewTimerRef.current) window.clearTimeout(dewTimerRef.current);
    };
  }, []);

  // Liquid spring-gliding sidebar active indicator
  useLayoutEffect(() => {
    const group = navGroupRef.current;
    const pill = indicatorRef.current;
    if (!group || !pill) return;
    const sync = () => {
      const activeLink = group.querySelector<HTMLAnchorElement>("a.active");
      if (!activeLink) {
        pill.style.opacity = "0";
        return;
      }
      pill.style.opacity = "1";
      pill.style.height = `${activeLink.offsetHeight}px`;
      pill.style.transform = `translate3d(0, ${activeLink.offsetTop}px, 0)`;
    };
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(group);
    return () => ro?.disconnect();
  }, [pathname, mode, motionMode]);

  // Delegated card pointer spotlight (lightweight radial sheen)
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    let activeCard: HTMLElement | null = null;
    const onMove = (event: PointerEvent) => {
      if (document.documentElement.dataset.motion === "off") return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(".wb-overview > button, .model-profile-card, .question-card");
      if (!target) {
        if (activeCard) {
          activeCard.style.setProperty("--mx", "-999px");
          activeCard.style.setProperty("--my", "-999px");
          activeCard = null;
        }
        return;
      }
      if (activeCard && activeCard !== target) {
        activeCard.style.setProperty("--mx", "-999px");
        activeCard.style.setProperty("--my", "-999px");
      }
      activeCard = target;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--mx", `${(event.clientX - rect.left).toFixed(1)}px`);
      target.style.setProperty("--my", `${(event.clientY - rect.top).toFixed(1)}px`);
    };
    const onLeave = () => {
      if (activeCard) {
        activeCard.style.setProperty("--mx", "-999px");
        activeCard.style.setProperty("--my", "-999px");
        activeCard = null;
      }
    };
    root.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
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
      <SeventhDewCanvas appearance={appearance} motionMode={motionMode} />
      {motionMode !== "off" && <div key={pathname} className="route-progress-bar" aria-hidden="true" />}
      <div className="app-frame shell-ui">
        <aside className={`sidebar${mobileNavOpen ? " mobile-open" : ""}`}>
          <div className="shell-brand-row">
          <Link href="/" className="brand" onClick={handleBrandClick}>
            <span className="brand-mark"><BookOpen size={21} strokeWidth={2.2} /></span>
            <span><strong>{branding?.title || "拣题"}</strong><small>{branding?.subtitle || "教师智能工作台"}</small></span>
          </Link>
          <button type="button" className="shell-menu-toggle" aria-label={mobileNavOpen ? "收起导航" : "展开导航"} aria-expanded={mobileNavOpen} aria-controls="shell-navigation" onClick={() => setMobileNavOpen(value => !value)}>{mobileNavOpen ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
          <div className="shell-navigation" id="shell-navigation">
          <div ref={switcherRef} className={`education-switcher${scopeOpen ? " open" : ""}`} aria-label="教学范围">
            <button
              type="button"
              className="scope-trigger"
              aria-expanded={scopeOpen}
              aria-controls="education-scope-settings"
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
          <nav className="side-nav" aria-label="主导航">
            {[{ label: "教学工作", settings: false }].map(group => <div className="nav-group" key={group.label} ref={navGroupRef}>
            <span className="nav-kicker">{group.label}</span>
            <span className="side-nav-indicator" ref={indicatorRef} aria-hidden="true" />
            {navigation.filter((item) => (!item.schoolOnly || mode === "school") && item.href.startsWith("/settings/") === group.settings).map(({ href, label, icon: Icon }) => {
              const active = href === "/"
                ? pathname === "/" || pathname.startsWith("/review")
                : href === "/papers/new"
                  ? pathname === href
                  : href === "/papers"
                    // 试卷库只认 /papers 和 /papers/<单个id>；/papers/new 归组卷入口，避免同时高亮
                    ? pathname === "/papers" || (/^\/papers\/(?!new$|sets$)[^/]+$/.test(pathname))
                    : pathname.startsWith(href);
              return <Link key={href} href={href} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => setMobileNavOpen(false)}><i><Icon size={18} /></i><span>{label}</span></Link>;
            })}
            </div>)}
          </nav>
          {(() => {
            const settingsItems = navigation.filter((item) => item.href.startsWith("/settings/") && (!item.schoolOnly || mode === "school"));
            const settingsActive = settingsItems.some((item) => pathname.startsWith(item.href));
            return (
              <>
                <button type="button" className={`side-settings-btn${settingsActive ? " active" : ""}`} aria-label="设置与用量" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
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
          <div className="appearance-switch" role="group" aria-label="界面护眼主题">
            <button type="button" className={appearance === "light" ? "active" : ""} aria-pressed={appearance === "light"} title="清透白" onClick={(e) => changeAppearance("light", e)}><Sun size={13} /><span>清透</span></button>
            <button type="button" className={appearance === "paper" ? "active" : ""} aria-pressed={appearance === "paper"} title="暖纸护眼模式" onClick={(e) => changeAppearance("paper", e)}><BookOpen size={13} /><span>护眼</span></button>
            <button type="button" className={appearance === "dark" ? "active" : ""} aria-pressed={appearance === "dark"} title="深色夜间模式" onClick={(e) => changeAppearance("dark", e)}><Moon size={13} /><span>夜间</span></button>
          </div>
          <div className="sidebar-dew-row">
            <button
              type="button"
              className="dew-drop-btn"
              aria-label="晨露微光"
              title="晨露微光"
              onClick={handleDewDropClick}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <defs>
                  <linearGradient id="dew-btn-grad" x1="25%" y1="10%" x2="75%" y2="95%">
                    <stop offset="0%" stopColor="#9cd7ff" />
                    <stop offset="55%" stopColor="#4b9be0" />
                    <stop offset="100%" stopColor="#2f7ec4" />
                  </linearGradient>
                </defs>
                <path
                  d="M12 2.4C12 2.4 5.2 10.1 5.2 14.9C5.2 18.65 8.24 21.6 12 21.6C15.76 21.6 18.8 18.65 18.8 14.9C18.8 10.1 12 2.4 12 2.4Z"
                  fill="url(#dew-btn-grad)"
                />
                <path
                  d="M9.4 14.2C9.2 12.1 10.4 10.1 11.4 8.6"
                  fill="none"
                  stroke="rgba(255,255,255,0.78)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <circle cx="10.2" cy="16.5" r="1" fill="rgba(255,255,255,0.65)" />
              </svg>
            </button>
            <button
              type="button"
              className="dew-footer-pill"
              title="切换动效模式（炫彩 / 轻柔 / 关闭）"
              onClick={() => setMotionMode(nextMotionMode(motionMode))}
            >
              {MOTION_MODES.find((m) => m.value === motionMode)?.shortLabel ?? "✨ 炫彩"}
            </button>
          </div>
          <div className="sidebar-footnote">
            {mode === "school" ? "出题 · 批改 · 教学分析" : (branding?.footnote || "从原卷到题库")}
          </div>
          </div>
        </aside>
        <main className="app-main" ref={mainRef} key={`${stage}:${subject}`} aria-busy={scopeChanging}>{scopeChanging ? <p role="status">正在切换教学范围…</p> : children}</main>
      </div>
    </EducationScopeContext.Provider></TeacherModeContext.Provider>
  );
}
