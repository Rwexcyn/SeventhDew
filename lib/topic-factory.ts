/**
 * 微专题讲义工厂（Gaokao Micro-Topic Handout Factory）纯逻辑与蓝图库。
 *
 * 将高考微专题（或题库任意知识点）自动编排为「母题 + 配套变式 + 思路拆解 + 易错提醒」，
 * 输出可直接喂给 buildPaperDocx（学生学案 & 教师讲义）和 buildPaperPptx（课堂课件）的结构化方案。
 */
import { defaultHandoutConfig, defaultPaperStyle, type PaperSettings } from "./paper-templates.ts";
import { splitAnalysisSteps } from "./presenter-steps.ts";
import type { QuestionWithSource } from "./types.ts";

export type MicroTopicBlueprint = {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  matchTags: string[];
  matchKeywords: string[];
  knowledgeSummary: string[];
  thinkingSteps: string[];
  pitfalls: string[];
};

export const GAOKAO_MICRO_TOPICS: MicroTopicBlueprint[] = [
  {
    id: "deriv-bound-iso",
    category: "函数与导数",
    title: "导数压轴：切线放缩与指对同构",
    subtitle: "高三二轮微专题 · 母题变式精讲",
    matchTags: ["导数", "指数对数", "函数性质", "不等式与最值"],
    matchKeywords: ["切线", "放缩", "同构", "e^x", "ln", "恒成立"],
    knowledgeSummary: [
      "1. 核心切线放缩：e^x ≥ x + 1（当且仅当 x=0 取等）；ln x ≤ x - 1（当且仅当 x=1 取等）。",
      "2. 进阶飘带放缩：当 x > 1 时，2(x-1)/(x+1) < ln x < (x-1)/√x。",
      "3. 指对同构三式：x·e^x = e^(x+ln x)；e^x / x = e^(x-ln x)；x·ln x = ln x · e^(ln x)。",
    ],
    thinkingSteps: [
      "第一步：观察式子是否同时出现 e^x 与 ln x（或 e^(ax) 与 x），优先尝试「跨界同构」构造单调函数 g(t)。",
      "第二步：若直接求导极值点不可解，优先尝试「切线放缩」把超越函数降维成一次/二次多项式。",
      "第三步：检验放缩后的取等条件是否一致，若不一致再考虑局部加强放缩或隐零点代换。",
    ],
    pitfalls: [
      "易错1：放缩方向写反或放缩过头（如用 e^x ≥ x+1 无法证出时需升级到 e^x ≥ x+1+x²/2）。",
      "易错2：利用同构 g(u) ≥ g(v) 脱壳时忘记先证单调性或漏掉定义域限制（x > 0）。",
      "易错3：含参分类讨论时漏掉临界端点 a = 0 或等号能否取到的单独验证。",
    ],
  },
  {
    id: "deriv-extreme-shift",
    category: "函数与导数",
    title: "导数极值点偏移与隐零点讨论",
    subtitle: "高三压轴突破 · 对称构造与对数均值",
    matchTags: ["导数", "函数与方程", "函数性质"],
    matchKeywords: ["极值点", "零点", "x_1", "x_2", "偏移", "导数"],
    knowledgeSummary: [
      "1. 对称构造法：欲证 x₁ + x₂ > 2x₀，构造 F(x) = f(x) - f(2x₀ - x) 判断单调性。",
      "2. 比值代换法：令 t = x₂ / x₁ > 1，将双变量消元为单变量 t 的一元不等式。",
      "3. 隐零点「设而不求」：设 f'(x₀)=0，用 x₀ 消去超越项（如 e^x₀ = 1/x₀）整体化简最值。",
    ],
    thinkingSteps: [
      "第一步：定极值点 x₀，并明确 x₁ < x₀ < x₂ 与函数在两侧的单调性。",
      "第二步：优先构造对称差函数 F(x) = f(x) - f(2x₀ - x) 或商函数；若不对称则上比值代换。",
      "第三步：对隐零点问题，先卡区间（零点存在定理），再整体代换消元求范围。",
    ],
    pitfalls: [
      "易错1：使用对数均值不等式（ALG）在高考大题中不可直接引用，必须先写 3 行求导证明。",
      "易错2：隐零点找点卡区间时，未说明单调性就直接断定唯一零点。",
    ],
  },
  {
    id: "conic-fixed-point",
    category: "解析几何",
    title: "圆锥曲线：定点定值与非对称韦达",
    subtitle: "解析几何大题核心 · 设线联立与齐次化",
    matchTags: ["解析几何", "椭圆", "双曲线", "抛物线"],
    matchKeywords: ["定点", "定值", "椭圆", "抛物线", "双曲线", "斜率"],
    knowledgeSummary: [
      "1. 设线技巧：过 x 轴定点 (t, 0) 优先设 x = my + t（天然避开斜率不存在的讨论！）。",
      "2. 非对称韦达：利用 x₁x₂ 与 x₁+x₂ 的线性关系整体替换，或用「平移坐标系齐次化」秒算 k₁+k₂、k₁k₂。",
      "3. 弦长与面积：|AB| = √(1+m²)·|y₁-y₂|，S△ = 1/2·|t|·|y₁-y₂|。",
    ],
    thinkingSteps: [
      "第一步：先猜后证——取特殊位置（水平/竖直/对称位置）预判定点坐标或定值结果。",
      "第二步：选定最优设线方程联立，写出判别式 Δ > 0 与韦达定理。",
      "第三步：把几何条件（垂直/角平分线/斜率积）翻译为坐标代数式并消元验证。",
    ],
    pitfalls: [
      "易错1：直接设 y = kx + b 却忘记单独验证斜率不存在（直线竖直）的临界情况。",
      "易错2：联立后忘记检验 Δ > 0 导致参数范围放大。",
      "易错3：双曲线交点问题漏看「交于同一支还是左右两支」。",
    ],
  },
  {
    id: "conic-eccentricity",
    category: "解析几何",
    title: "圆锥曲线：离心率与焦点三角形最值",
    subtitle: "选填压轴专项 · 几何定义优先",
    matchTags: ["解析几何", "椭圆", "双曲线", "抛物线"],
    matchKeywords: ["离心率", "焦点", "焦半径", "渐近线", "准线"],
    knowledgeSummary: [
      "1. 椭圆焦点三角形面积：S = b²·tan(θ/2)；双曲线焦点三角形面积：S = b² / tan(θ/2)。",
      "2. 离心率三通道：① 定义 + 余弦定理；② 齐次方程化 e；③ 渐近线斜率与焦点到渐近线距离 d = b。",
      "3. 焦半径范围：椭圆 a-c ≤ |PF| ≤ a+c；抛物线 |PF| = x₀ + p/2。",
    ],
    thinkingSteps: [
      "第一步：先画草图，第一时间标出焦点、准线与第一定义等量关系。",
      "第二步：在焦点三角形 △PF₁F₂ 中优先结合正余弦定理或中位线找 a, b, c 齐次关系。",
      "第三步：求离心率范围时，别忘叠加椭圆 0 < e < 1、双曲线 e > 1 的天然界限。",
    ],
    pitfalls: [
      "易错1：双曲线渐近线斜率搞混焦点在 x 轴（±b/a）与焦点在 y 轴（±a/b）。",
      "易错2：用焦点三角形公式时忽略顶角最大角（在短轴端点处取到）导致范围越界。",
    ],
  },
  {
    id: "solid-circumsphere",
    category: "立体几何",
    title: "立体几何：外接球球心定位与动态截面",
    subtitle: "空间想象突破 · 墙角/汉堡/对棱模型",
    matchTags: ["立体几何", "外接球与截面"],
    matchKeywords: ["外接球", "内切球", "截面", "正方体", "棱锥", "四面体"],
    knowledgeSummary: [
      "1. 墙角模型（三条棱两两垂直）：2R = √(a² + b² + c²)。",
      "2. 汉堡模型（侧棱垂直底面 / 直棱柱）：R² = r_底² + (h/2)²。",
      "3. 截面作图三大公理：同面连线、平行面交线平行、延长相交找第三点。",
    ],
    thinkingSteps: [
      "第一步：识别几何体模型（能否补成长方体？是否有面面垂直或侧棱垂直底面？）。",
      "第二步：先找底面外心 O₁ 与外接圆半径 r（常用正弦定理 2r = a / sin A）。",
      "第三步：过 O₁ 作底面垂线，利用对称性或勾股定理锁定球心 O 的高度。",
    ],
    pitfalls: [
      "易错1：默认球心在几何体内部！扁平棱锥（h < r）球心落在底面下方，应写 (R - h)² 而不是只算正值。",
      "易错2：截面多边形画完后忘记检验各顶点是否真落在棱的线段上（而非延长线上）。",
    ],
  },
  {
    id: "solid-space-vector",
    category: "立体几何",
    title: "立体几何：空间向量与二面角建系",
    subtitle: "解答题保分专项 · 规范证明 + 精准算坐标",
    matchTags: ["立体几何", "空间向量"],
    matchKeywords: ["二面角", "线面角", "垂直", "平行", "法向量", "空间"],
    knowledgeSummary: [
      "1. 建系前必须先证「三条坐标轴两两垂直」（至少写明一条线垂直于底面 + 底面直角）。",
      "2. 线面角正弦值：sin θ = |cos<a, n>| = |a·n| / (|a||n|)。",
      "3. 二面角余弦值：|cos θ| = |n₁·n₂| / (|n₁||n₂|)，正负由几何图形直观判定（锐角取正、钝角取负）。",
    ],
    thinkingSteps: [
      "第一步：第(1)问用几何定理规范证平行/垂直，同时为第(2)问建系铺平垂直条件。",
      "第二步：写出关键点坐标后「回代验算」各棱长与已知角度，防止坐标写错一步全盘皆输。",
      "第三步：求法向量优先用「叉乘口诀」并立刻做一次点乘检验（n·u = 0, n·v = 0）。",
    ],
    pitfalls: [
      "易错1：题目问「二面角的正弦值」却答成余弦值，或问「钝二面角」忘加负号。",
      "易错2：线面角 sin θ 误写成 cos θ。",
    ],
  },
  {
    id: "sequence-sum",
    category: "数列与代数",
    title: "数列通项：构造等比与错位相减/裂项",
    subtitle: "高三高频大题 · 稳拿满分模板",
    matchTags: ["数列", "数列求和与放缩", "递推与归纳"],
    matchKeywords: ["数列", "等差", "等比", "前n项和", "S_n", "裂项", "错位相减"],
    knowledgeSummary: [
      "1. Sₙ 与 aₙ 互化：aₙ = Sₙ - Sₙ₋₁ (n ≥ 2)，务必单独检验 n = 1 是否满足通项！",
      "2. 常见裂项：1/[n(n+k)] = (1/k)[1/n - 1/(n+k)]；分母含根号优先分母有理化。",
      "3. 错位相减验算：算完 Tₙ 后代入 n = 1 和 n = 2 核对原数列前两项之和，10 秒排错。",
    ],
    thinkingSteps: [
      "第一步：看递推式结构——aₙ₊₁ = paₙ + q 构造等比；含 Sₙ 优先作差消 Sₙ 或消 aₙ。",
      "第二步：根据通项形式匹配求和方法（等差×等比→错位相减；分式→裂项；周期/奇偶→分组并项）。",
      "第三步：用 n = 1, 2 双向代回验算通项与前 n 项和。",
    ],
    pitfalls: [
      "易错1：忘记写 n ≥ 2 也不检验 n = 1，分段数列强行合并扣分。",
      "易错2：错位相减最后一项的符号与项数（一共 n 项还是 n-1 项）极易算错。",
    ],
  },
  {
    id: "trig-triangle",
    category: "三角与向量",
    title: "三角恒等变换与解三角形最值范围",
    subtitle: "高考首道解答题 · 边角互化与锐角陷阱",
    matchTags: ["三角函数", "解三角形"],
    matchKeywords: ["三角形", "sin", "cos", "正弦定理", "余弦定理", "周长", "面积"],
    knowledgeSummary: [
      "1. 边角互化：齐次边直接换正弦；含 a²+b²-c² 立刻联想余弦定理。",
      "2. 最值两板斧：① 已知一角一对边求周长/面积最值 → 基本不等式；② 锐角三角形求范围 → 边化角 + 限定全部三角都在 (0, π/2)。",
      "3. 辅助角公式：a·sin x + b·cos x = √(a²+b²)·sin(x + φ)。",
    ],
    thinkingSteps: [
      "第一步：审清是「一般三角形」还是「锐角三角形」（锐角会大幅收紧角度区间！）。",
      "第二步：第(1)问统一化角或化边求定角；第(2)问选定基本不等式或三角函数单调区间求范围。",
      "第三步：检查端点是否可取（开区间 vs 闭区间）。",
    ],
    pitfalls: [
      "易错1：「锐角三角形」只写了 0 < B < π/2，漏写第三个角 C = π - A - B ∈ (0, π/2)！",
      "易错2：利用 sin B = k 反推角 B 时，漏讨论大边对大角能否排除钝角解。",
    ],
  },
  {
    id: "vector-hidden-circle",
    category: "三角与向量",
    title: "平面向量：极化恒等式与建系/隐圆",
    subtitle: "选填秒杀利器 · 几何转化降维打击",
    matchTags: ["平面向量", "直线与圆"],
    matchKeywords: ["向量", "数量积", "投影", "隐圆", "阿氏圆", "极化"],
    knowledgeSummary: [
      "1. 极化恒等式：AB·AC = |AM|² - (1/4)|BC|²（M 为 BC 中点），化双动向量为单点距离。",
      "2. 隐圆三大信号：① |PA|/|PB| = k (k≠1) → 阿氏圆；② ∠APB = 定角 → 定弦定角圆；③ PA·PB = 定值 → 圆。",
      "3. 建系兜底：出现矩形、等腰/直角三角形、正六边形等规则图形时，直接建系算坐标最稳。",
    ],
    thinkingSteps: [
      "第一步：看清目标数量积是否共起点、对边是否固定（是 → 立刻用极化恒等式）。",
      "第二步：若动点满足定角、定比或定模长，立刻画出隐圆轨迹求圆心到定点距离 ± 半径。",
      "第三步：几何法 30 秒无思路时，果断建系代数求解。",
    ],
    pitfalls: [
      "易错1：向量夹角必须共起点！在 △ABC 中向量 AB 与 BC 的夹角是 π - B 而非 B。",
      "易错2：隐圆只截取部分圆弧（如动点限定在三角形内部）时，不能直接取整圆的最值。",
    ],
  },
  {
    id: "prob-normal-stats",
    category: "概率与统计",
    title: "概率统计：正态分布、直方图与条件概率",
    subtitle: "新高考重头戏 · 建模读题与分布列",
    matchTags: ["概率统计", "随机变量与分布", "计数原理", "统计与回归"],
    matchKeywords: ["正态", "分布列", "期望", "方差", "直方图", "条件概率", "独立性", "概率"],
    knowledgeSummary: [
      "1. 正态 3σ 原则：P(|X-μ|≤σ)≈0.6827，P(|X-μ|≤2σ)≈0.9545，P(|X-μ|≤3σ)≈0.9973。",
      "2. 直方图总面积 = 1；p 百分位数按累计频率线性插值定位。",
      "3. 全概率公式与贝叶斯公式：P(B) = ΣP(Aᵢ)P(B|Aᵢ)，先画概率树理清因果。",
    ],
    thinkingSteps: [
      "第一步：读懂随机变量 X 的实际含义，列出全部可能取值（注意能否取 0）。",
      "第二步：识别经典分布（二项分布 B(n,p)、超几何分布、正态分布）直接套公式验算。",
      "第三步：分布列全部概率相加必须严格等于 1，再算期望 E(X) 与决策结论。",
    ],
    pitfalls: [
      "易错1：有放回抽样（二项分布）与无放回抽样（超几何分布）混淆。",
      "易错2：直方图纵轴是「频率/组距」而非「频率」，算面积忘记乘以组距！",
    ],
  },
];

