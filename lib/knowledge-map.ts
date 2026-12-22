/**
 * 高中数学「知识星图」纯算法与星域拓扑引擎。
 *
 * 将题库中的真实知识点、题量、错题量、变式量、共现关系映射为一张
 * 可缩放拖拽、按题量发光的星图坐标与星轨网络。纯函数，可直接单元测试。
 */
import type { EducationStage } from "./education-taxonomy.ts";
import type { QuestionDifficulty } from "./types.ts";

export type StarSampleQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  difficulty: QuestionDifficulty | null;
  markedWrong: boolean;
  documentName: string;
};

export type TagStarStats = {
  name: string;
  totalCount: number;
  wrongCount: number;
  variationCount: number;
  hardCount: number;
  recentCount: number;
  sampleQuestions: StarSampleQuestion[];
};

export type TagCoOccurrence = {
  a: string;
  b: string;
  count: number;
};

export type ConstellationDef = {
  id: string;
  label: string;
  subtitle: string;
  color: string;
  glow: string;
  center: [number, number];
  keywords: RegExp;
  stars: Array<{ name: string; dx: number; dy: number; aliases?: string[] }>;
  links: Array<[string, string]>;
};

export const HIGH_SCHOOL_MATH_CONSTELLATIONS: ConstellationDef[] = [
  {
    id: "functions",
    label: "函数与导数星域",
    subtitle: "压轴核心 · 单调极值与同构放缩",
    color: "#58b8ff",
    glow: "rgba(88, 184, 255, 0.55)",
    center: [-340, -170],
    keywords: /集合|逻辑|函数|指|对数|导数|极值|零点|单调|放缩|同构|不等式|最值/,
    stars: [
      { name: "集合与逻辑", dx: -135, dy: -75 },
      { name: "函数性质", dx: -15, dy: -90, aliases: ["函数"] },
      { name: "指数对数", dx: 115, dy: -55 },
      { name: "不等式与最值", dx: -105, dy: 55, aliases: ["方程与不等式"] },
      { name: "导数", dx: 45, dy: 45 },
      { name: "函数与方程", dx: 155, dy: 65 },
    ],
    links: [
      ["集合与逻辑", "函数性质"],
      ["函数性质", "指数对数"],
      ["函数性质", "导数"],
      ["指数对数", "导数"],
      ["不等式与最值", "导数"],
      ["导数", "函数与方程"],
    ],
  },
  {
    id: "trig_vector",
    label: "三角与向量星域",
    subtitle: "数形桥梁 · 单位圆、解三角形与复数",
    color: "#38d9a9",
    glow: "rgba(56, 217, 169, 0.52)",
    center: [340, -180],
    keywords: /三角|正弦|余弦|向量|复数|极化|阿氏圆/,
    stars: [
      { name: "三角函数", dx: -105, dy: -65 },
      { name: "解三角形", dx: 45, dy: -90 },
      { name: "平面向量", dx: -55, dy: 55 },
      { name: "复数", dx: 110, dy: 45 },
    ],
    links: [
      ["三角函数", "解三角形"],
      ["三角函数", "平面向量"],
      ["解三角形", "平面向量"],
      ["平面向量", "复数"],
    ],
  },
  {
    id: "sequence",
    label: "数列与代数星域",
    subtitle: "递推构造 · 裂项错位与归纳",
    color: "#a78bfa",
    glow: "rgba(167, 139, 250, 0.52)",
    center: [-390, 165],
    keywords: /数列|等差|等比|递推|数与式|归纳|求和/,
    stars: [
      { name: "数与式", dx: -105, dy: -55 },
      { name: "数列", dx: 25, dy: -20 },
      { name: "数列求和与放缩", dx: 120, dy: 60 },
      { name: "递推与归纳", dx: -65, dy: 75 },
    ],
    links: [
      ["数与式", "数列"],
      ["数列", "数列求和与放缩"],
      ["数列", "递推与归纳"],
    ],
  },
  {
    id: "solid",
    label: "立体几何星域",
    subtitle: "三维空间 · 外接球、截面与建系",
    color: "#ffad5c",
    glow: "rgba(255, 173, 92, 0.52)",
    center: [0, 30],
    keywords: /立体|空间|外接球|内切球|二面角|线面|棱锥|棱柱|正方体|几何/,
    stars: [
      { name: "立体几何", dx: 0, dy: -45, aliases: ["几何"] },
      { name: "空间向量", dx: -95, dy: 65 },
      { name: "外接球与截面", dx: 100, dy: 55 },
    ],
    links: [
      ["立体几何", "空间向量"],
      ["立体几何", "外接球与截面"],
    ],
  },
  {
    id: "analytic",
    label: "解析几何星域",
    subtitle: "硬解功夫 · 圆锥曲线与隐圆轨迹",
    color: "#ff6b9d",
    glow: "rgba(255, 107, 157, 0.54)",
    center: [370, 155],
    keywords: /解析|直线|圆|椭圆|双曲线|抛物线|圆锥曲线|离心率|定点|定值/,
    stars: [
      { name: "直线与圆", dx: -120, dy: -55 },
      { name: "解析几何", dx: 15, dy: -35 },
      { name: "椭圆", dx: -95, dy: 65 },
      { name: "双曲线", dx: 35, dy: 85 },
      { name: "抛物线", dx: 135, dy: 20 },
    ],
    links: [
      ["直线与圆", "解析几何"],
      ["解析几何", "椭圆"],
      ["解析几何", "双曲线"],
      ["解析几何", "抛物线"],
      ["椭圆", "双曲线"],
    ],
  },
  {
    id: "probability",
    label: "概率与统计星域",
    subtitle: "应用建模 · 计数、分布与决策",
    color: "#f7cf52",
    glow: "rgba(247, 207, 82, 0.52)",
    center: [10, -255],
    keywords: /概率|统计|计数|排列|组合|二项式|正态|随机变量|回归|独立性|分布/,
    stars: [
      { name: "计数原理", dx: -115, dy: -20 },
      { name: "概率统计", dx: 10, dy: -40, aliases: ["统计与概率"] },
      { name: "随机变量与分布", dx: 125, dy: 5 },
      { name: "统计与回归", dx: 15, dy: 55 },
    ],
    links: [
      ["计数原理", "概率统计"],
      ["概率统计", "随机变量与分布"],
      ["概率统计", "统计与回归"],
    ],
  },
];

