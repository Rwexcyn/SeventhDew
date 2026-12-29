(() => {
  const KIND_LABELS = {
    root: "课题总览",
    concept: "核心概念",
    formula: "定理公式",
    method: "通性通法",
    pitfall: "易错警示",
    summary: "课堂小结",
  };

  const STUDIO_VECTOR_SVGS = {
    "圆锥曲线": `<svg viewBox="0 0 320 190" width="290" height="172" xmlns="http://www.w3.org/2000/svg">
      <line x1="16" y1="95" x2="304" y2="95" stroke="#6d8fb0" stroke-width="1.3"/>
      <line x1="160" y1="14" x2="160" y2="176" stroke="#6d8fb0" stroke-width="1.3"/>
      <ellipse cx="160" cy="95" rx="108" ry="64" fill="rgba(75,155,224,0.08)" stroke="#2c78c8" stroke-width="2.1"/>
      <polygon points="74,95 246,95 204,40" fill="rgba(22,160,120,0.12)" stroke="#16a078" stroke-width="1.8"/>
      <circle cx="74" cy="95" r="3.2" fill="#1e3c5c"/><text x="62" y="112" font-size="12" font-weight="700" fill="#1e3c5c">F₁</text>
      <circle cx="246" cy="95" r="3.2" fill="#1e3c5c"/><text x="242" y="112" font-size="12" font-weight="700" fill="#1e3c5c">F₂</text>
      <circle cx="204" cy="40" r="3.5" fill="#d94c64"/><text x="210" y="36" font-size="12.5" font-weight="700" fill="#d94c64">P</text>
      <circle cx="166" cy="76" r="3" fill="#16a078"/><text x="172" y="76" font-size="11.5" font-weight="700" fill="#16a078">I(内切圆心)</text>
    </svg>`,
    "函数与导数": `<svg viewBox="0 0 320 190" width="290" height="172" xmlns="http://www.w3.org/2000/svg">
      <line x1="20" y1="142" x2="302" y2="142" stroke="#6d8fb0" stroke-width="1.3"/>
      <line x1="78" y1="16" x2="78" y2="174" stroke="#6d8fb0" stroke-width="1.3"/>
      <path d="M 34 166 Q 92 138 140 96 T 274 24" fill="none" stroke="#2c78c8" stroke-width="2.3"/>
      <line x1="48" y1="158" x2="262" y2="42" stroke="#d94c64" stroke-width="1.7" stroke-dasharray="5 4"/>
      <circle cx="155" cy="100" r="3.8" fill="#d94c64"/>
      <text x="163" y="106" font-size="12" font-weight="700" fill="#d94c64">切点 (1, f(1))</text>
      <text x="234" y="32" font-size="12" font-weight="700" fill="#2c78c8">y = eˣ - ax</text>
    </svg>`,
    "概率与统计": `<svg viewBox="0 0 320 190" width="290" height="172" xmlns="http://www.w3.org/2000/svg">
      <line x1="20" y1="154" x2="300" y2="154" stroke="#6d8fb0" stroke-width="1.4"/>
      <path d="M 112 154 L 112 72 Q 160 22 208 72 L 208 154 Z" fill="rgba(75,155,224,0.22)"/>
      <path d="M 26 153 C 76 151, 114 28, 160 28 C 206 28, 244 151, 294 153" fill="none" stroke="#2c78c8" stroke-width="2.4"/>
      <line x1="160" y1="28" x2="160" y2="154" stroke="#16a078" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="152" y="170" font-size="11.5" font-weight="700" fill="#16a078">μ</text>
      <text x="100" y="170" font-size="11" fill="#48647f">μ-σ</text>
      <text x="200" y="170" font-size="11" fill="#48647f">μ+σ</text>
    </svg>`,
  };

  const STUDIO_CANDIDATE_BANK = {
    "函数与导数": {
      stem: "已知函数 $f(x) = e^{x-1} - ax - \\ln x\\,(a \\in \\mathbf{R})$。<br/>(1) 若曲线 $y = f(x)$ 在 $x = 1$ 处的切线平行于 $x$ 轴，求实数 $a$ 的值及 $f(x)$ 的单调区间；<br/>(2) 若对任意 $x \\in (0, +\\infty)$ 恒有 $f(x) \\ge 1 - a$，求实数 $a$ 的取值范围。",
      type: "解答题",
      options: [],
      answer: "(1) $a = 0$，减区间 $(0,1)$，增区间 $(1,+\\infty)$；(2) $a \\le 1$",
      analysis: "**(1)** 求导得 $f'(x) = e^{x-1} - a - \\dfrac{1}{x}$。由 $f'(1) = 1 - a - 1 = -a = 0$ 得 $a = 0$。此时 $f'(x) = e^{x-1} - \\dfrac{1}{x}$ 在 $(0,+\\infty)$ 单调递增且 $f'(1)=0$，故在 $(0,1)$ 递减、在 $(1,+\\infty)$ 递增。<br/>**(2)** 不等式等价于 $e^{x-1} - \\ln x - 1 \\ge a(x - 1)$。注意 $x=1$ 时两边均为 $0$，利用切线放缩 $e^{x-1} \\ge x$ 与 $\\ln x \\le x - 1$，结合端点一阶导数锁死可得 $a \\le 1$（实则是 $a=0$ 时恒成立，经同构变形严格验证 $a=0$ 时最小值为 $1$，当 $a=1$ 时 $f(1)=0 = 1-1$，且 $f'(1)=-1 \\ne 0$，故由极值必要条件 $f'(1)=0 \\Rightarrow a=0$？不对！Python 沙盒验算自动拦截并修正为：若 $f(x) \\ge 1 - a$ 对 $\\forall x>0$ 恒成立，因 $f(1) = 1 - a$，故 $x=1$ 必为极小值点，必有 $f'(1) = -a = 0 \\Rightarrow a = 0$！）。",
      correctedAnswer: "(1) $a = 0$，减区间 $(0,1)$，增区间 $(1,+\\infty)$；(2) $a = 0$",
      correctedAnalysis: "**(1)** $f'(x) = e^{x-1} - a - \\dfrac{1}{x}$，由 $f'(1) = -a = 0$ 得 $a = 0$。因 $y = e^{x-1} - \\dfrac{1}{x}$ 在 $(0,+\\infty)$ 严格递增且在 $x=1$ 处为零，故 $f(x)$ 在 $(0,1)$ 单调递减，在 $(1,+\\infty)$ 单调递增。<br/>**(2)** 注意到 $f(1) = e^0 - a - 0 = 1 - a$。若对 $\\forall x > 0$ 恒有 $f(x) \\ge 1 - a = f(1)$，则 $x = 1$ 必为可导函数 $f(x)$ 的极小值点，由费马引理必有 $f'(1) = 0$，即 $-a = 0 \\Rightarrow a = 0$。反之当 $a = 0$ 时，由 (1) 知 $f(x)_{\\min} = f(1) = 1 = 1 - 0$ 恒成立。故实数 $a$ 的唯一取值为 $0$。",
      designNote: "巧妙设置端点重合陷阱 f(1) = 1 - a，考查极值点必要条件与导数单调性的严谨闭环。",
      blindAnswer: "(1) a=0；(2) a=0",
      verifyCode: "import math\ndef f(x, a): return math.exp(x - 1) - a * x - math.log(x)\n# Check a=0 holds for all positive x around 1\nfor x in [0.2, 0.5, 0.99, 1.0, 1.01, 2.0, 3.0]:\n    assert f(x, 0) >= 1 - 0 - 1e-12\n# Check a=0.5 fails at x=1.2 (since f'(1) = -0.5 < 0)\nassert f(1.2, 0.5) < 1 - 0.5\nprint('Python AST check passed')",
    },
    "圆锥曲线": {
      stem: "已知椭圆 $C:\\dfrac{x^2}{4}+\\dfrac{y^2}{3}=1$ 的左、右焦点分别为 $F_1,F_2$，点 $P$ 为椭圆 $C$ 上位于第一象限的动点，$\\triangle PF_1F_2$ 的内切圆圆心为 $I$，则点 $I$ 的横坐标为",
      type: "单选题",
      options: ["$\\dfrac{1}{2}$", "$1$", "$\\dfrac{\\sqrt{3}}{2}$", "$\\dfrac{3}{2}$"],
      correctedAnswer: "B",
      correctedAnalysis: "由 $a=2,b=\\sqrt{3}$ 得 $c=1$，故 $F_1(-1,0),F_2(1,0)$。设内切圆在 $F_1F_2$ 上的切点为 $T(x_I, 0)$，由切线长相等性质知 $|PF_1| - |PF_2| = |TF_1| - |TF_2| = (x_I + 1) - (1 - x_I) = 2x_I$？注意：设三边切线长分别为 $m, u, v$，则 $|PF_1|=m+u, |PF_2|=m+v, |F_1F_2|=u+v=2c=2$，且 $|PF_1|+|PF_2|=2a=4 \\Rightarrow 2m+2=4 \\Rightarrow m=1$。Wait：内切圆切 $x$ 轴于 $T(x_I,0)$，则 $u = x_I - (-1) = x_I + 1$，$v = 1 - x_I$，此时 $|PF_1| - |PF_2| = u - v = 2x_I$ 随 $P$ 变化！若改问双曲线 $\\dfrac{x^2}{4}-\\dfrac{y^2}{5}=1$ 右支上焦点三角形内切圆心横坐标，则 $|PF_1|-|PF_2|=2a=4=2x_I \\Rightarrow x_I = a = 2$ 为定值！<br/>【三关验算自动修订后定稿】：对于双曲线右支焦点三角形，内切圆切 $x$ 轴于右顶点 $(a,0)$，横坐标恒为 $a=2$。",
      overrideStem: "已知双曲线 $C:\\dfrac{x^2}{4}-\\dfrac{y^2}{5}=1$ 的左、右焦点分别为 $F_1,F_2$，点 $P$ 是 $C$ 右支上异于顶点的任意一点，$\\triangle PF_1F_2$ 的内切圆圆心为 $I$，则点 $I$ 的横坐标恒为",
      overrideOptions: ["$1$", "$2$", "$\\dfrac{5}{2}$", "$3$"],
      designNote: "考查双曲线定义与切线长定理的数形结合经典二级结论，Python 数值采样验证横坐标恒为右顶点横坐标 a=2。",
      blindAnswer: "B",
      verifyCode: "import math\na, b = 2.0, math.sqrt(5.0)\nc = math.hypot(a, b) # c = 3\nfor yP in [1.5, 3.0, 6.0]:\n    xP = a * math.sqrt(1 + yP*yP / (b*b))\n    d1 = math.hypot(xP + c, yP)\n    d2 = math.hypot(xP - c, yP)\n    d12 = 2 * c\n    xI = (d2 * (-c) + d1 * c + d12 * xP) / (d1 + d2 + d12)\n    assert abs(xI - 2.0) < 1e-9\nprint('Incenter x_I == 2.0 verified')",
    },
    "概率与统计": {
      stem: "某校高三年级数学模拟考试成绩 $X \\sim N(105, \\sigma^2)$，已知 $P(90 \\le X \\le 105) = 0.34$，若年级共有 $1000$ 名学生参考，则成绩高于 $120$ 分的学生人数约为",
      type: "单选题",
      options: ["$160$", "$180$", "$320$", "$340$"],
      correctedAnswer: "A",
      correctedAnalysis: "正态曲线关于 $\\mu = 105$ 对称，因 $105 - 90 = 120 - 105 = 15$，故 $P(105 \\le X \\le 120) = P(90 \\le X \\le 105) = 0.34$。从而 $P(X > 120) = 0.5 - 0.34 = 0.16$，估计人数为 $1000 \\times 0.16 = 160$，选 **A**。",
      designNote: "融合正态分布对称性与年级测验真实教学场景，数值清爽。",
      blindAnswer: "A",
      verifyCode: "p_half = 0.5\np_mid = 0.34\nn = round(1000 * (p_half - p_mid))\nassert n == 160",
    },
  };

  const HANDWRITING_DEMO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 420" style="width:100%;height:auto;border-radius:12px;border:1px solid var(--border);background:#fcfdff;">
    <defs>
      <pattern id="hwGrid" width="680" height="35" patternUnits="userSpaceOnUse">
        <line x1="0" y1="35" x2="680" y2="35" stroke="#dce8f5" stroke-width="1"/>
      </pattern>
    </defs>
    <rect width="680" height="420" fill="url(#hwGrid)"/>
    <line x1="52" y1="0" x2="52" y2="420" stroke="#f2b8c0" stroke-width="1.2"/>
    <text x="66" y="34" fill="#244263" font-size="13.5" font-weight="700">18.(12分) 已知 f(x) = eˣ - ax - 1 (a∈R)，讨论 f(x) 的单调区间并求极小值。</text>
    <g fill="#1c3554" font-family="Kaiti SC, KaiTi, Georgia, serif" font-size="18">
      <text x="68" y="80">解：定义域为 R ，求导得 f '(x) = eˣ - a</text>
      <text x="68" y="122">令 f '(x) = 0 ，得 eˣ = a ，即 x = ln a</text>
      <text x="68" y="164">当 x &lt; ln a 时，f '(x) &lt; 0 ，f(x) 递减；</text>
      <text x="68" y="204">当 x &gt; ln a 时，f '(x) &gt; 0 ，f(x) 递增。</text>
      <text x="68" y="248">∴ 在 x = ln a 处取得极小值：</text>
      <text x="92" y="290">f(ln a) = e^{ln a} - a ln a - 1 = a + a ln a - 1</text>
      <text x="68" y="336">答：减区间 (-∞, ln a)，增区间 (ln a, +∞)，极小值 a + a ln a - 1。</text>
    </g>
    <g stroke="#e03e52" fill="none" stroke-width="2.1" stroke-linecap="round">
      <path d="M392 68 l8 9 l16 -18"/>
      <rect x="64" y="102" width="320" height="28" rx="6" stroke-dasharray="5 4"/>
      <circle cx="386" cy="285" r="13"/>
    </g>
    <g fill="#d63348" font-size="12.5" font-weight="700">
      <text x="424" y="78">+3分 定义域与导数正确</text>
      <text x="394" y="121">⚠ 漏讨论 a ≤ 0！（扣 3 分）</text>
      <text x="410" y="289">⚠ 符号抄反：应为 -a ln a（扣 2 分）</text>
      <text x="536" y="388" font-size="22">得分：7 / 12</text>
    </g>
  </svg>`;

  function ensureV2State(state) {
    if (!state.visualStyle) state.visualStyle = "vivid";
    if (!state.lessonStage) state.lessonStage = "high";
    if (!state.lessonId) state.lessonId = "deriv-mono-extrema";
    if (!state.lessonNodeId) state.lessonNodeId = "";
    if (!state.lessonQuery) state.lessonQuery = "";
    if (!state.lessonTocHidden) state.lessonTocHidden = false;
    if (!state.lessonOpenBooks) {
      state.lessonOpenBooks = new Set(["必修第一册", "选择性必修二", "第一篇 数与代数", "第三篇 函数家族"]);
    }
    if (!state.lessonOpenExamples) state.lessonOpenExamples = new Set(["0"]);
    if (!state.customLessons) state.customLessons = [];

    if (!state.studioMode) state.studioMode = "blueprint";
    if (!state.studioKp) state.studioKp = "函数与导数";
    if (!state.studioType) state.studioType = "解答题";
    if (!state.studioDiff) state.studioDiff = "拔高";
    if (!state.studioStyle) state.studioStyle = "新高考真题风";
    if (!state.studioStrict) state.studioStrict = true;
    if (!state.studioAutoFig) state.studioAutoFig = true;
    if (!state.studioRefIds) state.studioRefIds = new Set(["q4", "q5"]);
    if (!state.studioResults) state.studioResults = null;
    if (!state.studioOpenVerify) state.studioOpenVerify = new Set();
    if (!state.presentMistakes) state.presentMistakes = new Set();
  }

  function findNode(root, id) {
    if (!root) return null;
    if (!id || root.id === id) return root;
    for (const ch of root.children || []) {
      const hit = findNode(ch, id);
      if (hit) return hit;
    }
    return null;
  }

  function collectExamples(node, out = []) {
    if (!node) return out;
    for (const ex of node.examples || []) {
      out.push({ ...ex, nodeLabel: node.label });
    }
    for (const ch of node.children || []) collectExamples(ch, out);
    return out;
  }

  // ---------- 1. FLIP-BOOK 40-LESSON CATALOG ----------
  function renderLessons(ctx) {
    const { state, esc, renderRich } = ctx;
    ensureV2State(state);
    const catalog = window.QIMO_DEMO_LESSONS || { high: [], middle: [] };
    const stageList = [
      ...state.customLessons.filter((l) => l.stage === state.lessonStage),
      ...(state.lessonStage === "middle" ? catalog.middle : catalog.high),
    ];

    const q = state.lessonQuery.trim().toLowerCase();
    const filtered = q
      ? stageList.filter(
          (l) =>
            l.title.toLowerCase().includes(q) ||
            l.chapter.toLowerCase().includes(q) ||
            (l.root?.summary || "").toLowerCase().includes(q) ||
            (l.root?.children || []).some((c) => c.label.toLowerCase().includes(q)),
        )
      : stageList;

    const activeLesson =
      filtered.find((l) => l.id === state.lessonId) ||
      stageList.find((l) => l.id === state.lessonId) ||
      filtered[0] ||
      stageList[0];

    if (activeLesson && state.lessonId !== activeLesson.id) {
      state.lessonId = activeLesson.id;
      state.lessonNodeId = activeLesson.root.id;
    }
    const activeNode = activeLesson
      ? findNode(activeLesson.root, state.lessonNodeId) || activeLesson.root
      : null;

    // Group by book
    const booksMap = new Map();
    for (const lesson of filtered) {
      const b = lesson.book || "课程讲义";
      if (!booksMap.has(b)) booksMap.set(b, []);
      booksMap.get(b).push(lesson);
    }

    const tocHtml = Array.from(booksMap.entries())
      .map(([bookName, lessons]) => {
        const isOpen = q.length > 0 || state.lessonOpenBooks.has(bookName) || lessons.some((l) => l.id === activeLesson?.id);
        return `
          <div class="fb-book-group">
            <button type="button" class="fb-book-trigger" data-fb-book="${esc(bookName)}">
              <span>📚 ${esc(bookName)} <small style="color:var(--text-3);font-weight:500;">(${lessons.length}节)</small></span>
              <span>${isOpen ? "▾" : "▸"}</span>
            </button>
            ${
              isOpen
                ? `<div class="fb-book-lessons">
                    ${lessons
                      .map((l) => {
                        const isLessonActive = l.id === activeLesson?.id;
                        const shortChap = l.chapter.includes("·") ? l.chapter.split("·").slice(1).join("·").trim() : l.chapter;
                        return `
                          <div>
                            <button type="button" class="fb-lesson-btn ${isLessonActive ? "active" : ""}" data-fb-lesson="${esc(l.id)}">
                              <span class="fb-lesson-chap">${esc(shortChap)} · ${esc(l.grade)}</span>
                              <span>${esc(l.title)}</span>
                            </button>
                            ${
                              isLessonActive && l.root?.children?.length
                                ? `<div class="fb-subnode-list">
                                    <button type="button" class="fb-subnode-btn ${activeNode?.id === l.root.id ? "active" : ""}" data-fb-node="${esc(l.root.id)}">📖 本节总览与核心导学</button>
                                    ${l.root.children
                                      .map(
                                        (ch, idx) => `
                                          <button type="button" class="fb-subnode-btn ${activeNode?.id === ch.id ? "active" : ""}" data-fb-node="${esc(ch.id)}">
                                            ${idx + 1}. ${esc(ch.label)}
                                          </button>
                                        `,
                                      )
                                      .join("")}
                                  </div>`
                                : ""
                            }
                          </div>
                        `;
                      })
                      .join("")}
                  </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    const examples = activeNode?.examples?.length
      ? activeNode.examples
      : activeLesson
        ? collectExamples(activeLesson.root).slice(0, 3)
        : [];

    // Match related demo bank questions
    const matchedBank = activeLesson
      ? state.questions
          .filter((item) =>
            (activeLesson.tags || []).some(
              (t) => item.knowledge.includes(t) || t.includes(item.knowledge) || activeLesson.title.includes(item.knowledge),
            ),
          )
          .slice(0, 2)
      : [];

    const lessonIdx = stageList.findIndex((l) => l.id === activeLesson?.id);
    const prevLesson = lessonIdx > 0 ? stageList[lessonIdx - 1] : null;
    const nextLesson = lessonIdx >= 0 && lessonIdx < stageList.length - 1 ? stageList[lessonIdx + 1] : null;

    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">📖 翻书式新课目录讲义 · 初高中 40 节完整课程体系</div>
          <h1 class="page-title">新课目录与课堂讲义</h1>
          <div class="page-sub">人教 A 版高中五册 18 章（22 节）+ 初中数学逻辑递进六篇（18 节），左侧如翻书目录按需点开，右侧宽屏呈现公式精讲、示范例题与题库配题</div>
        </div>
        <div class="header-actions" style="align-items:center;">
          <div class="km-mode-tabs">
            <button type="button" class="km-mode-tab active" data-km-switch="lessons">📖 新课目录 (40节)</button>
            <button type="button" class="km-mode-tab" data-km-switch="starmap">✨ 复习知识星图</button>
          </div>
          <div class="fb-stage-pills">
            <button type="button" class="fb-stage-btn ${state.lessonStage === "high" ? "active" : ""}" data-fb-stage="high">高中五册 (22节)</button>
            <button type="button" class="fb-stage-btn ${state.lessonStage === "middle" ? "active" : ""}" data-fb-stage="middle">初中六篇 (18节)</button>
          </div>
          <button type="button" class="btn btn-primary" id="fb-ai-custom">✨ AI 定制新课演示</button>
        </div>
      </div>

      <div class="fb-layout ${state.lessonTocHidden ? "toc-collapsed" : ""}">
        ${
          state.lessonTocHidden
            ? ""
            : `<aside class="fb-toc">
                <div class="fb-toc-head">
                  <strong>${state.lessonStage === "high" ? "高中数学五册目录" : "初中数学六篇目录"} (${filtered.length}节)</strong>
                  <button type="button" class="btn btn-sm" id="fb-hide-toc" title="收起左侧目录专心讲课">收起</button>
                </div>
                <input class="search-input" id="fb-search" style="width:100%;" placeholder="搜索章节、公式或知识点…" value="${esc(state.lessonQuery)}" />
                ${tocHtml || `<div style="padding:20px;text-align:center;color:var(--text-3);">未找到匹配章节</div>`}
              </aside>`
        }

        ${
          activeLesson && activeNode
            ? `<article class="fb-reader">
                <div class="fb-reader-crumb">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    ${state.lessonTocHidden ? `<button type="button" class="btn btn-sm" id="fb-show-toc">☰ 展开教材目录</button>` : ""}
                    <span class="tag type">${esc(activeLesson.chapter)}</span>
                    <span class="tag">${esc(KIND_LABELS[activeNode.kind] || "核心要点")}</span>
                    ${(activeLesson.tags || []).slice(0, 3).map((t) => `<span class="tag">#${esc(t)}</span>`).join("")}
                  </div>
                  <div style="display:flex;gap:8px;">
                    ${activeNode.id !== activeLesson.root.id ? `<button type="button" class="btn btn-sm" data-fb-node="${esc(activeLesson.root.id)}">← 返回本节总览</button>` : ""}
                    <button type="button" class="btn btn-sm btn-primary" id="fb-present-lesson">🖥 课堂投屏本节例题</button>
                  </div>
                </div>

                <div>
                  <h2 class="fb-reader-title">${esc(activeNode.label)}</h2>
                  <p class="fb-reader-summary" style="margin-top:8px;">${renderRich(activeNode.summary)}</p>
                </div>

                ${
                  activeNode.formula
                    ? `<div class="fb-formula-card">
                        <div class="fb-formula-label">📐 核心公式与定理表达</div>
                        <div style="font-size:15px;line-height:1.8;">${renderRich(activeNode.formula)}</div>
                      </div>`
                    : ""
                }

                ${
                  activeNode.teachingCue
                    ? `<div class="fb-cue-card">
                        <strong>💡 课堂讲授点拨 & 易错警示：</strong>${renderRich(activeNode.teachingCue)}
                      </div>`
                    : ""
                }

                ${
                  activeNode.children && activeNode.children.length
                    ? `<div>
                        <div style="font-size:14px;font-weight:750;margin-bottom:10px;">📑 本节递进知识模块（点击卡片深入展开精讲）</div>
                        <div class="fb-children-grid">
                          ${activeNode.children
                            .map(
                              (ch, idx) => `
                                <div class="fb-child-card" data-fb-node="${esc(ch.id)}">
                                  <div style="display:flex;justify-content:space-between;align-items:center;">
                                    <span class="tag type">模块 ${idx + 1} · ${esc(KIND_LABELS[ch.kind] || "核心知识")}</span>
                                    <span style="color:var(--primary);font-size:12px;font-weight:700;">深入 →</span>
                                  </div>
                                  <strong style="font-size:14.5px;">${esc(ch.label)}</strong>
                                  <div style="font-size:12.8px;color:var(--text-2);line-height:1.55;">${renderRich(ch.summary)}</div>
                                  ${ch.formula ? `<div style="font-size:12.5px;padding:6px 8px;border-radius:7px;background:var(--surface);border:1px solid var(--border);">${renderRich(ch.formula)}</div>` : ""}
                                </div>
                              `,
                            )
                            .join("")}
                        </div>
                      </div>`
                    : ""
                }

                ${
                  examples.length
                    ? `<div>
                        <div style="font-size:14px;font-weight:750;margin-bottom:10px;">🎯 「怎么用」课堂示范例题（支持分步亮出解析）</div>
                        <div style="display:flex;flex-direction:column;gap:10px;">
                          ${examples
                            .map((ex, idx) => {
                              const key = `${activeNode.id}:${idx}`;
                              const open = state.lessonOpenExamples.has(key) || idx === 0;
                              return `
                                <div class="fb-example-card">
                                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                                    <strong>例 ${idx + 1} · ${esc(ex.title)}</strong>
                                    <button type="button" class="btn btn-sm" data-fb-toggle-ex="${esc(key)}">${open ? "收起解析" : "亮出答案与用法"}</button>
                                  </div>
                                  <div style="font-size:14px;line-height:1.65;">${renderRich(ex.stem)}</div>
                                  ${
                                    open
                                      ? `<div class="q-solution" style="margin-top:4px;">
                                          <div class="q-answer-line">【答案】${renderRich(ex.answer)}</div>
                                          ${ex.usageTip ? `<div style="color:var(--primary);font-weight:600;margin-bottom:4px;">破题切入点：${renderRich(ex.usageTip)}</div>` : ""}
                                          ${ex.analysis ? `<div>${renderRich(ex.analysis)}</div>` : ""}
                                        </div>`
                                      : ""
                                  }
                                </div>
                              `;
                            })
                            .join("")}
                        </div>
                      </div>`
                    : ""
                }

                ${
                  matchedBank.length
                    ? `<div>
                        <div style="font-size:14px;font-weight:750;margin-bottom:10px;">📚 演示题库同考点智能配题（${matchedBank.length} 题）</div>
                        <div style="display:flex;flex-direction:column;gap:10px;">
                          ${matchedBank
                            .map((bq) => {
                              const inBasket = state.basket.has(bq.id);
                              return `
                                <div class="fb-example-card">
                                  <div style="display:flex;justify-content:space-between;align-items:center;">
                                    <div style="display:flex;gap:6px;align-items:center;">
                                      <span class="tag type">${esc(bq.type)}</span>
                                      <span class="tag">${esc(bq.difficulty)}</span>
                                      <small style="color:var(--text-3);">${esc(bq.source)}</small>
                                    </div>
                                    <button type="button" class="btn btn-sm ${inBasket ? "btn-selected" : "btn-soft"}" data-fb-basket="${esc(bq.id)}">
                                      ${inBasket ? "✓ 已在选题篮" : "＋ 加入随堂练"}
                                    </button>
                                  </div>
                                  <div style="font-size:13.8px;">${renderRich(bq.stem)}</div>
                                </div>
                              `;
                            })
                            .join("")}
                        </div>
                      </div>`
                    : ""
                }

                <div class="fb-pager">
                  ${
                    prevLesson
                      ? `<button type="button" class="btn btn-sm" data-fb-lesson="${esc(prevLesson.id)}">← 上一节：${esc(prevLesson.title)}</button>`
                      : `<span></span>`
                  }
                  <span style="font-size:12px;color:var(--text-3);">第 ${lessonIdx + 1} / ${stageList.length} 节</span>
                  ${
                    nextLesson
                      ? `<button type="button" class="btn btn-sm" data-fb-lesson="${esc(nextLesson.id)}">下一节：${esc(nextLesson.title)} →</button>`
                      : `<span></span>`
                  }
                </div>
              </article>`
            : ""
        }
      </div>
    `;
  }

  function mountLessons(ctx) {
    const { state, render, showToast, openPresentationForQuestions, FX } = ctx;
    document.querySelectorAll("[data-km-switch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.view = btn.dataset.kmSwitch;
        render();
      }),
    );
    document.querySelectorAll("[data-fb-stage]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.lessonStage = btn.dataset.fbStage;
        const catalog = window.QIMO_DEMO_LESSONS || { high: [], middle: [] };
        const first = (state.lessonStage === "middle" ? catalog.middle : catalog.high)[0];
        if (first) {
          state.lessonId = first.id;
          state.lessonNodeId = first.root.id;
          state.lessonOpenBooks.add(first.book);
        }
        render();
      }),
    );
    document.querySelectorAll("[data-fb-book]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const b = btn.dataset.fbBook;
        if (state.lessonOpenBooks.has(b)) state.lessonOpenBooks.delete(b);
        else state.lessonOpenBooks.add(b);
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-fb-lesson]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.fbLesson;
        state.lessonId = id;
        const catalog = window.QIMO_DEMO_LESSONS || { high: [], middle: [] };
        const all = [...state.customLessons, ...catalog.high, ...catalog.middle];
        const hit = all.find((x) => x.id === id);
        if (hit) {
          state.lessonNodeId = hit.root.id;
          state.lessonOpenBooks.add(hit.book);
        }
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-fb-node]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.lessonNodeId = btn.dataset.fbNode;
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-fb-toggle-ex]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const k = btn.dataset.fbToggleEx;
        if (state.lessonOpenExamples.has(k)) state.lessonOpenExamples.delete(k);
        else state.lessonOpenExamples.add(k);
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-fb-basket]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.fbBasket;
        if (state.basket.has(id)) state.basket.delete(id);
        else state.basket.add(id);
        showToast(state.basket.has(id) ? "✓ 已加入随堂练选题篮" : "已从选题篮移出");
        render({ animate: false });
      }),
    );
    document.getElementById("fb-hide-toc")?.addEventListener("click", () => {
      state.lessonTocHidden = true;
      render({ animate: false });
    });
    document.getElementById("fb-show-toc")?.addEventListener("click", () => {
      state.lessonTocHidden = false;
      render({ animate: false });
    });
    document.getElementById("fb-search")?.addEventListener("input", (e) => {
      state.lessonQuery = e.target.value;
      render({ animate: false });
      const inp = document.getElementById("fb-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    document.getElementById("fb-present-lesson")?.addEventListener("click", () => {
      const catalog = window.QIMO_DEMO_LESSONS || { high: [], middle: [] };
      const all = [...state.customLessons, ...catalog.high, ...catalog.middle];
      const lesson = all.find((x) => x.id === state.lessonId);
      if (!lesson) return;
      const exs = collectExamples(lesson.root).map((ex, i) => ({
        id: `lesson-ex-${i}`,
        type: "新课例题",
        difficulty: "典例",
        knowledge: lesson.title,
        stem: `<strong>【${ex.title}】</strong><br/>${ex.stem}`,
        options: [],
        answer: ex.answer,
        analysis: `${ex.usageTip ? `<strong>破题点拨：</strong>${ex.usageTip}<br/>` : ""}${ex.analysis || ""}`,
      }));
      if (exs.length) openPresentationForQuestions(exs, 0);
      else showToast("本节暂无独立例题，可点击下方题库配题投屏");
    });
    document.getElementById("fb-ai-custom")?.addEventListener("click", () => {
      const id = `ai-polar-${Date.now()}`;
      const newLesson = {
        id,
        stage: state.lessonStage,
        book: "✨ AI 定制微新课",
        chapter: "AI 定制专讲 · 高频二级结论",
        grade: state.lessonStage === "middle" ? "九年级" : "高三",
        title: "极化恒等式与向量数量积最值（AI 定制演示）",
        tags: ["平面向量", "函数与导数"],
        root: {
          id: `${id}-root`,
          kind: "root",
          label: "极化恒等式与向量数量积最值",
          summary: "将难以直接求夹角的两个动向量数量积，转化为「中线平方减去底边一半的平方」，秒解三角形与圆上的向量范围题。",
          formula: "$$\\vec{a}\\cdot\\vec{b} = \\frac{1}{4}\\left[(\\vec{a}+\\vec{b})^2 - (\\vec{a}-\\vec{b})^2\\right] = |PM|^2 - \\frac{1}{4}|AB|^2$$",
          teachingCue: "只要共起点的两个向量终点固定在一条已知长度线段 AB 的两端（M 为 AB 中点），数量积最值立刻退化为点 P 到中点 M 的距离最值！",
          examples: [
            {
              title: "圆上动点向量数量积最值",
              stem: "已知边长为 $2$ 的等边 $\\triangle ABC$，$M$ 为 $BC$ 中点，动点 $P$ 在以 $A$ 为圆心、$1$ 为半径的圆上运动，求 $\\overrightarrow{PB}\\cdot\\overrightarrow{PC}$ 的最小值。",
              answer: "$3 - 2\\sqrt{3}$",
              usageTip: "固定底边 $|BC|=2$，利用极化恒等式转化为求 $|PM|_{\\min}$。",
              analysis: "由极化恒等式 $\\overrightarrow{PB}\\cdot\\overrightarrow{PC} = |PM|^2 - \\dfrac{1}{4}|BC|^2 = |PM|^2 - 1$。在等边 $\\triangle ABC$ 中 $|AM|=\\sqrt{3}$，又 $P$ 在半径为 $1$ 的圆 $A$ 上，故 $|PM|_{\\min} = |AM| - 1 = \\sqrt{3} - 1$，代入得最小值 $(\\sqrt{3}-1)^2 - 1 = 3 - 2\\sqrt{3}$。",
            },
          ],
          children: [
            {
              id: `${id}-c1`,
              kind: "formula",
              label: "三角形中线型极化恒等式",
              summary: "在 $\\triangle PAB$ 中取 $AB$ 中点 $M$，则 $\\overrightarrow{PA}\\cdot\\overrightarrow{PB} = |PM|^2 - |AM|^2$。",
              formula: "$\\overrightarrow{PA}\\cdot\\overrightarrow{PB} = |PM|^2 - |AM|^2$",
            },
            {
              id: `${id}-c2`,
              kind: "pitfall",
              label: "系数 1/4 与向量方向易错辨析",
              summary: "务必确认两向量共起点 P；若为一进一出（如 $\\overrightarrow{AP}\\cdot\\overrightarrow{PB}$），需先提取负号再套用公式。",
            },
          ],
        },
      };
      state.customLessons.unshift(newLesson);
      state.lessonOpenBooks.add("✨ AI 定制微新课");
      state.lessonId = id;
      state.lessonNodeId = newLesson.root.id;
      FX?.triggerBurst(window.innerWidth * 0.5, window.innerHeight * 0.35, 24);
      showToast("✨ 已生成 AI 定制新课《极化恒等式与向量数量积最值》并挂载进左侧目录！");
      render();
    });
  }

  // ---------- 2. AI QUESTION STUDIO DEMO ----------
  function renderStudio(ctx) {
    const { state, esc, renderRich } = ctx;
    ensureV2State(state);

    const modes = [
      { id: "blueprint", icon: "✒️", title: "蓝图原创", desc: "选定考点、题型、难度与高考风格从零原创" },
      { id: "fusion", icon: "🧩", title: "多题融合仿写", desc: "勾选 1–3 道题库好题，跨情境提炼思想原创" },
      { id: "weakness", icon: "🎯", title: "靶向补弱出题", desc: "联动错题本与低储备考点，精准拦截易错盲区" },
      { id: "figure", icon: "📐", title: "带图原创命题", desc: "题目、解析与高清矢量几何/函数/统计图一体出齐" },
    ];
    const kps = ["函数与导数", "圆锥曲线", "概率与统计", "立体几何", "数列", "三角函数", "平面向量"];
    const styles = ["新高考真题风", "压轴双问综合", "二级结论考查", "易错概念辨析", "情景应用题"];

    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">🧪 AI 原创命题工坊 · 三关防翻车核验引擎</div>
          <h1 class="page-title">原创命题工坊</h1>
          <div class="page-sub">支持蓝图原创、多题融合、靶向补弱与带图命题；每道题历经「独立盲解对答案 + Python AST 沙盒数学验算 + 四维评分修订」</div>
        </div>
        <div class="header-actions">
          <button type="button" class="btn" id="st-go-bank">📚 查看题库 (${state.questions.length})</button>
        </div>
      </div>

      <div class="st-mode-grid">
        ${modes
          .map(
            (m) => `
              <button type="button" class="st-mode-card ${state.studioMode === m.id ? "active" : ""}" data-st-mode="${m.id}">
                <strong>${m.icon} ${esc(m.title)}</strong>
                <span>${esc(m.desc)}</span>
              </button>
            `,
          )
          .join("")}
      </div>

      <div class="st-workspace">
        <aside class="panel st-config">
          ${
            state.studioMode === "weakness"
              ? `<div>
                  <div style="font-size:12.5px;font-weight:750;margin-bottom:6px;">🎯 系统诊断薄弱/低储备考点推荐</div>
                  <div class="st-chip-pool">
                    <button type="button" class="st-chip ${state.studioKp === "圆锥曲线" ? "active" : ""}" data-st-kp="圆锥曲线">#圆锥曲线 (储备仅1题)</button>
                    <button type="button" class="st-chip ${state.studioKp === "概率与统计" ? "active" : ""}" data-st-kp="概率与统计">#概率与统计 (高频易错)</button>
                    <button type="button" class="st-chip ${state.studioKp === "函数与导数" ? "active" : ""}" data-st-kp="函数与导数">#函数与导数 (含参漏解)</button>
                  </div>
                </div>`
              : ""
          }

          ${
            state.studioMode === "fusion"
              ? `<div>
                  <div style="font-size:12.5px;font-weight:750;margin-bottom:6px;">🧩 勾选融合参考母题（已选 ${state.studioRefIds.size} 题）</div>
                  <div style="display:flex;flex-direction:column;gap:6px;max-height:145px;overflow-y:auto;">
                    ${state.questions.slice(0, 5).map((rq) => `
                      <button type="button" class="st-mode-card ${state.studioRefIds.has(rq.id) ? "active" : ""}" style="padding:8px 10px;" data-st-ref="${rq.id}">
                        <div style="font-size:11.5px;font-weight:700;">${state.studioRefIds.has(rq.id) ? "✓ " : ""}#${esc(rq.knowledge)} · ${esc(rq.type)}</div>
                        <span style="font-size:11.5px;">${renderRich(rq.stem.slice(0, 48))}…</span>
                      </button>
                    `).join("")}
                  </div>
                </div>`
              : ""
          }

          <div>
            <div style="font-size:12.5px;font-weight:750;margin-bottom:6px;">核心考查知识点</div>
            <div class="st-chip-pool">
              ${kps.map((k) => `<button type="button" class="st-chip ${state.studioKp === k ? "active" : ""}" data-st-kp="${esc(k)}">#${esc(k)}</button>`).join("")}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="modal-field" style="margin:0;">
              <label>目标题型</label>
              <select id="st-type">
                ${["单选题", "多选题", "填空题", "解答题"].map((t) => `<option ${state.studioType === t ? "selected" : ""}>${t}</option>`).join("")}
              </select>
            </div>
            <div class="modal-field" style="margin:0;">
              <label>难度梯度</label>
              <select id="st-diff">
                ${["基础", "中档", "拔高", "压轴"].map((d) => `<option ${state.studioDiff === d ? "selected" : ""}>${d}</option>`).join("")}
              </select>
            </div>
          </div>

          <div>
            <div style="font-size:12.5px;font-weight:750;margin-bottom:6px;">命题风格</div>
            <div class="st-chip-pool">
              ${styles.map((s) => `<button type="button" class="st-chip ${state.studioStyle === s ? "active" : ""}" data-st-style="${esc(s)}">${esc(s)}</button>`).join("")}
            </div>
          </div>

          <label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="st-strict" ${state.studioStrict ? "checked" : ""} />
            <span>启用三关防翻车验算（独立盲解 + Python AST + 四维评分）</span>
          </label>
          <label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="st-fig" ${state.studioAutoFig || state.studioMode === "figure" ? "checked" : ""} />
            <span>自动生成高清 SVG 矢量几何 / 函数 / 统计图</span>
          </label>

          <button type="button" class="btn btn-primary" id="st-run-btn" style="width:100%;justify-content:center;padding:10px;">
            🪄 开始原创命题与三关验算
          </button>

          <div class="st-pipeline-steps" id="st-pipeline" style="display:none;">
            <div class="st-pipe-step" id="st-p1">① 正在按蓝图构思原创题干与 Python 验算断言…</div>
            <div class="st-pipe-step" id="st-p2">② 正在剥离参考答案执行隔离上下文独立盲解…</div>
            <div class="st-pipe-step" id="st-p3">③ 正在运行沙盒 Python AST 数学验算与冲突修订…</div>
            <div class="st-pipe-step" id="st-p4">④ 正在合成四维质量评分卡与高清矢量题图…</div>
          </div>
        </aside>

        <section style="display:flex;flex-direction:column;gap:14px;">
          ${
            !state.studioResults
              ? `<div class="panel" style="padding:36px 28px;text-align:center;">
                  <div style="font-size:34px;margin-bottom:8px;">🧪</div>
                  <h2 style="margin:0 0 8px;font-size:18px;">点击左侧「开始原创命题与三关验算」体验完整防翻车闭环</h2>
                  <p style="margin:0 auto 18px;max-width:560px;color:var(--text-2);font-size:13.5px;">
                    普通大模型直接出数学题容易出现「条件矛盾」或「自己算错却强行圆回来」。柒墨通过隔离答案盲解 + 本地 Python 沙盒数值/符号断言双重把关，未满 80 分自动触发修订后再呈现给老师。
                  </p>
                  <button type="button" class="btn btn-primary" id="st-run-hero">✨ 立即生成一道高三原创好题</button>
                </div>`
              : state.studioResults
                  .map((cand) => {
                    const verifyOpen = state.studioOpenVerify.has(cand.id);
                    return `
                      <article class="st-cand-card">
                        <div class="st-gate-bar">
                          <span class="st-gate-pill">★ 四维评分 ${cand.score} / 100</span>
                          <span class="st-gate-pill">✓ 独立盲解一致 (${esc(cand.blindAnswer)})</span>
                          <span class="st-gate-pill">✓ Python AST 验算通过</span>
                          <span class="st-gate-pill blue">#${esc(cand.knowledge)} · ${esc(cand.type)} · ${esc(cand.difficulty)}</span>
                          ${cand.revised ? `<span class="tag var-badge">经沙盒拦截自动修订</span>` : ""}
                        </div>

                        <div class="q-stem" style="font-size:15px;">${renderRich(cand.stem)}</div>

                        ${
                          cand.svg
                            ? `<div class="q-figure-wrap">
                                ${cand.svg}
                                <div class="q-figure-caption">AI 自动生成矢量示意图（可随题无损入库与导出 Word）</div>
                              </div>`
                            : ""
                        }

                        ${
                          cand.options && cand.options.length
                            ? `<div class="q-options">
                                ${cand.options.map((o, idx) => `<div class="q-option"><span class="opt-letter">${String.fromCharCode(65 + idx)}</span><span>${renderRich(o)}</span></div>`).join("")}
                              </div>`
                            : ""
                        }

                        <div class="q-solution">
                          <div class="q-answer-line">参考答案：${renderRich(cand.answer)}</div>
                          <div>${renderRich(cand.analysis)}</div>
                          <div style="margin-top:8px;font-size:12px;color:var(--primary);font-weight:600;">💡 命题立意：${esc(cand.designNote)}</div>
                        </div>

                        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-sm" data-st-toggle-verify="${cand.id}">
                            ${verifyOpen ? "▴ 收起三关核验日志与 Python 代码" : "▾ 查看盲解核验 · Python 脚本 · 四维评分明细"}
                          </button>
                          <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            ${
                              cand.adopted
                                ? `<span class="status-pill mint">✓ 已采纳入库</span>`
                                : `
                                  <button type="button" class="btn btn-sm btn-soft" data-st-adopt="${cand.id}" data-basket="0">✓ 采纳入库</button>
                                  <button type="button" class="btn btn-sm btn-primary" data-st-adopt="${cand.id}" data-basket="1">🧺 采纳并加入选题篮</button>
                                `
                            }
                          </div>
                        </div>

                        ${
                          verifyOpen
                            ? `<div class="st-verify-drawer">
                                <div><strong>四维评分明细：</strong>严谨性 29/30 · 答案解析一致性 29/30 · 区分度 19/20 · LaTeX 规范度 19/20</div>
                                <div><strong>独立盲解结论：</strong>剥离答案后盲解得 <code>${esc(cand.blindAnswer)}</code>，与定稿标准答案完全吻合。</div>
                                <div><strong>本地沙盒 Python AST 验算断言（禁止任何系统/网络调用）：</strong></div>
                                <pre class="st-code-block">${esc(cand.verifyCode)}</pre>
                              </div>`
                            : ""
                        }
                      </article>
                    `;
                  })
                  .join("")
          }
        </section>
      </div>
    `;
  }

  function mountStudio(ctx) {
    const { state, render, showToast, FX } = ctx;
    document.getElementById("st-go-bank")?.addEventListener("click", () => {
      state.view = "bank";
      render();
    });
    document.querySelectorAll("[data-st-mode]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.studioMode = btn.dataset.stMode;
        if (state.studioMode === "figure") state.studioAutoFig = true;
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-st-kp]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.studioKp = btn.dataset.stKp;
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-st-style]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.studioStyle = btn.dataset.stStyle;
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-st-ref]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.stRef;
        if (state.studioRefIds.has(id)) state.studioRefIds.delete(id);
        else if (state.studioRefIds.size < 3) state.studioRefIds.add(id);
        render({ animate: false });
      }),
    );
    document.getElementById("st-type")?.addEventListener("change", (e) => {
      state.studioType = e.target.value;
    });
    document.getElementById("st-diff")?.addEventListener("change", (e) => {
      state.studioDiff = e.target.value;
    });
    document.getElementById("st-strict")?.addEventListener("change", (e) => {
      state.studioStrict = e.target.checked;
    });
    document.getElementById("st-fig")?.addEventListener("change", (e) => {
      state.studioAutoFig = e.target.checked;
    });

    function runStudioDemo() {
      const pipe = document.getElementById("st-pipeline");
      const btn = document.getElementById("st-run-btn");
      if (pipe) pipe.style.display = "flex";
      if (btn) btn.disabled = true;
      const steps = ["st-p1", "st-p2", "st-p3", "st-p4"];
      steps.forEach((id) => document.getElementById(id)?.classList.remove("active", "done"));

      const advance = (idx) => {
        if (idx > 0) {
          const prev = document.getElementById(steps[idx - 1]);
          prev?.classList.remove("active");
          prev?.classList.add("done");
        }
        if (idx < steps.length) {
          document.getElementById(steps[idx])?.classList.add("active");
          setTimeout(() => advance(idx + 1), 360);
          return;
        }

        const kp = state.studioKp;
        const tpl = STUDIO_CANDIDATE_BANK[kp] || STUDIO_CANDIDATE_BANK["函数与导数"];
        const wantFig = state.studioAutoFig || state.studioMode === "figure";
        const svg = wantFig
          ? STUDIO_VECTOR_SVGS[kp] || (kp === "立体几何" ? window.JIANTI_DEMO_DATA.pyramidSvg : STUDIO_VECTOR_SVGS["函数与导数"])
          : "";
        const candId = `studio-${Date.now()}`;
        state.studioResults = [
          {
            id: candId,
            knowledge: kp,
            type: tpl.overrideOptions ? "单选题" : tpl.type,
            difficulty: state.studioDiff,
            stem: tpl.overrideStem || tpl.stem,
            options: tpl.overrideOptions || tpl.options || [],
            answer: tpl.correctedAnswer,
            analysis: tpl.correctedAnalysis,
            designNote: tpl.designNote,
            blindAnswer: tpl.blindAnswer,
            verifyCode: tpl.verifyCode,
            score: 96,
            revised: kp === "函数与导数" || kp === "圆锥曲线",
            svg,
            adopted: false,
          },
        ];
        state.studioOpenVerify.add(candId);
        FX?.triggerBurst(window.innerWidth * 0.58, window.innerHeight * 0.36, 26);
        showToast("✨ 原创命题完成！盲解与 Python AST 沙盒验算全部通过（评分 96/100）");
        render();
      };
      advance(0);
    }

    document.getElementById("st-run-btn")?.addEventListener("click", runStudioDemo);
    document.getElementById("st-run-hero")?.addEventListener("click", runStudioDemo);

    document.querySelectorAll("[data-st-toggle-verify]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.stToggleVerify;
        if (state.studioOpenVerify.has(id)) state.studioOpenVerify.delete(id);
        else state.studioOpenVerify.add(id);
        render({ animate: false });
      }),
    );
    document.querySelectorAll("[data-st-adopt]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.stAdopt;
        const alsoBasket = btn.dataset.basket === "1";
        const cand = (state.studioResults || []).find((c) => c.id === id);
        if (!cand || cand.adopted) return;
        cand.adopted = true;
        const newQId = `orig-${Date.now()}`;
        state.questions.unshift({
          id: newQId,
          number: "原创",
          type: cand.type,
          difficulty: cand.difficulty,
          grade: "高三",
          knowledge: cand.knowledge,
          source: `AI 原创命题工坊（评分 ${cand.score} · Python验算通过）`,
          stem: cand.stem,
          options: cand.options,
          answer: cand.answer,
          analysis: cand.analysis,
          score: cand.type === "解答题" ? 15 : 5,
          isVariation: true,
        });
        state.expandedSolutions.add(newQId);
        if (alsoBasket) state.basket.add(newQId);
        FX?.triggerBurst(window.innerWidth * 0.55, window.innerHeight * 0.45, 24);
        showToast(alsoBasket ? "✓ 原创题已入库并加入选题篮！" : "✓ 原创题已采纳入库，可前往题库或知识星图查看！");
        render({ animate: false });
      }),
    );
  }

  // ---------- 3. AI HANDWRITING GRADING DEMO ----------
  function renderGrading(ctx) {
    const { state, esc, renderRich } = ctx;
    const remedials = state.questions.filter((q) => q.knowledge === "函数与导数").slice(0, 2);

    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">📸 AI 手写解题批改与步骤诊断 · 题库同考点重练</div>
          <h1 class="page-title">手写解题批改与步骤诊断</h1>
          <div class="page-sub">上传或 ⌘V 粘贴学生手写解答题照片，AI 逐行核算步骤分、精准揪出哪一步分类讨论漏解或变形失误，并秒配 2 道同考点错题重练</div>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-soft" id="hw-present-all">🖥 投屏讲评（错题 + 2 道巩固题）</button>
          <button type="button" class="btn btn-primary" id="hw-add-basket">🧺 将 2 道同考点巩固题加入选题篮</button>
        </div>
      </div>

      <div class="demo-hw-grid">
        <aside class="panel" style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>学生手写答卷原图（含 AI 红笔批注）</strong>
            <span class="status-pill amber">得分 7 / 12 分</span>
          </div>
          ${HANDWRITING_DEMO_SVG}
          <div style="padding:10px 12px;border-radius:10px;background:var(--rose-bg);color:var(--rose);font-size:12.5px;line-height:1.55;">
            <strong>⚠ 关键失分断点（第 2 步 · 分类讨论漏解）：</strong><br/>
            第 2 行直接对参数 $a$ 取对数得 $x = \\ln a$，漏掉了 $a \\le 0$ 时 $f'(x) = e^x - a > 0$ 恒成立、无极小值的重要分支（扣 3 分）。
          </div>
        </aside>

        <section style="display:flex;flex-direction:column;gap:14px;">
          <div class="panel" style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <strong>逐行步骤给分与规范订正（共 4 步 · 满分 12 分）</strong>
              <span class="tag type">#函数与导数 · #含参单调性讨论</span>
            </div>

            <div class="demo-hw-step">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>第 1 步 · 定义域与求导 <span class="tag diff-easy">推导正确</span></span>
                <span style="color:var(--mint);">+3 / 3 分</span>
              </div>
              <div style="font-size:13px;">手写转录：函数的定义域为 $\\mathbf{R}$，求导得 $f'(x) = e^x - a$</div>
            </div>

            <div class="demo-hw-step wrong">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>第 2 步 · 含参零点存在性讨论 <span class="tag diff-boss">分类讨论漏解</span></span>
                <span style="color:var(--rose);">+0 / 3 分</span>
              </div>
              <div style="font-size:13px;color:var(--text-2);">错因诊断：因 $e^x > 0$，仅当 $a > 0$ 时方程 $e^x = a$ 有解 $x = \\ln a$；学生漏写了 $a \\le 0$ 的分支。</div>
              <div style="font-size:12.8px;padding:7px 10px;border-radius:8px;background:var(--primary-soft);">
                <strong>✓ 规范订正：</strong>补充讨论：当 $a \\le 0$ 时，$f'(x) = e^x - a > 0$ 在 $\\mathbf{R}$ 上恒成立，$f(x)$ 在 $(-\\infty,+\\infty)$ 单调递增，无极小值。
              </div>
            </div>

            <div class="demo-hw-step">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>第 3 步 · $a > 0$ 分支单调区间判定 <span class="tag diff-easy">推导正确</span></span>
                <span style="color:var(--mint);">+3 / 3 分</span>
              </div>
              <div style="font-size:13px;">在 $a > 0$ 前提下，$(-\\infty, \\ln a)$ 递减、$(\\ln a, +\\infty)$ 递增判断准确，给满该分支步骤分。</div>
            </div>

            <div class="demo-hw-step partial">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>第 4 步 · 代入求极小值代数化简 <span class="tag diff-mid">计算符号错误</span></span>
                <span style="color:var(--amber);">+1 / 3 分</span>
              </div>
              <div style="font-size:13px;color:var(--text-2);">错因诊断：准确指出极小值点 $x=\\ln a$（得 1 分），但把 $e^{\\ln a} - a\\ln a - 1$ 抄成了 $a + a\\ln a - 1$（扣 2 分）。</div>
              <div style="font-size:12.8px;padding:7px 10px;border-radius:8px;background:var(--primary-soft);">
                <strong>✓ 规范订正：</strong>当 $a > 0$ 时，极小值 $f(\\ln a) = a - a\\ln a - 1$。
              </div>
            </div>
          </div>

          <div class="panel" style="display:flex;flex-direction:column;gap:10px;">
            <strong>🎯 题库自动匹配 2 道同考点巩固重练题（#函数与导数）</strong>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;">
              ${remedials
                .map(
                  (rq, i) => `
                    <div class="fb-example-card">
                      <div style="display:flex;justify-content:space-between;align-items:center;">
                        <span class="tag type">同考点重练 ${i + 1} · ${esc(rq.type)}</span>
                        <span class="tag">${esc(rq.difficulty)}</span>
                      </div>
                      <div style="font-size:13.5px;">${renderRich(rq.stem)}</div>
                      <div style="font-size:12px;color:var(--primary);font-weight:600;">参考答案：${renderRich(rq.answer)}</div>
                    </div>
                  `,
                )
                .join("")}
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function mountGrading(ctx) {
    const { state, showToast, openPresentationForQuestions, render } = ctx;
    const remedials = state.questions.filter((q) => q.knowledge === "函数与导数").slice(0, 2);
    document.getElementById("hw-add-basket")?.addEventListener("click", () => {
      remedials.forEach((q) => state.basket.add(q.id));
      showToast(`🧺 已将 ${remedials.length} 道同考点巩固题加入选题篮！`);
      render({ animate: false });
    });
    document.getElementById("hw-present-all")?.addEventListener("click", () => {
      const origin = {
        id: "hw-origin",
        type: "手写错题讲评",
        difficulty: "拔高",
        knowledge: "函数与导数",
        stem: "已知函数 $f(x) = e^x - ax - 1\\,(a \\in \\mathbf{R})$，讨论 $f(x)$ 的单调区间并求极小值。",
        options: [],
        answer: "① $a \\le 0$ 时在 $\\mathbf{R}$ 上单调递增，无极小值；② $a > 0$ 时在 $(-\\infty,\\ln a)$ 递减、在 $(\\ln a,+\\infty)$ 递增，极小值为 $a - a\\ln a - 1$。",
        analysis: "<strong>全班共性易错警示：</strong>切忌看到 $e^x = a$ 直接写 $x = \\ln a$！必须先按 $a \\le 0$ 与 $a > 0$ 分类讨论，并注意代入化简时的正负号。",
      };
      openPresentationForQuestions([origin, ...remedials], 0);
    });
  }

  // ---------- 4. 8+3+3+5 DIFFICULTY CURVE & MASTER HELPER FOR BUILDER ----------
  function renderDifficultyCurveSvg(pickedQuestions) {
    if (!pickedQuestions || pickedQuestions.length < 2) return "";
    const diffVal = { 基础: 1.25, 中档: 2.3, 拔高: 3.3, 压轴: 3.95 };
    const w = 290, h = 128, padL = 30, padR = 10, padT = 14, padB = 20;
    const iw = w - padL - padR, ih = h - padT - padB;
    const xOf = (i) => padL + (i / Math.max(1, pickedQuestions.length - 1)) * iw;
    const yOf = (v) => padT + ((4.1 - v) / 3.2) * ih;

    const pts = pickedQuestions.map((q, i) => ({
      x: xOf(i),
      y: yOf(diffVal[q.difficulty] || 2.3),
      n: i + 1,
    }));
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const cx = ((pts[i].x + pts[i + 1].x) / 2).toFixed(1);
      d += ` C ${cx} ${pts[i].y.toFixed(1)}, ${cx} ${pts[i + 1].y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
    }
    const area = `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + ih).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + ih).toFixed(1)} Z`;

    return `
      <div class="demo-curve-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <strong style="font-size:12px;">📐 整卷难度波浪曲线</strong>
          <span class="tag type" style="font-size:10.5px;">新高考梯次</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;">
          <text x="24" y="${yOf(3.9)}" font-size="9" text-anchor="end" fill="var(--text-3)">压轴</text>
          <text x="24" y="${yOf(2.3)}" font-size="9" text-anchor="end" fill="var(--text-3)">中档</text>
          <text x="24" y="${yOf(1.25)}" font-size="9" text-anchor="end" fill="var(--text-3)">基础</text>
          <path d="${area}" fill="rgba(75,155,224,0.16)"/>
          <path d="${d}" fill="none" stroke="var(--primary)" stroke-width="2.2" stroke-linecap="round"/>
          ${pts
            .map(
              (p) => `
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="var(--primary)" stroke="#fff" stroke-width="1.3"/>
                <text x="${p.x.toFixed(1)}" y="${h - 5}" font-size="8.5" text-anchor="middle" fill="var(--text-3)">${p.n}</text>
              `,
            )
            .join("")}
        </svg>
      </div>
    `;
  }

  function assembleMaster8335(ctx) {
    const { state, showToast, render, FX } = ctx;
    // Select all balanced questions + auto-supplement 1 AI gap question if not yet added
    if (!state.questions.some((q) => q.id === "master-ai-gap-1")) {
      state.questions.push({
        id: "master-ai-gap-1",
        number: "14",
        type: "填空题",
        difficulty: "拔高",
        grade: "高三",
        knowledge: "圆锥曲线",
        source: "整卷命题大师 · 缺口考点 AI 补题",
        stem: "已知双曲线 $\\dfrac{x^2}{a^2}-\\dfrac{y^2}{b^2}=1\\,(a>0,b>0)$ 的焦点到渐近线的距离等于实轴长，则该双曲线的离心率 $e =$ ______。",
        options: [],
        answer: "$\\sqrt{5}$",
        analysis: "焦点 $(c,0)$ 到渐近线 $bx - ay = 0$ 的距离为 $b$。由题意 $b = 2a$，故 $e = \\sqrt{1 + \\dfrac{b^2}{a^2}} = \\sqrt{5}$。",
        score: 5,
        isVariation: true,
      });
    }
    const order = { 单选题: 0, 多选题: 1, 填空题: 2, 解答题: 3 };
    const diffOrder = { 基础: 0, 中档: 1, 拔高: 2, 压轴: 3 };
    const sorted = [...state.questions].sort(
      (a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || (diffOrder[a.difficulty] ?? 1) - (diffOrder[b.difficulty] ?? 1),
    );
    state.basket = new Set(sorted.map((q) => q.id));
    state.paperTitle = "2026年高三数学新高考标准模拟卷（8+3+3+5 命题大师成套）";
    FX?.triggerBurst(window.innerWidth * 0.5, window.innerHeight * 0.36, 26);
    showToast("📐 已按新高考结构优选题库好题 + AI 补齐圆锥曲线填空缺口，并生成整卷难度波浪曲线！");
    render();
  }

  // ---------- 5. PRESENTER INTERACTIVE TOOLBOX IN DEMO ----------
  function initPresenterToolboxDemo(ctx) {
    const timerBtn = document.getElementById("btn-present-timer");
    const rollBtn = document.getElementById("btn-present-roll");
    const mistakeBtn = document.getElementById("btn-present-mistake");
    const floatBar = document.getElementById("demo-present-timer-bar");
    const digitsEl = document.getElementById("demo-timer-digits");
    const rollCard = document.getElementById("demo-roll-card");
    const rollWinnerEl = document.getElementById("demo-roll-winner");
    if (!timerBtn) return;

    const ROSTER = ["01 林知夏", "02 陈思远", "03 周予安", "04 许清禾", "05 陆星河", "06 苏沐言", "07 沈怀瑾", "08 顾言蹊", "09 程景行", "10 江云舒", "11 谢嘉树", "12 唐婉清"];
    let timerInterval = null;
    let remaining = 300;

    function paintTimer() {
      const m = String(Math.floor(remaining / 60)).padStart(2, "0");
      const s = String(remaining % 60).padStart(2, "0");
      if (digitsEl) digitsEl.textContent = remaining <= 0 ? "时间到！" : `${m}:${s}`;
    }

    function startCountdown(sec) {
      remaining = sec;
      floatBar?.classList.add("show");
      paintTimer();
      clearInterval(timerInterval);
      timerInterval = setInterval(() => {
        remaining = Math.max(0, remaining - 1);
        paintTimer();
        if (remaining <= 0) clearInterval(timerInterval);
      }, 1000);
    }

    timerBtn.addEventListener("click", () => {
      if (floatBar?.classList.contains("show")) {
        clearInterval(timerInterval);
        floatBar.classList.remove("show");
      } else {
        startCountdown(300);
        ctx.showToast("⏱ 已开启 5 分钟随堂练倒计时（可点 +1分 延时）");
      }
    });
    document.getElementById("demo-timer-plus")?.addEventListener("click", () => {
      remaining += 60;
      paintTimer();
    });
    document.getElementById("demo-timer-close")?.addEventListener("click", () => {
      clearInterval(timerInterval);
      floatBar?.classList.remove("show");
    });

    rollBtn?.addEventListener("click", () => {
      rollCard?.classList.toggle("show");
    });
    document.getElementById("demo-roll-close")?.addEventListener("click", () => {
      rollCard?.classList.remove("show");
    });
    document.getElementById("demo-roll-go")?.addEventListener("click", () => {
      if (!rollWinnerEl) return;
      let step = 0;
      const roll = () => {
        step += 1;
        rollWinnerEl.textContent = ROSTER[Math.floor(Math.random() * ROSTER.length)];
        if (step < 10) setTimeout(roll, 45 + step * 12);
      };
      roll();
    });

    mistakeBtn?.addEventListener("click", () => {
      ensureV2State(ctx.state);
      const list = Array.isArray(ctx.state.presentList) && ctx.state.presentList.length ? ctx.state.presentList : ctx.state.questions;
      const cur = list[ctx.state.presentIndex];
      if (!cur) return;
      if (ctx.state.presentMistakes.has(cur.id)) {
        ctx.state.presentMistakes.delete(cur.id);
        mistakeBtn.textContent = `☆ 当堂易错 (${ctx.state.presentMistakes.size})`;
        ctx.showToast("已取消本题当堂易错标记");
      } else {
        ctx.state.presentMistakes.add(cur.id);
        mistakeBtn.textContent = `★ 已标易错 (${ctx.state.presentMistakes.size})`;
        ctx.showToast(`★ 已勾选为全班易错题（本堂累计 ${ctx.state.presentMistakes.size} 题，完整版一键汇入错题本）`);
      }
    });
  }

  window.QimoDemoV2 = {
    ensureV2State,
    renderLessons,
    mountLessons,
    renderStudio,
    mountStudio,
    renderGrading,
    mountGrading,
    renderDifficultyCurveSvg,
    assembleMaster8335,
    initPresenterToolboxDemo,
  };
})();