export type TopicMotherGroup = {
  motherId: string;
  variationIds: string[];
  tip?: string;
};

export type AssembledTopicPlan = {
  title: string;
  subtitle: string;
  knowledgeSummaryText: string;
  orderedQuestions: QuestionWithSource[];
  motherGroups: TopicMotherGroup[];
  settings: PaperSettings;
  stats: {
    motherCount: number;
    variationCount: number;
    totalQuestions: number;
    estimatedMinutes: number;
  };
};

export function findMicroTopicBlueprint(topicIdOrTag?: string | null): MicroTopicBlueprint | null {
  if (!topicIdOrTag?.trim()) return null;
  const clean = topicIdOrTag.trim();
  const byId = GAOKAO_MICRO_TOPICS.find((t) => t.id === clean);
  if (byId) return byId;
  const byTag = GAOKAO_MICRO_TOPICS.find((t) => t.matchTags.includes(clean));
  if (byTag) return byTag;
  return GAOKAO_MICRO_TOPICS.find((t) => t.title.includes(clean) || t.matchKeywords.some((kw) => clean.includes(kw))) ?? null;
}

/**
 * 为指定微专题或知识点标签筛选并排序候选题目（母题与已有变式均保留）。
 */
export function matchQuestionsForTopic(
  questions: QuestionWithSource[],
  options: { blueprint?: MicroTopicBlueprint | null; tag?: string; query?: string },
): QuestionWithSource[] {
  const tag = options.tag?.trim() || "";
  const query = options.query?.trim().toLowerCase() || "";
  const bp = options.blueprint ?? null;

  const hasFilter = Boolean(tag || bp || query);
  const scored = questions
    .map((q) => {
      let relevance = 0;
      if (tag && q.tags.includes(tag)) relevance += 60;
      if (bp) {
        const tagHits = q.tags.filter((t) => bp.matchTags.includes(t)).length;
        relevance += tagHits * 25;
        const hay = `${q.stem} ${q.analysis} ${q.tags.join(" ")}`.toLowerCase();
        for (const kw of bp.matchKeywords) {
          if (hay.includes(kw.toLowerCase())) relevance += 8;
        }
      }
      if (query) {
        const hay = `${q.stem} ${q.tags.join(" ")} ${q.source.documentName}`.toLowerCase();
        if (hay.includes(query)) relevance += 45;
      }
      if (hasFilter && relevance <= 0) return { q, score: 0, relevance: 0 };
      let score = relevance;
      // Tiebreaker bonus for rich questions with teacherNote or detailed analysis
      if (q.teacherNote?.trim()) score += 4;
      if (q.analysis?.trim().length > 20) score += 2;
      return { q, score, relevance };
    })
    .filter((entry) => !hasFilter || entry.relevance > 0)
    .sort((a, b) => b.score - a.score || b.q.id.localeCompare(a.q.id));

  return scored.map((entry) => entry.q);
}