const EXTRA_CONSTELLATION: Omit<ConstellationDef, "stars" | "links" | "keywords"> = {
  id: "custom",
  label: "拓展与校本星域",
  subtitle: "题库自定义与综合专题标签",
  color: "#7dd3fc",
  glow: "rgba(125, 211, 252, 0.48)",
  center: [-10, 290],
};

export type StarNode = {
  id: string;
  name: string;
  constellationId: string;
  constellationLabel: string;
  color: string;
  glow: string;
  x: number;
  y: number;
  radius: number;
  /** 0.18 (unlit) to 1.0 (supernova bright) */
  brightness: number;
  tier: "unlit" | "dim" | "bright" | "supernova";
  totalCount: number;
  wrongCount: number;
  variationCount: number;
  hardCount: number;
  recentCount: number;
  /** 0 to 1 intensity of warm rose wrong-question halo */
  wrongAlert: number;
  isCore: boolean;
  sampleQuestions: StarSampleQuestion[];
};

export type StarEdge = {
  from: string;
  to: string;
  kind: "curriculum" | "cooccurrence";
  weight: number;
};

export type ConstellationSummary = {
  id: string;
  label: string;
  subtitle: string;
  color: string;
  glow: string;
  center: [number, number];
  starCount: number;
  litCount: number;
  totalQuestions: number;
  totalWrong: number;
};

export type KnowledgeStarMapData = {
  subject: string;
  stage: EducationStage;
  stars: StarNode[];
  edges: StarEdge[];
  constellations: ConstellationSummary[];
  summary: {
    totalStars: number;
    litStars: number;
    totalTaggedQuestions: number;
    totalWrongTagged: number;
    brightestStar: string | null;
    mostWrongStar: string | null;
  };
};

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function computeStarBrightness(totalCount: number, maxCount: number): {
  brightness: number;
  radius: number;
  tier: StarNode["tier"];
} {
  if (totalCount <= 0) {
    return { brightness: 0.2, radius: 6.5, tier: "unlit" };
  }
  const denom = Math.log1p(Math.max(1, maxCount));
  const norm = Math.min(1, Math.log1p(totalCount) / denom);
  const brightness = Number((0.36 + norm * 0.64).toFixed(3));
  const radius = Number((8.5 + norm * 16.5).toFixed(2));
  const tier: StarNode["tier"] = norm >= 0.72 ? "supernova" : norm >= 0.35 ? "bright" : "dim";
  return { brightness, radius, tier };
}

