import type { TeacherMode } from "./school-workflow";

export type HubId = "workbench" | "bank" | "lessons" | "studio" | "papers";
export type ActiveSectionId = HubId | "settings";

export type HubTabItem = {
  id: string;
  href: string;
  label: string;
  schoolOnly?: boolean;
};

export type HubDefinition = {
  id: HubId;
  label: string;
  href: string;
  summary: string;
  schoolSummary?: string;
  tabs: ReadonlyArray<HubTabItem>;
};

export const HUB_DEFINITIONS: ReadonlyArray<HubDefinition> = [
  {
    id: "workbench",
    label: "工作台",
    href: "/",
    summary: "套卷导入 · 审核进度 · 备课总览",
    tabs: [{ id: "workbench-home", href: "/", label: "工作台" }],
  },
  {
    id: "bank",
    label: "题库中心",
    href: "/bank",
    summary: "我的题库 · 错题本 · 题库查重",
    tabs: [
      { id: "bank-main", href: "/bank", label: "我的题库" },
      { id: "bank-wrong", href: "/wrong-book", label: "错题本" },
      { id: "bank-dup", href: "/duplicates", label: "题库查重" },
    ],
  },
  {
    id: "lessons",
    label: "新课与画板",
    href: "/knowledge-map?view=mindmap",
    summary: "40 节新课讲义 · 知识星图 · 动态画板",
    tabs: [
      { id: "lessons-outline", href: "/knowledge-map?view=mindmap", label: "新课讲义" },
      { id: "lessons-starmap", href: "/knowledge-map", label: "知识星图" },
      { id: "lessons-mathlab", href: "/math-lab", label: "动态画板 2.0" },
    ],
  },
  {
    id: "studio",
    label: "AI 教研工坊",
    href: "/question-studio",
    summary: "原创命题工坊 · 微专题讲义工厂",
    tabs: [
      { id: "studio-question", href: "/question-studio", label: "原创命题工坊" },
      { id: "studio-topic", href: "/topic-factory", label: "微专题讲义工厂" },
    ],
  },
  {
    id: "papers",
    label: "组卷与批改",
    href: "/papers/new",
    summary: "智能组卷 · 试卷库 · AI 手写批改",
    schoolSummary: "组卷 · 试卷库 · 手写与班级作业批改",
    tabs: [
      { id: "papers-builder", href: "/papers/new", label: "智能组卷" },
      { id: "papers-library", href: "/papers", label: "试卷库" },
      { id: "papers-handwriting", href: "/handwriting-grade", label: "AI 手写批改" },
      { id: "papers-classes", href: "/classes", label: "班级学生", schoolOnly: true },
      { id: "papers-assignments", href: "/assignments", label: "作业批改", schoolOnly: true },
    ],
  },
];

export const SETTINGS_TABS: ReadonlyArray<HubTabItem> = [
  { id: "settings-models", href: "/settings/models", label: "模型配置" },
  { id: "settings-skills", href: "/settings/skills", label: "识题规则" },
  { id: "settings-usage", href: "/settings/usage", label: "模型用量" },
  { id: "settings-backups", href: "/settings/backups", label: "备份时光机" },
  { id: "settings-branding", href: "/settings/branding", label: "品牌文案" },
];

/** Exact 100dvh review workspace `/review/[documentId]` (excludes `/review/[documentId]/logs`). */
export function isReviewWorkspacePath(pathname: string): boolean {
  return /^\/review\/[^/]+$/.test(pathname);
}

export function resolveActiveSectionId(pathname: string): ActiveSectionId {
  if (pathname.startsWith("/settings")) return "settings";
  if (
    pathname.startsWith("/bank") ||
    pathname.startsWith("/wrong-book") ||
    pathname.startsWith("/duplicates")
  ) {
    return "bank";
  }
  if (pathname.startsWith("/knowledge-map") || pathname.startsWith("/math-lab")) {
    return "lessons";
  }
  if (pathname.startsWith("/question-studio") || pathname.startsWith("/topic-factory")) {
    return "studio";
  }
  if (
    pathname.startsWith("/papers") ||
    pathname.startsWith("/handwriting-grade") ||
    pathname.startsWith("/classes") ||
    pathname.startsWith("/assignments")
  ) {
    return "papers";
  }
  return "workbench";
}

export function getVisibleSectionTabs(
  sectionId: ActiveSectionId,
  mode: TeacherMode,
): ReadonlyArray<HubTabItem> {
  if (sectionId === "settings") {
    return SETTINGS_TABS;
  }
  const hub = HUB_DEFINITIONS.find((item) => item.id === sectionId);
  if (!hub) return [];
  return hub.tabs.filter((tab) => !tab.schoolOnly || mode === "school");
}

export function isSectionTabActive(
  tabId: string,
  pathname: string,
  search = "",
): boolean {
  switch (tabId) {
    case "workbench-home":
      return pathname === "/" || pathname.startsWith("/review");
    case "bank-main":
      return pathname.startsWith("/bank");
    case "bank-wrong":
      return pathname.startsWith("/wrong-book");
    case "bank-dup":
      return pathname.startsWith("/duplicates");
    case "lessons-outline": {
      if (!pathname.startsWith("/knowledge-map")) return false;
      const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
      return sp.get("view") === "mindmap" || sp.get("view") === "outline" || Boolean(sp.get("lesson"));
    }
    case "lessons-starmap": {
      if (!pathname.startsWith("/knowledge-map")) return false;
      const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
      return sp.get("view") !== "mindmap" && sp.get("view") !== "outline" && !sp.get("lesson");
    }
    case "lessons-mathlab":
      return pathname.startsWith("/math-lab");
    case "studio-question":
      return pathname.startsWith("/question-studio");
    case "studio-topic":
      return pathname.startsWith("/topic-factory");
    case "papers-builder":
      return (
        pathname === "/papers/new" ||
        /^\/papers\/(?!new$|sets$|uploaded$)[^/]+$/.test(pathname)
      );
    case "papers-library":
      return (
        pathname === "/papers" ||
        pathname === "/papers/sets" ||
        pathname.startsWith("/papers/uploaded/") ||
        /^\/papers\/[^/]+\/preview$/.test(pathname)
      );
    case "papers-handwriting":
      return pathname.startsWith("/handwriting-grade");
    case "papers-classes":
      return pathname.startsWith("/classes");
    case "papers-assignments":
      return pathname.startsWith("/assignments");
    default: {
      const setting = SETTINGS_TABS.find((item) => item.id === tabId);
      return setting ? pathname.startsWith(setting.href) : false;
    }
  }
}