/**
 * 自动把候选题目编排为「母题 + 配套变式」结构：
 * 1) 优先绑定真实 parentQuestionId 指向该母题的 AI 变式；
 * 2) 若开启 autoPairSimilar 且母题尚无变式，则从同知识点/同题型的剩余题里智能配 1 道变式演练。
 */
export function autoGroupMothersAndVariations(
  candidates: QuestionWithSource[],
  options: { maxMothers?: number; autoPairSimilar?: boolean } = {},
): TopicMotherGroup[] {
  const maxMothers = Math.max(1, Math.min(12, options.maxMothers ?? 4));
  const byId = new Map(candidates.map((q) => [q.id, q]));
  const realChildrenByParent = new Map<string, QuestionWithSource[]>();

  for (const q of candidates) {
    if (q.parentQuestionId && byId.has(q.parentQuestionId) && q.parentQuestionId !== q.id) {
      const list = realChildrenByParent.get(q.parentQuestionId) ?? [];
      list.push(q);
      realChildrenByParent.set(q.parentQuestionId, list);
    }
  }

  const mothersPool = candidates.filter((q) => !(q.parentQuestionId && byId.has(q.parentQuestionId)));
  const used = new Set<string>();
  const groups: TopicMotherGroup[] = [];

  // Prioritize mothers that already have real variations
  const sortedMothers = [...mothersPool].sort((a, b) => {
    const aKids = realChildrenByParent.get(a.id)?.length ?? 0;
    const bKids = realChildrenByParent.get(b.id)?.length ?? 0;
    if (aKids !== bKids) return bKids - aKids;
    return 0;
  });

  for (const mother of sortedMothers) {
    if (groups.length >= maxMothers) break;
    if (used.has(mother.id)) continue;
    used.add(mother.id);
    const kids = (realChildrenByParent.get(mother.id) ?? []).slice(0, 2);
    const variationIds: string[] = [];
    for (const k of kids) {
      used.add(k.id);
      variationIds.push(k.id);
    }
    groups.push({ motherId: mother.id, variationIds });
  }

  if (options.autoPairSimilar) {
    for (const group of groups) {
      if (group.variationIds.length > 0) continue;
      const mother = byId.get(group.motherId);
      if (!mother) continue;
      const mTags = new Set(mother.tags);
      const best = candidates
        .filter((c) => !used.has(c.id))
        .map((c) => {
          const overlap = c.tags.filter((t) => mTags.has(t)).length;
          const sameType = c.type === mother.type ? 10 : 0;
          return { c, score: overlap * 15 + sameType };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)[0];
      if (best) {
        used.add(best.c.id);
        group.variationIds.push(best.c.id);
      }
    }
  }

  return groups;
}

/**
 * 组装完整的微专题讲义导出方案（学生学案 Word / 教师讲义 Word / 课堂 PPTX 共用）。
 */
export function buildTopicExportBundleInput(input: {
  title: string;
  subtitle?: string;
  knowledgeSummary: string[];
  thinkingSteps: string[];
  pitfalls: string[];
  motherGroups: TopicMotherGroup[];
  questionsById: Map<string, QuestionWithSource>;
  includeAnswers: boolean;
}): AssembledTopicPlan {
  const orderedQuestions: QuestionWithSource[] = [];
  const validGroups: TopicMotherGroup[] = [];
  const seen = new Set<string>();

  for (const group of input.motherGroups) {
    const mother = input.questionsById.get(group.motherId);
    if (!mother || seen.has(mother.id)) continue;
    seen.add(mother.id);

    const stepList = splitAnalysisSteps(mother.analysis || "").slice(0, 4);
    const autoStepNote = stepList.length > 1
      ? `【思路拆解】${stepList.map((s, idx) => `①②③④`[idx] ? `${"①②③④"[idx]} ${s.slice(0, 48)}` : s.slice(0, 48)).join(" → ")}`
      : "";
    const mergedTeacherNote = [
      group.tip?.trim() ? `【专题易错提醒】${group.tip.trim()}` : "",
      mother.teacherNote?.trim() || "",
      autoStepNote,
    ].filter(Boolean).join("\n");

    const enrichedMother: QuestionWithSource = {
      ...mother,
      parentQuestionId: null, // ensure mother always renders as 【例 N】
      teacherNote: mergedTeacherNote || mother.teacherNote,
    };
    orderedQuestions.push(enrichedMother);

    const validVarIds: string[] = [];
    for (const varId of group.variationIds) {
      const variation = input.questionsById.get(varId);
      if (!variation || seen.has(variation.id)) continue;
      seen.add(variation.id);
      validVarIds.push(variation.id);
      // Force parentQuestionId to mother.id in the in-memory copy so buildPaperDocx renders 【变式 N-1】!
      orderedQuestions.push({
        ...variation,
        parentQuestionId: mother.id,
      });
    }
    validGroups.push({ motherId: mother.id, variationIds: validVarIds, tip: group.tip });
  }

  const summaryBlocks: string[] = [];
  if (input.knowledgeSummary.some((l) => l.trim())) {
    summaryBlocks.push("■ 核心知识与二级结论");
    summaryBlocks.push(...input.knowledgeSummary.map((l) => l.trim()).filter(Boolean));
  }
  if (input.thinkingSteps.some((l) => l.trim())) {
    summaryBlocks.push("■ 解题思路拆解");
    summaryBlocks.push(...input.thinkingSteps.map((l) => l.trim()).filter(Boolean));
  }
  if (input.pitfalls.some((l) => l.trim())) {
    summaryBlocks.push("■ 高频易错提醒");
    summaryBlocks.push(...input.pitfalls.map((l) => l.trim()).filter(Boolean));
  }
  const knowledgeSummaryText = summaryBlocks.join("\n");

  const motherCount = validGroups.length;
  const variationCount = orderedQuestions.length - motherCount;
  const estimatedMinutes = Math.max(15, orderedQuestions.reduce((sum, q) => sum + (q.type === "answer" ? 8 : 3), 5));

  const title = input.title.trim() || "高考数学微专题讲义";
  const subtitle = (input.subtitle?.trim()) || `典例母题 ${motherCount} 道 · 配套变式 ${variationCount} 道 · 建议课时 ${estimatedMinutes} 分钟`;

  const settings: PaperSettings = {
    templateId: "preset-handout",
    subject: orderedQuestions[0]?.source.subject || "数学",
    stage: "high",
    showAnswers: input.includeAnswers,
    layoutMode: "handout",
    handout: {
      ...defaultHandoutConfig,
      knowledgeSummary: knowledgeSummaryText,
      groupVariations: true,
      includeTeacherNotes: input.includeAnswers,
      includeBlueprint: input.includeAnswers,
      workingLines: 6,
    },
    answerSpaces: {},
    assetLayouts: {},
    sections: [
      {
        id: "micro-topic-main",
        title: "一、母题精讲与变式演练",
        scoreDetail: `母题 ${motherCount} 道 + 变式 ${variationCount} 道`,
        acceptedTypes: ["single", "multiple", "fill", "answer"],
        defaultScore: 0,
        questionIds: orderedQuestions.map((q) => q.id),
      },
    ],
    notice: input.includeAnswers
      ? "教师讲义版：含完整解析、思路拆解、易错提醒与双向细目表。"
      : "学生学案版：先通读【核心知识与思路拆解】，独立完成母题后再攻克配套变式，用红笔记录易错点。",
    infoFields: ["班级", "姓名", "日期"],
    compact: false,
    style: {
      ...defaultPaperStyle,
      headerStyle: "minimal",
      headerDivider: "double",
      noticeStyle: "boxed",
      questionGap: 6,
      sectionGap: 6,
      scoreStyle: "hidden",
    },
  };

  return {
    title,
    subtitle,
    knowledgeSummaryText,
    orderedQuestions,
    motherGroups: validGroups,
    settings,
    stats: {
      motherCount,
      variationCount,
      totalQuestions: orderedQuestions.length,
      estimatedMinutes,
    },
  };
}
