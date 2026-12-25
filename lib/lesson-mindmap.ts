/**
 * 高中数学「新课思维导图」纯数据模型、内置 22 节新课导图（覆盖人教A版五册全部 18 章）、自动布局引擎与 AI 解析器。
 * 纯 TypeScript，无 server-only 依赖，可直接用于客户端渲染与单元测试。
 */
import { stageFromGrade, type EducationStage } from "./education-taxonomy.ts";
import type { QuestionDifficulty } from "./types.ts";
import { EXTRA_BUILTIN_LESSONS } from "./lesson-mindmap-catalog.ts";
import { MIDDLE_BUILTIN_LESSONS } from "./lesson-mindmap-middle.ts";

export type MindmapNodeKind = "root" | "prereq" | "concept" | "property" | "method" | "pitfall";

export type MindmapInlineExample = {
  id: string;
  title: string;
  stem: string;
  answer: string;
  usageTip: string;
  analysis?: string;
};

export type MindmapPinnedQuestion = {
  id: string;
  number?: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  sourceLabel?: string;
  usageNote?: string;
};

export type MindmapNode = {
  id: string;
  label: string;
  kind: MindmapNodeKind;
  summary: string;
  formula?: string;
  teachingCue?: string;
  searchTag?: string;
  searchKeywords?: string[];
  examples: MindmapInlineExample[];
  pinnedQuestions?: MindmapPinnedQuestion[];
  children?: MindmapNode[];
};

export type LessonMindmap = {
  id: string;
  title: string;
  chapter: string;
  subtitle: string;
  grade: string;
  stage?: EducationStage;
  accent: string;
  mathLabModule?: string;
  mathLabPreset?: string;
  source: "builtin" | "ai" | "custom";
  root: MindmapNode;
};

export type MindmapKindMeta = {
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
  darkSoftBg: string;
  order: number;
};

export const MINDMAP_KIND_META: Record<MindmapNodeKind, MindmapKindMeta> = {
  root: {
    label: "本节课题",
    shortLabel: "课题",
    color: "#2b7fd4",
    softBg: "#eaf4fe",
    darkSoftBg: "#17324e",
    order: 0,
  },
  prereq: {
    label: "前置旧知",
    shortLabel: "旧知",
    color: "#6b63d9",
    softBg: "#f0effe",
    darkSoftBg: "#252348",
    order: 1,
  },
  concept: {
    label: "核心概念",
    shortLabel: "概念",
    color: "#2e8be0",
    softBg: "#ebf5fe",
    darkSoftBg: "#18334e",
    order: 2,
  },
  property: {
    label: "性质定理",
    shortLabel: "性质",
    color: "#1a9c72",
    softBg: "#e8f8f2",
    darkSoftBg: "#15362c",
    order: 3,
  },
  method: {
    label: "题型方法",
    shortLabel: "方法",
    color: "#8b5cf6",
    softBg: "#f3eefe",
    darkSoftBg: "#2a2045",
    order: 4,
  },
  pitfall: {
    label: "易错警示",
    shortLabel: "易错",
    color: "#d96b38",
    softBg: "#fff2eb",
    darkSoftBg: "#3d251b",
    order: 5,
  },
};

export const NODE_WIDTH = 228;
export const ROOT_WIDTH = 252;
export const LEVEL_GAP_X = 86;
export const NODE_GAP_Y = 20;

export type PositionedMindmapNode = {
  id: string;
  node: MindmapNode;
  parentId: string | null;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  hiddenChildCount: number;
  exampleCount: number;
  pinnedCount: number;
};

export type PositionedMindmapEdge = {
  id: string;
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  depth: number;
};

export type MindmapLayoutResult = {
  nodes: PositionedMindmapNode[];
  edges: PositionedMindmapEdge[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };
};

function estimateNodeHeight(node: MindmapNode, depth: number): number {
  let h = depth === 0 ? 96 : 74;
  if (node.formula && node.formula.trim()) {
    h += node.formula.length > 36 ? 40 : 30;
  }
  if (node.label.length > 13) h += 16;
  return h;
}