export function buildKnowledgeStarMap(input: {
  subject: string;
  stage: EducationStage;
  tags: TagStarStats[];
  coOccurrences: TagCoOccurrence[];
}): KnowledgeStarMapData {
  const isHighMath = input.subject === "数学" && input.stage === "high";
  const tagMap = new Map<string, TagStarStats>();
  for (const t of input.tags) {
    if (!t.name.trim()) continue;
    // Skip meta curriculum tags like 课程标准·高中 / 地区·... / 教材·...
    if (/^(课程标准|地区|教材)·/.test(t.name.trim())) continue;
    tagMap.set(t.name.trim(), t);
  }

  const maxCount = Math.max(1, ...Array.from(tagMap.values()).map((t) => t.totalCount));
  const starByName = new Map<string, StarNode>();
  const edges: StarEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (from: string, to: string, kind: StarEdge["kind"], weight: number) => {
    if (from === to) return;
    const key = from < to ? `${from}::${to}::${kind}` : `${to}::${from}::${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, kind, weight });
  };

  const consumed = new Set<string>();

  if (isHighMath) {
    for (const c of HIGH_SCHOOL_MATH_CONSTELLATIONS) {
      for (const def of c.stars) {
        // Merge direct tag stats + optional alias stats if alias isn't itself a core star
        let stats = tagMap.get(def.name);
        if (stats) consumed.add(def.name);
        if (!stats && def.aliases) {
          for (const alias of def.aliases) {
            const alt = tagMap.get(alias);
            if (alt) {
              stats = alt;
              consumed.add(alias);
              break;
            }
          }
        }
        const totalCount = stats?.totalCount ?? 0;
        const wrongCount = stats?.wrongCount ?? 0;
        const variationCount = stats?.variationCount ?? 0;
        const hardCount = stats?.hardCount ?? 0;
        const recentCount = stats?.recentCount ?? 0;
        const { brightness, radius, tier } = computeStarBrightness(totalCount, maxCount);
        const wrongAlert = wrongCount <= 0 ? 0 : Math.min(1, 0.35 + (wrongCount / Math.max(1, totalCount)) * 0.65);

        const starName = stats?.name ?? def.name;
        starByName.set(def.name, {
          id: def.name,
          name: starName,
          constellationId: c.id,
          constellationLabel: c.label,
          color: c.color,
          glow: c.glow,
          x: c.center[0] + def.dx,
          y: c.center[1] + def.dy,
          radius,
          brightness,
          tier,
          totalCount,
          wrongCount,
          variationCount,
          hardCount,
          recentCount,
          wrongAlert: Number(wrongAlert.toFixed(3)),
          isCore: true,
          sampleQuestions: stats?.sampleQuestions ?? [],
        });
      }

      for (const [a, b] of c.links) {
        if (starByName.has(a) && starByName.has(b)) {
          addEdge(a, b, "curriculum", 1);
        }
      }
    }

    // Cross-constellation flagship bridges
    const bridges: Array<[string, string]> = [
      ["函数性质", "三角函数"],
      ["平面向量", "解析几何"],
      ["空间向量", "平面向量"],
      ["导数", "数列求和与放缩"],
      ["计数原理", "数列"],
    ];
    for (const [a, b] of bridges) {
      if (starByName.has(a) && starByName.has(b)) {
        addEdge(a, b, "curriculum", 0.7);
      }
    }
  }

  // Place all remaining real bank tags (custom high-school math tags, OR all tags for other subjects/stages)
  const remaining = Array.from(tagMap.values())
    .filter((t) => !consumed.has(t.name))
    .sort((a, b) => b.totalCount - a.totalCount || a.name.localeCompare(b.name, "zh-CN"));

  const clusterOffsets = new Map<string, number>();

  remaining.forEach((stats, idx) => {
    const targetCluster = isHighMath
      ? HIGH_SCHOOL_MATH_CONSTELLATIONS.find((c) => c.keywords.test(stats.name))
      : undefined;

    let constellationId: string;
    let constellationLabel: string;
    let color: string;
    let glow: string;
    let x: number;
    let y: number;

    if (isHighMath && targetCluster) {
      const n = clusterOffsets.get(targetCluster.id) ?? 0;
      clusterOffsets.set(targetCluster.id, n + 1);
      const angle = ((n * 137.5 + (deterministicHash(stats.name) % 36)) * Math.PI) / 180;
      const dist = 165 + Math.floor(n / 5) * 48;
      x = Math.round(targetCluster.center[0] + Math.cos(angle) * dist);
      y = Math.round(targetCluster.center[1] + Math.sin(angle) * dist * 0.78);
      constellationId = targetCluster.id;
      constellationLabel = targetCluster.label;
      color = targetCluster.color;
      glow = targetCluster.glow;
    } else if (isHighMath) {
      const n = clusterOffsets.get("custom") ?? 0;
      clusterOffsets.set("custom", n + 1);
      const col = (n % 6) - 2.5;
      const row = Math.floor(n / 6);
      const jitter = ((deterministicHash(stats.name) % 19) - 9);
      x = Math.round(EXTRA_CONSTELLATION.center[0] + col * 92 + jitter);
      y = Math.round(EXTRA_CONSTELLATION.center[1] + row * 68 + (n % 2 === 0 ? -12 : 14));
      constellationId = EXTRA_CONSTELLATION.id;
      constellationLabel = EXTRA_CONSTELLATION.label;
      color = EXTRA_CONSTELLATION.color;
      glow = EXTRA_CONSTELLATION.glow;
    } else {
      // General galaxy layout for non-high-math scopes (Fibonacci golden-angle spiral)
      const palette = HIGH_SCHOOL_MATH_CONSTELLATIONS;
      const bucket = palette[idx % palette.length];
      const angle = idx * 2.399963229728653; // golden angle
      const dist = 75 + Math.sqrt(idx + 1) * 78;
      x = Math.round(Math.cos(angle) * dist * 1.25);
      y = Math.round(Math.sin(angle) * dist * 0.85);
      constellationId = bucket.id;
      constellationLabel = `${input.subject}星域`;
      color = bucket.color;
      glow = bucket.glow;
    }

    const { brightness, radius, tier } = computeStarBrightness(stats.totalCount, maxCount);
    const wrongAlert = stats.wrongCount <= 0
      ? 0
      : Math.min(1, 0.35 + (stats.wrongCount / Math.max(1, stats.totalCount)) * 0.65);

    starByName.set(stats.name, {
      id: stats.name,
      name: stats.name,
      constellationId,
      constellationLabel,
      color,
      glow,
      x,
      y,
      radius,
      brightness,
      tier,
      totalCount: stats.totalCount,
      wrongCount: stats.wrongCount,
      variationCount: stats.variationCount,
      hardCount: stats.hardCount,
      recentCount: stats.recentCount,
      wrongAlert: Number(wrongAlert.toFixed(3)),
      isCore: false,
      sampleQuestions: stats.sampleQuestions,
    });
  });

  // Build reverse lookup from actual display name -> star id
  const idByTagName = new Map<string, string>();
  for (const star of starByName.values()) {
    idByTagName.set(star.id, star.id);
    idByTagName.set(star.name, star.id);
  }

  // Add real bank co-occurrence edges
  for (const pair of input.coOccurrences) {
    if (pair.count <= 0) continue;
    const fromId = idByTagName.get(pair.a);
    const toId = idByTagName.get(pair.b);
    if (fromId && toId && fromId !== toId) {
      addEdge(fromId, toId, "cooccurrence", pair.count);
    }
  }

  const stars = Array.from(starByName.values());

  // Constellation summaries
  const constMap = new Map<string, ConstellationSummary>();
  if (isHighMath) {
    for (const c of HIGH_SCHOOL_MATH_CONSTELLATIONS) {
      constMap.set(c.id, {
        id: c.id,
        label: c.label,
        subtitle: c.subtitle,
        color: c.color,
        glow: c.glow,
        center: c.center,
        starCount: 0,
        litCount: 0,
        totalQuestions: 0,
        totalWrong: 0,
      });
    }
  }
  for (const star of stars) {
    let summary = constMap.get(star.constellationId);
    if (!summary) {
      summary = {
        id: star.constellationId,
        label: star.constellationLabel,
        subtitle: star.constellationId === "custom" ? EXTRA_CONSTELLATION.subtitle : `${input.subject}知识点聚合`,
        color: star.color,
        glow: star.glow,
        center: star.constellationId === "custom" ? EXTRA_CONSTELLATION.center : [star.x, star.y],
        starCount: 0,
        litCount: 0,
        totalQuestions: 0,
        totalWrong: 0,
      };
      constMap.set(star.constellationId, summary);
    }
    summary.starCount += 1;
    if (star.totalCount > 0) summary.litCount += 1;
    summary.totalQuestions += star.totalCount;
    summary.totalWrong += star.wrongCount;
  }

  const litStars = stars.filter((s) => s.totalCount > 0);
  const brightest = [...litStars].sort((a, b) => b.totalCount - a.totalCount)[0] ?? null;
  const mostWrong = [...litStars].filter((s) => s.wrongCount > 0).sort((a, b) => b.wrongCount - a.wrongCount)[0] ?? null;

  return {
    subject: input.subject,
    stage: input.stage,
    stars,
    edges,
    constellations: Array.from(constMap.values()),
    summary: {
      totalStars: stars.length,
      litStars: litStars.length,
      totalTaggedQuestions: litStars.reduce((sum, s) => sum + s.totalCount, 0),
      totalWrongTagged: litStars.reduce((sum, s) => sum + s.wrongCount, 0),
      brightestStar: brightest?.name ?? null,
      mostWrongStar: mostWrong?.name ?? null,
    },
  };
}