function countDescendants(node: MindmapNode): number {
  if (!node.children?.length) return 0;
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

/**
 * 计算左→右水平思维导图布局，保证同层与跨层节点盒严格不重叠。
 */
export function layoutMindmapTree(
  root: MindmapNode,
  options?: {
    collapsedIds?: ReadonlySet<string>;
    revealedIds?: ReadonlySet<string> | null;
  },
): MindmapLayoutResult {
  const collapsedIds = options?.collapsedIds ?? new Set<string>();
  const revealedIds = options?.revealedIds ?? null;

  const nodes: PositionedMindmapNode[] = [];
  const edges: PositionedMindmapEdge[] = [];

  type TreeSlot = {
    node: MindmapNode;
    parentId: string | null;
    depth: number;
    width: number;
    height: number;
    subtreeHeight: number;
    isCollapsed: boolean;
    visibleChildren: TreeSlot[];
  };

  function buildSlot(node: MindmapNode, parentId: string | null, depth: number): TreeSlot | null {
    if (revealedIds && !revealedIds.has(node.id)) return null;
    const width = depth === 0 ? ROOT_WIDTH : NODE_WIDTH;
    const height = estimateNodeHeight(node, depth);
    const hasRawChildren = Boolean(node.children?.length);
    const isCollapsed = hasRawChildren && collapsedIds.has(node.id);
    const visibleChildren: TreeSlot[] = [];

    if (!isCollapsed && node.children?.length) {
      for (const child of node.children) {
        const slot = buildSlot(child, node.id, depth + 1);
        if (slot) visibleChildren.push(slot);
      }
    }

    const childrenTotal = visibleChildren.length
      ? visibleChildren.reduce((sum, c) => sum + c.subtreeHeight, 0) +
        (visibleChildren.length - 1) * NODE_GAP_Y
      : 0;

    return {
      node,
      parentId,
      depth,
      width,
      height,
      subtreeHeight: Math.max(height, childrenTotal),
      isCollapsed,
      visibleChildren,
    };
  }

  const rootSlot = buildSlot(root, null, 0);
  if (!rootSlot) {
    return {
      nodes: [],
      edges: [],
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  function assignPositions(slot: TreeSlot, x: number, centerY: number): PositionedMindmapNode {
    const y = centerY - slot.height / 2;
    const positioned: PositionedMindmapNode = {
      id: slot.node.id,
      node: slot.node,
      parentId: slot.parentId,
      depth: slot.depth,
      x,
      y,
      width: slot.width,
      height: slot.height,
      hasChildren: Boolean(slot.node.children?.length),
      isCollapsed: slot.isCollapsed,
      hiddenChildCount: slot.isCollapsed ? countDescendants(slot.node) : 0,
      exampleCount: slot.node.examples?.length ?? 0,
      pinnedCount: slot.node.pinnedQuestions?.length ?? 0,
    };
    nodes.push(positioned);

    if (slot.visibleChildren.length > 0) {
      const totalChildrenH =
        slot.visibleChildren.reduce((sum, c) => sum + c.subtreeHeight, 0) +
        (slot.visibleChildren.length - 1) * NODE_GAP_Y;
      let cursorY = centerY - totalChildrenH / 2;
      const childX = x + slot.width + LEVEL_GAP_X;

      for (const childSlot of slot.visibleChildren) {
        const childCenterY = cursorY + childSlot.subtreeHeight / 2;
        const childPos = assignPositions(childSlot, childX, childCenterY);
        const meta = MINDMAP_KIND_META[childSlot.node.kind] ?? MINDMAP_KIND_META.concept;
        edges.push({
          id: `${slot.node.id}->${childSlot.node.id}`,
          fromId: slot.node.id,
          toId: childSlot.node.id,
          x1: x + slot.width,
          y1: centerY,
          x2: childPos.x,
          y2: childCenterY,
          color: meta.color,
          depth: childSlot.depth,
        });
        cursorY += childSlot.subtreeHeight + NODE_GAP_Y;
      }
    }

    return positioned;
  }

  assignPositions(rootSlot, 0, 0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y < minY) minY = n.y;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }

  return {
    nodes,
    edges,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    },
  };
}

/**
 * 按课堂板书的自然教学顺序生成逐层展开 ID 序列：
 * 先课题 → 再按「前置旧知 → 核心概念 → 性质定理 → 题型方法 → 易错警示」依次深度展开。
 */
export function computeRevealSequence(root: MindmapNode): string[] {
  const result: string[] = [root.id];
  const topChildren = [...(root.children ?? [])].sort((a, b) => {
    const oa = MINDMAP_KIND_META[a.kind]?.order ?? 9;
    const ob = MINDMAP_KIND_META[b.kind]?.order ?? 9;
    return oa - ob;
  });

  function visit(node: MindmapNode) {
    result.push(node.id);
    for (const child of node.children ?? []) {
      visit(child);
    }
  }

  for (const branch of topChildren) {
    visit(branch);
  }
  return result;
}

export function findNodeById(root: MindmapNode, id: string): MindmapNode | null {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function updateNodeInTree(
  root: MindmapNode,
  id: string,
  updater: (node: MindmapNode) => MindmapNode,
): MindmapNode {
  if (root.id === id) return updater(root);
  if (!root.children?.length) return root;
  let changed = false;
  const nextChildren = root.children.map((child) => {
    const updated = updateNodeInTree(child, id, updater);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...root, children: nextChildren } : root;
}

export function appendChildNode(root: MindmapNode, parentId: string, child: MindmapNode): MindmapNode {
  return updateNodeInTree(root, parentId, (node) => ({
    ...node,
    children: [...(node.children ?? []), child],
  }));
}

export function removeNodeFromTree(root: MindmapNode, id: string): MindmapNode {
  if (root.id === id) return root;
  if (!root.children?.length) return root;
  const filtered = root.children.filter((child) => child.id !== id);
  if (filtered.length !== root.children.length) {
    return { ...root, children: filtered };
  }
  let changed = false;
  const nextChildren = root.children.map((child) => {
    const next = removeNodeFromTree(child, id);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children: nextChildren } : root;
}

export function collectAllNodes(root: MindmapNode): MindmapNode[] {
  const list: MindmapNode[] = [root];
  for (const child of root.children ?? []) {
    list.push(...collectAllNodes(child));
  }
  return list;
}

const BOOK_ORDER = [
  "AI 定制新课",
  // 高中五册
  "必修第一册",
  "必修第二册",
  "选择性必修一",
  "选择性必修二",
  "选择性必修三",
  // 初中逻辑递进六篇
  "第一篇 数与代数",
  "第二篇 方程与不等式",
  "第三篇 函数家族",
  "第四篇 直线形几何",
  "第五篇 变换与相似",
  "第六篇 圆与概率统计",
];

export type BookLessonGroup = {
  book: string;
  lessons: LessonMindmap[];
};

export function extractBookName(lesson: LessonMindmap): string {
  if (lesson.source === "ai") return "AI 定制新课";
  const part = lesson.chapter.split("·")[0]?.trim();
  return part || "其他新课";
}

export function groupLessonsByBook(lessons: LessonMindmap[]): BookLessonGroup[] {
  const map = new Map<string, LessonMindmap[]>();
  for (const lesson of lessons) {
    const book = extractBookName(lesson);
    const list = map.get(book);
    if (list) list.push(lesson);
    else map.set(book, [lesson]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => {
      const ia = BOOK_ORDER.indexOf(a);
      const ib = BOOK_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b, "zh-CN");
    })
    .map(([book, groupLessons]) => ({ book, lessons: groupLessons }));
}

export type PresenterCompatibleQuestion = {
  id: string;
  number?: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
  teacherNote?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  sourceLabel?: string;
  assets?: Array<{ id: string; role?: string; url?: string | null; label?: string }>;
};

export function exampleToPresenterQuestion(
  example: MindmapInlineExample,
  nodeLabel: string,
  indexLabel?: string,
): PresenterCompatibleQuestion {
  const analysisParts: string[] = [];
  if (example.usageTip) analysisParts.push(`【知识点怎么用】${example.usageTip}`);
  if (example.analysis) analysisParts.push(example.analysis);
  return {
    id: example.id,
    number: indexLabel,
    type: "示范例题",
    stem: example.stem,
    answer: example.answer,
    analysis: analysisParts.join("\n\n"),
    teacherNote: example.usageTip,
    tags: [nodeLabel],
    sourceLabel: `${nodeLabel} · ${example.title}`,
  };
}

export function collectLessonPresenterQuestions(lesson: LessonMindmap): PresenterCompatibleQuestion[] {
  const items: PresenterCompatibleQuestion[] = [];
  let seq = 1;
  for (const node of collectAllNodes(lesson.root)) {
    for (const ex of node.examples ?? []) {
      items.push(exampleToPresenterQuestion(ex, node.label, `例 ${seq++}`));
    }
    for (const pq of node.pinnedQuestions ?? []) {
      items.push({
        id: pq.id,
        number: pq.number || `例 ${seq++}`,
        type: pq.type,
        stem: pq.stem,
        options: pq.options,
        answer: pq.answer,
        analysis: pq.analysis,
        teacherNote: pq.usageNote,
        difficulty: pq.difficulty,
        tags: pq.tags,
        sourceLabel: pq.sourceLabel || `${node.label} · 题库配题`,
      });
    }
  }
  return items;
}

const VALID_KINDS = new Set<MindmapNodeKind>(["root", "prereq", "concept", "property", "method", "pitfall"]);

function normalizeKind(raw: unknown, depth: number): MindmapNodeKind {
  if (depth === 0) return "root";
  const text = String(raw ?? "").trim().toLowerCase();
  if (VALID_KINDS.has(text as MindmapNodeKind) && text !== "root") return text as MindmapNodeKind;
  if (/旧|先修|前置|回顾|prereq/.test(text)) return "prereq";
  if (/错|陷阱|警示|注意|pitfall/.test(text)) return "pitfall";
  if (/法|题型|策略|技巧|应用|method/.test(text)) return "method";
  if (/性|定理|公式|推论|property/.test(text)) return "property";
  return "concept";
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

export function parseLessonMindmapJson(
  rawText: string,
  fallbackTitle: string,
  fallbackGrade = "高一",
  fallbackStage?: EducationStage,
): LessonMindmap {
  const jsonCandidate = extractJsonText(rawText).replace(/,\s*([}\]])/g, "$1");
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    throw new Error("AI 返回的导图 JSON 格式无法解析，请重试一次。");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI 返回的导图内容不是合法对象。");
  }
  const obj = parsed as Record<string, unknown>;
  const rawRoot = (obj.root && typeof obj.root === "object" ? obj.root : null) as Record<string, unknown> | null;
  if (!rawRoot) {
    throw new Error("AI 返回的导图缺少 root 根节点。");
  }

  let uid = 0;
  const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++uid}`;

  function normalizeNode(item: Record<string, unknown>, depth: number): MindmapNode {
    const label = String(item.label ?? item.title ?? (depth === 0 ? fallbackTitle : "知识点")).trim() || "知识点";
    const summary = String(item.summary ?? item.desc ?? "").trim() || "待补充核心说明";
    const formula = item.formula ? String(item.formula).trim() : undefined;
    const teachingCue = item.teachingCue ? String(item.teachingCue).trim() : undefined;
    const searchTag = item.searchTag ? String(item.searchTag).trim() : undefined;
    const searchKeywords = Array.isArray(item.searchKeywords)
      ? item.searchKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
      : undefined;

    const examples: MindmapInlineExample[] = Array.isArray(item.examples)
      ? item.examples
          .filter((ex): ex is Record<string, unknown> => Boolean(ex && typeof ex === "object"))
          .map((ex, idx) => ({
            id: String(ex.id ?? "").trim() || makeId(`ex${idx}`),
            title: String(ex.title ?? `示范例题 ${idx + 1}`).trim(),
            stem: String(ex.stem ?? "").trim(),
            answer: String(ex.answer ?? "").trim(),
            usageTip: String(ex.usageTip ?? "结合本节点定义与公式分步代入求解。").trim(),
            analysis: ex.analysis ? String(ex.analysis).trim() : undefined,
          }))
          .filter((ex) => ex.stem.length > 0)
          .slice(0, 3)
      : [];

    const children =
      depth < 3 && Array.isArray(item.children)
        ? item.children
            .filter((ch): ch is Record<string, unknown> => Boolean(ch && typeof ch === "object"))
            .slice(0, depth === 0 ? 7 : 4)
            .map((ch) => normalizeNode(ch, depth + 1))
        : [];

    return {
      id: String(item.id ?? "").trim() || makeId(depth === 0 ? "root" : "n"),
      label,
      kind: normalizeKind(item.kind, depth),
      summary,
      formula: formula || undefined,
      teachingCue: teachingCue || undefined,
      searchTag: searchTag || undefined,
      searchKeywords: searchKeywords?.length ? searchKeywords : undefined,
      examples,
      pinnedQuestions: [],
      children: children.length ? children : undefined,
    };
  }

  const root = normalizeNode(rawRoot, 0);
  if (!root.children?.length) {
    throw new Error("AI 生成的导图分支为空，请补充更明确的课题名称后重试。");
  }

  const resolvedGrade = String(obj.grade ?? fallbackGrade).trim() || fallbackGrade;
  return {
    id: makeId("ai-lesson"),
    title: String(obj.title ?? fallbackTitle).trim() || fallbackTitle,
    chapter: String(obj.chapter ?? "AI 新课定制").trim() || "AI 新课定制",
    subtitle: String(obj.subtitle ?? "按先修 → 概念 → 性质 → 方法 → 易错梳理").trim(),
    grade: resolvedGrade,
    stage: fallbackStage ?? stageFromGrade(resolvedGrade),
    accent: "#3b82f6",
    source: "ai",
    root,
  };
}

/**
 * 10 节高频核心新课数据（与 EXTRA_BUILTIN_LESSONS 合并排序为 22 节全覆盖目录）。
 */
const CORE_BUILTIN_LESSONS: LessonMindmap[] = [
  {
    id: "func-monotonicity",
    title: "函数的单调性与最值",
    chapter: "必修第一册 · 第 3 章",
    subtitle: "从图像升降直觉到符号化严格定义，打通比较大小与求最值主线",
    grade: "高一",
    accent: "#2e8be0",
    mathLabModule: "function",
    source: "builtin",
    root: {
      id: "mono-root",
      label: "函数的单调性与最值",
      kind: "root",
      summary: "刻画函数在区间上的“上升/下降”趋势，并将整体趋势转化为函数值的最大值与最小值。",
      formula: "$x_1 < x_2 \\Rightarrow f(x_1) < f(x_2)$",
      teachingCue: "开场让学生口述二次函数 $y=x^2$ 在左右两侧的升降差异，再追问：怎样用符号严格表述？",
      searchTag: "函数性质",
      searchKeywords: ["单调", "最值", "增函数"],
      examples: [],
      children: [
        {
          id: "mono-prereq",
          label: "前置旧知",
          kind: "prereq",
          summary: "初中二次函数与一次函数的图像特征，以及区间符号 $[a,b]$、$(a,b)$。",
          teachingCue: "强调“单调性是针对某一个区间而言的局部性质”，而非孤立的点。",
          searchTag: "函数",
          searchKeywords: ["定义域", "区间"],
          examples: [],
          children: [
            {
              id: "mono-prereq-1",
              label: "定义域与区间",
              kind: "prereq",
              summary: "谈单调性前必须先锁定义域；多个单调递增区间之间不能用 $\\cup$ 连接，要用“和”或逗号。",
              examples: [
                {
                  id: "mono-ex-1",
                  title: "反比例函数单调区间",
                  stem: "写出函数 $f(x)=\\dfrac{1}{x}$ 的单调递减区间。",
                  answer: "$(-\\infty, 0)$ 和 $(0, +\\infty)$",
                  usageTip: "先画图像看分段，严格用“和”连接，不能写成 $(-\\infty,0)\\cup(0,+\\infty)$！",
                  analysis: "若写成并集，取 $x_1=-1 < x_2=1$，却有 $f(-1)=-1 < f(1)=1$，违背递减定义。",
                },
              ],
            },
          ],
        },
        {
          id: "mono-concept",
          label: "核心概念",
          kind: "concept",
          summary: "用“任意两点的自变量差与函数值差同号/异号”刻画增减性。",
          formula: "$\\frac{f(x_1)-f(x_2)}{x_1-x_2} > 0$",
          searchTag: "函数性质",
          searchKeywords: ["增函数", "减函数", "定义法"],
          examples: [
            {
              id: "mono-ex-2",
              title: "定义法证单调性",
              stem: "用定义证明函数 $f(x)=x+\\dfrac{1}{x}$ 在 $[1,+\\infty)$ 上单调递增。",
              answer: "见证明步骤",
              usageTip: "牢记定义法五步曲：取值 → 作差 → 变形（因式分解/通分）→ 判号 → 下结论。",
              analysis: "任取 $1\\le x_1 < x_2$，则 $f(x_2)-f(x_1)=(x_2-x_1)\\left(1-\\dfrac{1}{x_1x_2}\\right)$。由 $x_1x_2>1$ 得两因式均正，故 $f(x_2)>f(x_1)$，证毕。",
            },
          ],
        },
        {
          id: "mono-property",
          label: "运算与复合规律",
          kind: "property",
          summary: "同增异减：复合函数 $f(g(x))$ 看内外两层单调性的“正负号相乘”。",
          formula: "增 + 增 = 增；同增异减",
          searchTag: "函数性质",
          searchKeywords: ["复合函数", "同增异减"],
          examples: [
            {
              id: "mono-ex-3",
              title: "复合函数求增区间",
              stem: "求函数 $y=\\sqrt{-x^2+2x+3}$ 的单调递增区间。",
              answer: "$[-1, 1]$",
              usageTip: "先求定义域 $-x^2+2x+3\\ge 0 \\Rightarrow x\\in[-1,3]$，再看内层开口向下的二次函数增区间，外层 $\\sqrt{t}$ 递增故取同增！",
              analysis: "定义域 $[-1,3]$，对称轴 $x=1$。内层 $t=-x^2+2x+3$ 在 $[-1,1]$ 上递增，外层 $y=\\sqrt{t}$ 递增，故增区间为 $[-1,1]$。",
            },
          ],
        },
        {
          id: "mono-method",
          label: "高频题型方法",
          kind: "method",
          summary: "脱 $f$ 符号解不等式、借助单调性求闭区间最值、含参单调性求范围。",
          searchTag: "不等式与最值",
          searchKeywords: ["最值", "单调性", "含参"],
          examples: [
            {
              id: "mono-ex-4",
              title: "脱 f 解抽象不等式",
              stem: "已知 $f(x)$ 在 $\\mathbf{R}$ 上单调递减，解不等式 $f(2x-1) > f(x+3)$。",
              answer: "$(-\\infty, 4)$",
              usageTip: "看到“$f(A) > f(B)$”立刻套用单调性脱掉外衣 $f$：递增不变号，递减要变号！",
              analysis: "因 $f$ 递减，故 $2x-1 < x+3$，解得 $x < 4$。",
            },
          ],
        },
        {
          id: "mono-pitfall",
          label: "易错警示",
          kind: "pitfall",
          summary: "分段函数全局单调递增需同时满足三件事：各段增 + 断点衔接不掉头！",
          formula: "$f_1(a^-) \\le f_2(a)$",
          searchTag: "函数性质",
          searchKeywords: ["分段函数", "断点"],
          examples: [
            {
              id: "mono-ex-5",
              title: "分段函数增的充要条件",
              stem: "若 $f(x)=\\begin{cases} ax+1, & x<1 \\\\ x^2+2, & x\\ge 1 \\end{cases}$ 在 $\\mathbf{R}$ 上递增，求 $a$ 的范围。",
              answer: "$(0, 2]$",
              usageTip: "除了每段自身递增（$a>0$），千万别漏掉分界点处左段终点 $\\le$ 右段起点（$a+1\\le 3$）！",
              analysis: "由 $x<1$ 时增得 $a>0$；$x\\ge 1$ 时 $x^2+2$ 自然递增；由断点 $a\\cdot 1+1\\le 1^2+2$ 得 $a\\le 2$，综合得 $0<a\\le 2$。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "func-parity",
    title: "函数的奇偶性与对称性",
    chapter: "必修第一册 · 第 3 章",
    subtitle: "用对称思想简化函数研究：已知一半，知晓全貌",
    grade: "高一",
    accent: "#6366f1",
    mathLabModule: "function",
    source: "builtin",
    root: {
      id: "par-root",
      label: "函数的奇偶性与对称性",
      kind: "root",
      summary: "对称是数学最优雅的降维工具：奇偶性是特殊的轴对称与中心对称。",
      formula: "$f(-x)=\\pm f(x)$",
      teachingCue: "从几何剪纸折痕（轴对称）与风车旋转 $180^\\circ$（中心对称）引入奇偶定义。",
      searchTag: "函数性质",
      searchKeywords: ["奇偶", "对称", "周期"],
      examples: [],
      children: [
        {
          id: "par-prereq",
          label: "首要前提：定义域对称",
          kind: "prereq",
          summary: "判断奇偶性的第一步永远是看定义域是否关于原点对称，若不对称直接判定为非奇非偶。",
          formula: "$x \\in D \\Leftrightarrow -x \\in D$",
          examples: [
            {
              id: "par-ex-1",
              title: "定义域先验陷阱",
              stem: "判断 $f(x)=x^2$ 在区间 $[-1, 2]$ 上的奇偶性。",
              answer: "非奇非偶函数",
              usageTip: "不要看到 $x^2$ 就条件反射说偶函数！先查区间端点是否互为相反数。",
              analysis: "由于 $2\\in[-1,2]$ 但 $-2\\notin[-1,2]$，定义域不关于原点对称，直接判为非奇非偶。",
            },
          ],
        },
        {
          id: "par-concept",
          label: "奇偶核心定义",
          kind: "concept",
          summary: "偶函数关于 $y$ 轴对称；奇函数关于原点对称，若在 $x=0$ 有定义必有 $f(0)=0$。",
          formula: "奇：$f(-x)=-f(x)$；偶：$f(-x)=f(x)$",
          searchTag: "函数性质",
          searchKeywords: ["奇函数", "偶函数"],
          examples: [
            {
              id: "par-ex-2",
              title: "利用 f(0)=0 秒求参数",
              stem: "已知定义在 $\\mathbf{R}$ 上的奇函数 $f(x)$ 满足 $x\\ge 0$ 时 $f(x)=2^x+a$，求 $a$ 与 $f(-2)$。",
              answer: "$a=-1$，$f(-2)=-3$",
              usageTip: "定义域含 $0$ 的奇函数白送一个等式 $f(0)=0$；求负半轴函数值利用 $f(-x)=-f(x)$ 折算到正半轴。",
              analysis: "由 $f(0)=2^0+a=0$ 得 $a=-1$；故 $f(-2)=-f(2)=-(4-1)=-3$。",
            },
          ],
        },
        {
          id: "par-property",
          label: "对称与周期联动",
          kind: "property",
          summary: "“双对称出周期”：两条对称轴间距 $d$，周期 $T=2d$；一轴一中心间距 $d$，周期 $T=4d$。",
          formula: "$f(a+x)=f(b-x)\\Rightarrow x=\\frac{a+b}{2}$",
          searchTag: "函数性质",
          searchKeywords: ["周期", "对称轴", "对称中心"],
          examples: [
            {
              id: "par-ex-3",
              title: "奇函数 + 对称轴求周期",
              stem: "已知 $f(x)$ 是奇函数，且 $f(x+2)=f(-x)$，求函数的一个正周期。",
              answer: "$T=4$",
              usageTip: "括号里 $x$ 符号相反是轴对称（对称轴 $x=1$），奇函数原点对称（$x=0$），一轴一中心距 $d=1$，立刻出 $T=4d=4$！",
              analysis: "由 $f(x+2)=f(-x)=-f(x)$，代入 $x\\to x+2$ 得 $f(x+4)=-f(x+2)=f(x)$，故周期 $T=4$。",
            },
          ],
        },
        {
          id: "par-method",
          label: "奇函数 + 常数模型",
          kind: "method",
          summary: "遇到 $f(x)=\\text{奇函数}+C$ 时，两对称点函数值之和恒为 $2C$。",
          formula: "$f(x)+f(-x)=2C$",
          searchTag: "函数性质",
          searchKeywords: ["最大值", "最小值", "奇函数"],
          examples: [
            {
              id: "par-ex-4",
              title: "整体奇函数求最值之和",
              stem: "已知 $f(x)=\\dfrac{x^3+\\sin x}{x^2+1}+3$ 的最大值为 $M$、最小值为 $m$，求 $M+m$。",
              answer: "$6$",
              usageTip: "别去求导！把 $+3$ 甩到一边，前面整块是奇函数，所以 $f(x)+f(-x)=6$，立刻得出 $M+m=6$。",
              analysis: "设 $g(x)=f(x)-3$ 为奇函数，则 $g_{\\max}+g_{\\min}=0$，故 $M+m=3+3=6$。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "exp-log",
    title: "指数函数与对数函数",
    chapter: "必修第一册 · 第 4 章",
    subtitle: "掌握指对互化桥梁与底数 $a>1$ / $0<a<1$ 分类讨论灵魂",
    grade: "高一",
    accent: "#1a9c72",
    mathLabModule: "function",
    source: "builtin",
    root: {
      id: "el-root",
      label: "指数函数与对数函数",
      kind: "root",
      summary: "互为反函数，图像关于直线 $y=x$ 对称；所有性质都围绕底数 $a$ 分两类展开。",
      formula: "$a^b = N \\iff \\log_a N = b$",
      teachingCue: "在黑板上左右并排画出 $y=a^x$ 与 $y=\\log_a x$ 两组对比图，学生记忆最深刻。",
      searchTag: "指数对数",
      searchKeywords: ["指数", "对数", "换底"],
      examples: [],
      children: [
        {
          id: "el-prereq",
          label: "运算法则与换底公式",
          kind: "prereq",
          summary: "指对互化、积商幂转化、换底公式是所有计算与证明的地基。",
          formula: "$\\log_a b = \\frac{\\ln b}{\\ln a}$",
          searchTag: "指数对数",
          searchKeywords: ["换底公式", "对数运算"],
          examples: [
            {
              id: "el-ex-1",
              title: "换底公式化简连乘",
              stem: "计算 $\\log_2 3 \\cdot \\log_3 5 \\cdot \\log_5 8$。",
              answer: "$3$",
              usageTip: "看到不同底数的对数相乘，立刻用换底公式全换成自然对数 $\\ln$ 或常用对数，分子分母像多米诺一样约掉！",
              analysis: "原式 $=\\dfrac{\\ln 3}{\\ln 2}\\cdot\\dfrac{\\ln 5}{\\ln 3}\\cdot\\dfrac{\\ln 8}{\\ln 5}=\\dfrac{\\ln 8}{\\ln 2}=\\log_2 8=3$。",
            },
          ],
        },
        {
          id: "el-concept",
          label: "定点与值域特征",
          kind: "concept",
          summary: "指数函数恒过 $(0,1)$ 且值域 $(0,+\\infty)$；对数函数恒过 $(1,0)$ 且定义域 $(0,+\\infty)$。",
          examples: [],
        },
        {
          id: "el-method",
          label: "比较大小三板斧",
          kind: "method",
          summary: "同底用单调性、同指用幂函数、异底异指找中间值（$0$、$1$、$\\frac{1}{2}$）或作差作商。",
          searchTag: "指数对数",
          searchKeywords: ["比较大小", "中间值"],
          examples: [
            {
              id: "el-ex-2",
              title: "中间值法秒比大小",
              stem: "比较 $a=2^{0.3}$，$b=0.3^2$，$c=\\log_{0.3} 2$ 的大小。",
              answer: "$a > b > c$",
              usageTip: "一上来别硬算！先和 $0$、$1$ 这两道关卡比：$a>1$，$0<b<1$，$c<0$，瞬间排完。",
              analysis: "由指数函数性质得 $a=2^{0.3}>2^0=1$，$0<0.3^2<0.3^0=1$，由对数性质得 $c=\\log_{0.3}2<\\log_{0.3}1=0$，故 $a>b>c$。",
            },
          ],
        },
        {
          id: "el-pitfall",
          label: "易错警示：真数必正",
          kind: "pitfall",
          summary: "解对数方程或不等式时，第一行永远先写“真数 $>0$”；对数型复合函数注意“底数分类”。",
          formula: "$\\log_a f(x) \\Rightarrow f(x)>0$",
          examples: [
            {
              id: "el-ex-3",
              title: "漏掉真数范围的典型错题",
              stem: "解不等式 $\\log_2(x-1) < 1$。",
              answer: "$(1, 3)$",
              usageTip: "脱掉 $\\log_2$ 得到 $x-1<2$ 只是半步，必须同步卡住真数 $x-1>0$，夹出开区间！",
              analysis: "由 $\\begin{cases} x-1>0 \\\\ x-1<2^1 \\end{cases}$ 得 $1<x<3$。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "trig-graph",
    title: "三角函数的图像与性质",
    chapter: "必修第一册 · 第 5 章",
    subtitle: "抓住“整体换元法”，一套模板通杀 $y=A\\sin(\\omega x+\\varphi)$",
    grade: "高一",
    accent: "#16a39a",
    mathLabModule: "function",
    source: "builtin",
    root: {
      id: "tg-root",
      label: "三角函数的图像与性质",
      kind: "root",
      summary: "研究 $y=A\\sin(\\omega x+\\varphi)$ 的全部秘诀：把括号 $\\theta=\\omega x+\\varphi$ 当成一个整体！",
      formula: "$T = \\frac{2\\pi}{|\\omega|}$",
      teachingCue: "建议打开「动态画板」拖动 $A,\\omega,\\varphi$ 滑块，让学生直观感受伸缩与“左加右减”。",
      searchTag: "三角函数",
      searchKeywords: ["正弦", "周期", "单调区间", "平移"],
      examples: [],
      children: [
        {
          id: "tg-prereq",
          label: "五点作图法",
          kind: "prereq",
          summary: "令相位 $\\omega x+\\varphi$ 依次取 $0,\\frac{\\pi}{2},\\pi,\\frac{3\\pi}{2},2\\pi$ 即可描绘一个完整周期。",
          examples: [],
        },
        {
          id: "tg-property",
          label: "整体换元求性质",
          kind: "property",
          summary: "单调区间、对称轴（取最值处）、对称中心（零点处）全部直接套正弦标准位置反解 $x$。",
          formula: "对称轴：$\\omega x+\\varphi=k\\pi+\\frac{\\pi}{2}$",
          searchTag: "三角函数",
          searchKeywords: ["对称轴", "对称中心"],
          examples: [
            {
              id: "tg-ex-1",
              title: "整体法求对称中心",
              stem: "求函数 $f(x)=2\\sin\\left(2x+\\dfrac{\\pi}{3}\\right)$ 的对称中心。",
              answer: "$\\left(\\dfrac{k\\pi}{2}-\\dfrac{\\pi}{6},\\, 0\\right),\\; k\\in\\mathbf{Z}$",
              usageTip: "把 $2x+\\frac{\\pi}{3}$ 整体令等于 $k\\pi$，解出 $x$ 就是对称中心横坐标，千万别忘了纵坐标是 $0$（不是 $2$）！",
              analysis: "令 $2x+\\dfrac{\\pi}{3}=k\\pi$ 得 $x=\\dfrac{k\\pi}{2}-\\dfrac{\\pi}{6}$，故对称中心为 $\\left(\\dfrac{k\\pi}{2}-\\dfrac{\\pi}{6},0\\right)$。",
            },
          ],
        },
        {
          id: "tg-method",
          label: "图像变换（平移/伸缩）",
          kind: "method",
          summary: "记住“平移只针对自变量 $x$ 本身做加减”！先伸缩后平移，必须先提系数 $\\omega$。",
          formula: "$\\sin\\omega x \\xrightarrow{\\text{左}\\frac{\\varphi}{\\omega}} \\sin\\omega\\left(x+\\frac{\\varphi}{\\omega}\\right)$",
          searchTag: "三角函数",
          searchKeywords: ["平移", "伸缩", "左加右减"],
          examples: [
            {
              id: "tg-ex-2",
              title: "先伸缩后平移防错题",
              stem: "要由 $y=\\sin 2x$ 得到 $y=\\sin\\left(2x-\\dfrac{\\pi}{3}\\right)$，应向哪边平移多少个单位？",
              answer: "向右平移 $\\dfrac{\\pi}{6}$ 个单位",
              usageTip: "看到 $2x-\\frac{\\pi}{3}$ 立刻提出系数 $2$ 写成 $2\\left(x-\\frac{\\pi}{6}\\right)$，平移量是 $\\frac{\\pi}{6}$ 而不是 $\\frac{\\pi}{3}$！",
              analysis: "将 $x$ 替换为 $x-\\dfrac{\\pi}{6}$，得 $2\\left(x-\\dfrac{\\pi}{6}\\right)=2x-\\dfrac{\\pi}{3}$。",
            },
          ],
        },
        {
          id: "tg-pitfall",
          label: "易错警示：负系数 $\\omega$",
          kind: "pitfall",
          summary: "若 $\\omega < 0$，先用诱导公式 $\\sin(-\\alpha)=-\\sin\\alpha$ 把 $\\omega$ 翻正，再求单调区间。",
          examples: [
            {
              id: "tg-ex-3",
              title: "ω 为负的单调区间",
              stem: "将 $y=\\sin\\left(-x+\\dfrac{\\pi}{4}\\right)$ 化为 $\\omega>0$ 的形式并求增区间。",
              answer: "$y=-\\sin\\left(x-\\dfrac{\\pi}{4}\\right)$，增区间 $\\left[2k\\pi+\\dfrac{3\\pi}{4},\\, 2k\\pi+\\dfrac{7\\pi}{4}\\right]$",
              usageTip: "前面多了个负号，所以要求原函数“递增”，等价于求 $\\sin(x-\\frac{\\pi}{4})$ 的“递减”区间！",
              analysis: "令 $2k\\pi+\\frac{\\pi}{2}\\le x-\\frac{\\pi}{4}\\le 2k\\pi+\\frac{3\\pi}{2}$ 即可解出。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "sine-cosine",
    title: "正弦定理与余弦定理",
    chapter: "必修第二册 · 第 6 章",
    subtitle: "解三角形核心武器库：边角互化，知三求三",
    grade: "高一",
    accent: "#0ea5a0",
    mathLabModule: "trig_vector",
    mathLabPreset: "unit_circle",
    source: "builtin",
    root: {
      id: "sc-root",
      label: "正弦定理与余弦定理",
      kind: "root",
      summary: "把三角形的“边”和“角”建立精确等量关系，实现几何问题完全代数化。",
      formula: "$\\frac{a}{\\sin A}=\\frac{b}{\\sin B}=\\frac{c}{\\sin C}=2R$",
      teachingCue: "引导学生总结选择口诀：有两角/外接圆用正弦；有两边夹角或三边用余弦。",
      searchTag: "解三角形",
      searchKeywords: ["正弦定理", "余弦定理", "三角形面积"],
      examples: [],
      children: [
        {
          id: "sc-concept",
          label: "正弦定理及边角互化",
          kind: "concept",
          summary: "遇到齐次边角混合式时，直接 $a=2R\\sin A$ 或 $\\sin A=\\frac{a}{2R}$ 统化为边或角。",
          formula: "$a:b:c = \\sin A:\\sin B:\\sin C$",
          examples: [
            {
              id: "sc-ex-1",
              title: "边角互化判定形状",
              stem: "在 $\\triangle ABC$ 中，若 $a\\cos B = b\\cos A$，判定三角形形状。",
              answer: "等腰三角形（$a=b$）",
              usageTip: "等式两边每项对边都是一次齐次，直接把边 $a,b$ 换成 $\\sin A,\\sin B$，立刻拼出 $\\sin(A-B)=0$！",
              analysis: "化角得 $\\sin A\\cos B-\\cos A\\sin B=\\sin(A-B)=0$，由 $A,B\\in(0,\\pi)$ 得 $A=B$。",
            },
          ],
        },
        {
          id: "sc-property",
          label: "余弦定理与面积公式",
          kind: "property",
          summary: "求角用推论，求边和范围常配基本不等式 $b^2+c^2\\ge 2bc$。",
          formula: "$a^2=b^2+c^2-2bc\\cos A$",
          examples: [
            {
              id: "sc-ex-2",
              title: "余弦定理 + 基本不等式",
              stem: "在 $\\triangle ABC$ 中，$A=60^\\circ$，$a=2$，求 $\\triangle ABC$ 面积的最大值。",
              answer: "$\\sqrt{3}$",
              usageTip: "题型铁律：已知“一对（$a,A$）”，写余弦定理放缩 $b^2+c^2\\ge 2bc$ 秒出 $bc$ 上限，再代 $S=\\frac{1}{2}bc\\sin A$！",
              analysis: "$4=b^2+c^2-bc\\ge 2bc-bc=bc$，当且仅当 $b=c=2$ 时取等，故 $S_{\\max}=\\frac{1}{2}\\cdot 4\\cdot\\frac{\\sqrt{3}}{2}=\\sqrt{3}$。",
            },
          ],
        },
        {
          id: "sc-pitfall",
          label: "易错警示：大边对大角与多解",
          kind: "pitfall",
          summary: "已知“两边及其中一边的对角（SSA）”用正弦定理求角时，可能出现两解或无解，务必验算 $A+B<\\pi$！",
          examples: [
            {
              id: "sc-ex-3",
              title: "SSA 两解检验",
              stem: "在 $\\triangle ABC$ 中，$a=2$，$b=2\\sqrt{2}$，$A=30^\\circ$，求角 $B$。",
              answer: "$45^\\circ$ 或 $135^\\circ$",
              usageTip: "因为 $b>a$ 所以 $B>A=30^\\circ$，锐角 $45^\\circ$ 和钝角 $135^\\circ$ 与 $30^\\circ$ 相加都小于 $180^\\circ$，两解全合法！",
              analysis: "$\\sin B=\\dfrac{b\\sin A}{a}=\\dfrac{\\sqrt{2}}{2}$，经检验 $30^\\circ+135^\\circ=165^\\circ<180^\\circ$，故两解。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "solid-parallel-perp",
    title: "空间直线与平面的平行和垂直",
    chapter: "必修第二册 · 第 8 章",
    subtitle: "一棵树看透立体几何证明：线线 ↔ 线面 ↔ 面面相互转化",
    grade: "高一",
    accent: "#d97706",
    mathLabModule: "solid3d",
    mathLabPreset: "prism",
    source: "builtin",
    root: {
      id: "sp-root",
      label: "空间平行与垂直关系",
      kind: "root",
      summary: "立体几何证明的本质是降维与升维：线线、线面、面面三层逻辑三角互推。",
      formula: "线线 $\\rightleftharpoons$ 线面 $\\rightleftharpoons$ 面面",
      teachingCue: "在黑板上画两座立交桥：左桥「平行」，右桥「垂直」，强调每一步转化都要写全条件！",
      searchTag: "立体几何",
      searchKeywords: ["线面平行", "线面垂直", "二面角"],
      examples: [],
      children: [
        {
          id: "sp-concept",
          label: "平行转化链",
          kind: "concept",
          summary: "线面平行判定：“面外一线平行面内一线”；常见辅助线来源：中位线、平行四边形对边。",
          formula: "$a\\not\\subset\\alpha,\\; b\\subset\\alpha,\\; a\\parallel b \\Rightarrow a\\parallel\\alpha$",
          examples: [
            {
              id: "sp-ex-1",
              title: "构造平行四边形证线面平行",
              stem: "在直三棱柱 $ABC\\text{-}A_1B_1C_1$ 中，$D$ 为 $BC$ 中点，证：$A_1B\\parallel$ 平面 $AC_1D$。",
              answer: "连接 $A_1C$ 交 $AC_1$ 于 $O$，连 $OD$ 即可",
              usageTip: "看到“中点 $D$”立刻在对面找另一个中点 $O$（矩形对角线交点），用中位线凑出 $OD\\parallel A_1B$！",
              analysis: "因 $O,D$ 分别为 $A_1C,BC$ 中点，故 $OD\\parallel A_1B$。又 $OD\\subset$ 平面 $AC_1D$，$A_1B\\not\\subset$ 平面 $AC_1D$，证毕。",
            },
          ],
        },
        {
          id: "sp-property",
          label: "垂直转化链",
          kind: "property",
          summary: "线面垂直判定必须垂直于平面内“两条相交直线”；常用来“一箭双雕”证另一条线线垂直。",
          formula: "$l\\perp a,\\; l\\perp b,\\; a\\cap b=P \\Rightarrow l\\perp\\alpha$",
          examples: [
            {
              id: "sp-ex-2",
              title: "先线面垂直再得线线垂直",
              stem: "四棱锥 $P\\text{-}ABCD$ 中，$PA\\perp$ 底面 $ABCD$，底面为正方形，证：$BD\\perp PC$。",
              answer: "先证 $BD\\perp$ 平面 $PAC$，再推 $BD\\perp PC$",
              usageTip: "想证两条异面直线垂直？别直接算角度！把其中一条塞进一个平面，证另一条垂直于整个平面！",
              analysis: "由 $PA\\perp BD$ 且正方形 $AC\\perp BD$，$PA\\cap AC=A$，得 $BD\\perp$ 平面 $PAC$；而 $PC\\subset$ 平面 $PAC$，故 $BD\\perp PC$。",
            },
          ],
        },
        {
          id: "sp-pitfall",
          label: "易错警示：漏写关键条件",
          kind: "pitfall",
          summary: "大题最易扣分的 3 个字/短语：“面外”($a\\not\\subset\\alpha$)、“相交”($a\\cap b=P$)、“交线”。",
          examples: [
            {
              id: "sp-ex-3",
              title: "判分扣分点速查",
              stem: "若 $a\\parallel b$ 且 $b\\subset\\alpha$，能否直接推出 $a\\parallel\\alpha$？",
              answer: "不能，可能 $a\\subset\\alpha$",
              usageTip: "写判定定理时养成肌肉记忆：三个条件一行排齐，少一个就扣步骤分。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "seq-arith-geo",
    title: "等差与等比数列",
    chapter: "选择性必修二 · 第 4 章",
    subtitle: "用类比法学两大家族：加减变乘除，通项与求和对称美",
    grade: "高二",
    accent: "#8b5cf6",
    source: "builtin",
    root: {
      id: "seq-root",
      label: "等差与等比数列",
      kind: "root",
      summary: "把离散的数列看作定义域为 $\\mathbf{N}^*$ 的特殊函数，抓牢“基本量法（$a_1,d/q$）”与“下标和性质”。",
      formula: "$a_n = S_n - S_{n-1}\\;(n\\ge 2)$",
      teachingCue: "建议在黑板画两列对比表，所有等差公式把“$+$ 换成 $\\times$、$\\times$ 换成乘方”即得等比。",
      searchTag: "数列",
      searchKeywords: ["等差数列", "等比数列", "前n项和"],
      examples: [],
      children: [
        {
          id: "seq-concept",
          label: "通项公式对比",
          kind: "concept",
          summary: "等差是一次函数型 $a_n=a_1+(n-1)d$；等比是指数型 $a_n=a_1q^{n-1}$。",
          formula: "$a_n=a_m+(n-m)d \\quad|\\quad a_n=a_mq^{n-m}$",
          examples: [
            {
              id: "seq-ex-1",
              title: "下标和性质秒杀计算",
              stem: "等差数列 $\\{a_n\\}$ 中，$a_2+a_8=12$，求 $a_5$ 与 $S_9$。",
              answer: "$a_5=6$，$S_9=54$",
              usageTip: "看到下标相加相等 $2+8=5+5$ 立刻用 $a_m+a_n=a_p+a_q$，配中间项公式 $S_{2k-1}=(2k-1)a_k$！",
              analysis: "由 $a_2+a_8=2a_5=12$ 得 $a_5=6$；故 $S_9=\\frac{9(a_1+a_9)}{2}=9a_5=54$。",
            },
          ],
        },
        {
          id: "seq-property",
          label: "前 n 项和公式",
          kind: "property",
          summary: "等差用倒序相加法（无常数项的二次函数）；等比用错位相减法，切记先讨论 $q=1$！",
          formula: "$S_n=\\frac{n(a_1+a_n)}{2} \\quad|\\quad S_n=\\frac{a_1(1-q^n)}{1-q}\\;(q\\ne 1)$",
          examples: [],
        },
        {
          id: "seq-pitfall",
          label: "易错警示：q=1 与 n=1",
          kind: "pitfall",
          summary: "等比求和忘讨论 $q=1$，以及由 $S_n$ 求 $a_n$ 忘验证 $n=1$ 是否满足通项，是数列两大高频失分点。",
          examples: [
            {
              id: "seq-ex-2",
              title: "由 Sn 求 an 必验 n=1",
              stem: "已知数列前 $n$ 项和 $S_n=n^2+1$，求通项公式 $a_n$。",
              answer: "$a_n=\\begin{cases} 2, & n=1 \\\\ 2n-1, & n\\ge 2 \\end{cases}$",
              usageTip: "只要 $S_n$ 后面挂着常数项 $+1$，第一项 $a_1=S_1$ 几乎一定不满足 $n\\ge 2$ 算出的公式，必须写成分段！",
              analysis: "$n=1$ 时 $a_1=S_1=2$；$n\\ge 2$ 时 $a_n=S_n-S_{n-1}=2n-1$，代入 $n=1$ 得 $1\\ne 2$，故分段。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "ellipse-standard",
    title: "椭圆及其标准方程",
    chapter: "选择性必修一 · 第 3 章",
    subtitle: "从“一根绳子两个钉子”出发，建立几何定义到坐标方程的桥梁",
    grade: "高二",
    accent: "#e11d64",
    mathLabModule: "conic",
    mathLabPreset: "ellipse",
    source: "builtin",
    root: {
      id: "ell-root",
      label: "椭圆及其标准方程",
      kind: "root",
      summary: "平面内到两定点距离之和为常数（大于焦距）的点的轨迹，用“坐标法”翻译成简洁二元二次方程。",
      formula: "$\\frac{x^2}{a^2}+\\frac{y^2}{b^2}=1\\;(a>b>0)$",
      teachingCue: "搭配「动态画板 → 圆锥曲线」拖动动点 $P$，让学生亲眼看见 $|PF_1|+|PF_2|$ 之和保持不变。",
      searchTag: "椭圆",
      searchKeywords: ["椭圆", "离心率", "焦点三角形"],
      examples: [],
      children: [
        {
          id: "ell-concept",
          label: "第一定义与三量关系",
          kind: "concept",
          summary: "椭圆中 $a$ 是绝对老大！$a^2=b^2+c^2$，离心率 $e=\\frac{c}{a}\\in(0,1)$ 越小越圆。",
          formula: "$|PF_1|+|PF_2|=2a,\\; a^2=b^2+c^2$",
          examples: [
            {
              id: "ell-ex-1",
              title: "定义转化求焦点距离",
              stem: "椭圆 $\\dfrac{x^2}{25}+\\dfrac{y^2}{9}=1$ 上一点 $P$ 到左焦点 $F_1$ 距离为 $3$，求 $|PF_2|$。",
              answer: "$7$",
              usageTip: "看到“椭圆上一点到焦点的距离”，第一反应永远是回归定义 $|PF_1|+|PF_2|=2a$，别去设坐标硬算！",
              analysis: "由 $a^2=25$ 得 $a=5$，$2a=10$，故 $|PF_2|=10-3=7$。",
            },
          ],
        },
        {
          id: "ell-method",
          label: "焦点三角形套路",
          kind: "method",
          summary: "周长恒为 $2a+2c$；配余弦定理或面积公式 $S=b^2\\tan\\frac{\\theta}{2}$（其中 $\\theta=\\angle F_1PF_2$）。",
          formula: "$S_{\\triangle PF_1F_2}=b^2\\tan\\frac{\\theta}{2}$",
          examples: [
            {
              id: "ell-ex-2",
              title: "焦点三角形直角面积",
              stem: "已知椭圆 $\\dfrac{x^2}{16}+\\dfrac{y^2}{7}=1$ 上一点 $P$ 满足 $PF_1\\perp PF_2$，求 $\\triangle PF_1F_2$ 面积。",
              answer: "$7$",
              usageTip: "直接套二级结论 $S=b^2\\tan 45^\\circ = b^2=7$，省去一整页联立平方！",
              analysis: "也可由 $(r_1+r_2)^2-(r_1^2+r_2^2)=2r_1r_2=4a^2-4c^2=4b^2$ 得 $S=\\frac{1}{2}r_1r_2=b^2=7$。",
            },
          ],
        },
        {
          id: "ell-pitfall",
          label: "易错警示：焦点位置与定义域",
          kind: "pitfall",
          summary: "看标准方程哪个分母大，焦点就在哪条轴上！不要忘了常数必须严格大于 $2c$（等于时退化为线段）。",
          examples: [
            {
              id: "ell-ex-3",
              title: "方程表椭圆的充要条件",
              stem: "若方程 $\\dfrac{x^2}{m-1}+\\dfrac{y^2}{5-m}=1$ 表示椭圆，求 $m$ 的范围。",
              answer: "$(1,3)\\cup(3,5)$",
              usageTip: "不仅要两个分母都 $>0$，还必须扣掉“分母相等变圆”的那个点 $m=3$！",
              analysis: "解 $m-1>0$、$5-m>0$ 且 $m-1\\ne 5-m$，得 $1<m<5$ 且 $m\\ne 3$。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "deriv-mono-extrema",
    title: "导数与函数的单调性、极值",
    chapter: "选择性必修二 · 第 5 章",
    subtitle: "高中数学降维神技：切线斜率正负号直接统治函数升降",
    grade: "高二",
    accent: "#2563eb",
    mathLabModule: "function",
    source: "builtin",
    root: {
      id: "dm-root",
      label: "导数与单调性、极值",
      kind: "root",
      summary: "导函数的正负号决定原函数的单调增减；导数变号零点对应函数的极大值点或极小值点。",
      formula: "$f'(x)>0 \\Rightarrow f(x)\\uparrow$",
      teachingCue: "用“过山车”直观比喻：上坡 $f'>0$、山顶 $f'$ 由正变负（极大值）、下坡 $f'<0$。",
      searchTag: "导数",
      searchKeywords: ["导数", "极值", "单调区间", "切线"],
      examples: [],
      children: [
        {
          id: "dm-prereq",
          label: "求导法则基本功",
          kind: "prereq",
          summary: "熟背常见函数导数表与四则/复合求导法则，注意“定义域优先”永远排第 0 步！",
          formula: "$(e^x)'=e^x,\\; (\\ln x)'=\\frac{1}{x}$",
          examples: [],
        },
        {
          id: "dm-method",
          label: "标准列表法求单调与极值",
          kind: "method",
          summary: "一求定义域 → 二求 $f'(x)$ → 三解 $f'(x)=0$ → 四列表判正负 → 五写区间与极值。",
          examples: [
            {
              id: "dm-ex-1",
              title: "经典对数函数极值模板",
              stem: "求函数 $f(x)=x-\\ln x$ 的单调区间与极小值。",
              answer: "减区间 $(0,1)$，增区间 $(1,+\\infty)$；极小值 $1$",
              usageTip: "通分整理成 $\\frac{x-1}{x}$ 后分子分母一眼判号，永远不要漏写定义域 $x>0$！",
              analysis: "定义域 $(0,+\\infty)$，$f'(x)=1-\\frac{1}{x}=\\frac{x-1}{x}$。$x\\in(0,1)$ 时 $f'<0$；$x\\in(1,+\\infty)$ 时 $f'>0$，故在 $x=1$ 处取极小值 $f(1)=1$。",
            },
          ],
        },
        {
          id: "dm-pitfall",
          label: "易错警示：驻点不一定是极值点",
          kind: "pitfall",
          summary: "$f'(x_0)=0$ 只是可导函数取极值的必要条件，必须检查 $x_0$ 左右两侧导数是否**变号**！",
          formula: "例：$f(x)=x^3,\\; f'(0)=0$ 非极值",
          examples: [
            {
              id: "dm-ex-2",
              title: "导数零点不变号陷阱",
              stem: "已知 $f(x)=x^3$，判断 $x=0$ 是否为极值点。",
              answer: "不是极值点",
              usageTip: "$f'(x)=3x^2\\ge 0$ 在 $x=0$ 两侧都为正，只是水平拐一下继续往上冲！",
              analysis: "因 $x=0$ 左右两侧导数同正，函数单调递增，无极值。",
            },
          ],
        },
      ],
    },
  },
  {
    id: "prob-conditional",
    title: "条件概率与全概率公式",
    chapter: "选择性必修三 · 第 7 章",
    subtitle: "用“缩小样本空间”和“树状图路径乘法”秒破概率大题",
    grade: "高二",
    accent: "#ca8a04",
    mathLabModule: "prob_stats",
    mathLabPreset: "normal",
    source: "builtin",
    root: {
      id: "pc-root",
      label: "条件概率与全概率公式",
      kind: "root",
      summary: "新信息改变旧概率：已知事件 $A$ 发生，样本空间瞬间从 $\\Omega$ 收缩到 $A$。",
      formula: "$P(B\\mid A)=\\frac{P(AB)}{P(A)}$",
      teachingCue: "画出分叉树状图：第一层“找原因（完备事件组）”，第二层“看结果”，沿路相乘、终点相加。",
      searchTag: "统计与概率",
      searchKeywords: ["条件概率", "全概率", "贝叶斯"],
      examples: [],
      children: [
        {
          id: "pc-concept",
          label: "缩小样本空间直观",
          kind: "concept",
          summary: "古典概型下计算条件概率最快的法宝：直接数“既 $A$ 又 $B$ 的个数”除以“$A$ 的个数”。",
          formula: "$P(B\\mid A)=\\frac{n(AB)}{n(A)}$",
          examples: [
            {
              id: "pc-ex-1",
              title: "摸球缩空间速算",
              stem: "袋中有 3 红 2 白球，不放回摸两次。已知第一次摸到红球，求第二次也摸到红球的概率。",
              answer: "$\\dfrac{1}{2}$",
              usageTip: "不用套复杂公式！既然已知第一次摸走 1 红，袋里直接剩“2 红 2 白”，二次摸红概率一眼看出 $\\frac{2}{4}=\\frac{1}{2}$！",
            },
          ],
        },
        {
          id: "pc-property",
          label: "全概率公式（由因导果）",
          kind: "property",
          summary: "当结果事件 $B$ 可通过多个互斥原因 $A_1,\\dots,A_n$ 发生时，把各条分支概率全加起来。",
          formula: "$P(B)=\\sum_{i=1}^n P(A_i)P(B\\mid A_i)$",
          examples: [
            {
              id: "pc-ex-2",
              title: "双车间次品率经典例题",
              stem: "甲车间占总产量 $60\\%$、次品率 $2\\%$；乙车间占 $40\\%$、次品率 $5\\%$。随机抽一件，求抽到次品的概率。",
              answer: "$0.032$（$3.2\\%$）",
              usageTip: "画两根树枝：甲枝 $0.6\\times 0.02=0.012$，乙枝 $0.4\\times 0.05=0.020$，相加立刻得答案！",
              analysis: "$P(B)=0.6\\times 0.02+0.4\\times 0.05=0.012+0.02=0.032$。",
            },
          ],
        },
        {
          id: "pc-pitfall",
          label: "易错警示：别混 $P(B\\mid A)$ 与 $P(AB)$",
          kind: "pitfall",
          summary: "题干含“在……条件下 / 已知……”是 $P(B\\mid A)$；含“……且……”是 $P(AB)$。",
          examples: [],
        },
      ],
    },
  },
];

const LESSON_ORDER: readonly string[] = [
  // 必修第一册 (6)
  "set-logic",
  "quadratic-ineq",
  "func-monotonicity",
  "func-parity",
  "exp-log",
  "trig-graph",
  // 必修第二册 (6)
  "plane-vector",
  "sine-cosine",
  "complex-number",
  "solid-parallel-perp",
  "stats-sample",
  "prob-classical",
  // 选择性必修一 (4)
  "space-vector",
  "line-circle",
  "ellipse-standard",
  "hyperbola-parabola",
  // 选择性必修二 (2)
  "seq-arith-geo",
  "deriv-mono-extrema",
  // 选择性必修三 (4)
  "counting-binomial",
  "prob-conditional",
  "random-var-dist",
  "paired-stats",
];

const lessonById = new Map<string, LessonMindmap>(
  [...CORE_BUILTIN_LESSONS, ...EXTRA_BUILTIN_LESSONS].map((lesson) => [lesson.id, lesson]),
);

/**
 * 22 节人教A版高中数学全册内置新课目录（按册别与章节顺序排列，覆盖全部 18 章）。
 */
export const BUILTIN_LESSON_MINDMAPS: LessonMindmap[] = LESSON_ORDER
  .map((id) => lessonById.get(id))
  .filter((lesson): lesson is LessonMindmap => Boolean(lesson));

export { MIDDLE_BUILTIN_LESSONS };

/**
 * 按当前学段返回内置新课目录；小学/大学暂无内置目录时返回空数组（仍支持 AI 生成）。
 */
export function getBuiltinLessonsForStage(stage: EducationStage): LessonMindmap[] {
  if (stage === "middle") return MIDDLE_BUILTIN_LESSONS;
  if (stage === "high") return BUILTIN_LESSON_MINDMAPS;
  return [];
}
