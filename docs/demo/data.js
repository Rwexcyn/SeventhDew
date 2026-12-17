window.JIANTI_DEMO_DATA = {
  paperSets: [
    {
      id: "set-1",
      title: "2026年春季高三数学综合模拟卷（演示套一）",
      grade: "高三",
      subject: "数学",
      pagesDone: 18,
      pagesTotal: 18,
      approved: 19,
      total: 19,
      status: "approved",
      updatedAt: "今天 10:26",
      docs: [
        { name: "2026春季高三数学模拟卷（一）原卷.docx", role: "paper", note: "OMML 公式无损提取 · 19 题" },
        { name: "2026春季高三数学模拟卷（一）全解析.docx", role: "answer", note: "0 Token 秒速对齐 · 含 2 张解析配图" },
      ],
    },
    {
      id: "set-2",
      title: "2026年高二立体几何与空间向量专题测试卷",
      grade: "高二",
      subject: "数学",
      pagesDone: 12,
      pagesTotal: 12,
      approved: 14,
      total: 14,
      status: "approved",
      updatedAt: "昨天 20:20",
      docs: [
        { name: "立体几何与空间向量专题原卷.docx", role: "paper", note: "14 题 · 含 4 张矢量多面体图" },
        { name: "立体几何专题参考答案与解析.docx", role: "answer", note: "0 Token 无损对齐 · 100% 通过" },
      ],
    },
    {
      id: "set-3",
      title: "2026年高三函数与导数压轴突破套卷",
      grade: "高三",
      subject: "数学",
      pagesDone: 16,
      pagesTotal: 16,
      approved: 17,
      total: 19,
      status: "reviewing",
      updatedAt: "昨天 18:45",
      docs: [
        { name: "函数与导数压轴卷原卷.pdf", role: "paper", note: "16 页跨页自动合并 · 19 题" },
        { name: "函数与导数压轴卷纯答案表.docx", role: "answer", note: "横向答案表自动展开 · 剩 2 题待人工确认" },
      ],
    },
    {
      id: "set-4",
      title: "2026年高一三角函数与平面向量期中测评",
      grade: "高一",
      subject: "数学",
      pagesDone: 14,
      pagesTotal: 14,
      approved: 19,
      total: 19,
      status: "approved",
      updatedAt: "12/15 22:30",
      docs: [
        { name: "高一三角与向量期中卷.docx", role: "paper", note: "19 题 · MathType 公式直读" },
        { name: "高一三角与向量期中全解析.docx", role: "answer", note: "4 路并发规范化 · 10.3s 完结" },
      ],
    },
    {
      id: "set-5",
      title: "2026年高二数列与圆锥曲线周测卷",
      grade: "高二",
      subject: "数学",
      pagesDone: 10,
      pagesTotal: 10,
      approved: 12,
      total: 12,
      status: "approved",
      updatedAt: "12/14 19:12",
      docs: [
        { name: "数列与圆锥曲线周测.docx", role: "paper", note: "12 题 · 自动识别难度标签" },
        { name: "数列与圆锥曲线答案解析.docx", role: "answer", note: "0 Token 无损提取 · 已入库" },
      ],
    },
  ],

  savedPapers: [
    {
      id: "paper-1",
      title: "高三数学第 12 周滚动周测（函数 · 三角 · 立体几何）",
      kind: "组卷作品",
      scope: "高三 · 数学",
      count: 10,
      status: "已导出 Word / PDF",
      updatedAt: "昨天 21:05",
    },
    {
      id: "paper-2",
      title: "立体几何建系与线面角专项精讲讲义",
      kind: "组卷作品",
      scope: "高二 · 数学",
      count: 6,
      status: "已保存草稿",
      updatedAt: "12/15 16:40",
    },
  ],

  pyramidSvg: `<svg viewBox="0 0 320 220" width="290" height="200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="四棱锥 P-ABCD 矢量示意图">
    <defs>
      <linearGradient id="pyrFace" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#4b9be0" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#4b9be0" stop-opacity="0.03"/>
      </linearGradient>
    </defs>
    <!-- 侧面浅淡填充 -->
    <polygon points="88,36 88,162 192,188 264,136" fill="url(#pyrFace)"/>
    <!-- 隐藏棱（虚线） -->
    <line x1="88" y1="162" x2="160" y2="112" stroke="#5b84ad" stroke-width="1.5" stroke-dasharray="5 4"/>
    <line x1="160" y1="112" x2="264" y2="136" stroke="#5b84ad" stroke-width="1.5" stroke-dasharray="5 4"/>
    <line x1="88" y1="36" x2="160" y2="112" stroke="#5b84ad" stroke-width="1.5" stroke-dasharray="5 4"/>
    <!-- 辅助对角线 AC, BD 与中位线 OE -->
    <line x1="88" y1="162" x2="264" y2="136" stroke="#4b9be0" stroke-width="1.4" stroke-dasharray="4 3"/>
    <line x1="192" y1="188" x2="160" y2="112" stroke="#9ab5d1" stroke-width="1.2" stroke-dasharray="3 3"/>
    <line x1="176" y1="149" x2="124" y2="74" stroke="#16a078" stroke-width="1.9" stroke-dasharray="4 3"/>
    <line x1="88" y1="162" x2="124" y2="74" stroke="#4b9be0" stroke-width="1.5" stroke-dasharray="4 3"/>
    <line x1="264" y1="136" x2="124" y2="74" stroke="#4b9be0" stroke-width="1.5" stroke-dasharray="4 3"/>
    <!-- 可见棱（实线） -->
    <line x1="88" y1="36" x2="88" y2="162" stroke="#1e3c5c" stroke-width="2.1"/>
    <line x1="88" y1="162" x2="192" y2="188" stroke="#1e3c5c" stroke-width="2.1"/>
    <line x1="192" y1="188" x2="264" y2="136" stroke="#1e3c5c" stroke-width="2.1"/>
    <line x1="88" y1="36" x2="192" y2="188" stroke="#1e3c5c" stroke-width="2.1"/>
    <line x1="88" y1="36" x2="264" y2="136" stroke="#1e3c5c" stroke-width="2.1"/>
    <!-- 直角标记 PA ⊥ AB -->
    <polyline points="88,150 98,153 98,164" fill="none" stroke="#4b9be0" stroke-width="1.4"/>
    <!-- 顶点圆点 -->
    <circle cx="88" cy="36" r="3" fill="#1e3c5c"/>
    <circle cx="88" cy="162" r="3" fill="#1e3c5c"/>
    <circle cx="192" cy="188" r="3" fill="#1e3c5c"/>
    <circle cx="264" cy="136" r="3" fill="#1e3c5c"/>
    <circle cx="160" cy="112" r="2.8" fill="#5b84ad"/>
    <circle cx="124" cy="74" r="3.4" fill="#16a078"/>
    <circle cx="176" cy="149" r="3.2" fill="#16a078"/>
    <!-- 字母标注 -->
    <text x="74" y="34" font-size="14" font-weight="700" font-style="italic" fill="#1e3c5c">P</text>
    <text x="70" y="172" font-size="14" font-weight="700" font-style="italic" fill="#1e3c5c">A</text>
    <text x="192" y="206" font-size="14" font-weight="700" font-style="italic" fill="#1e3c5c">B</text>
    <text x="272" y="140" font-size="14" font-weight="700" font-style="italic" fill="#1e3c5c">C</text>
    <text x="164" y="106" font-size="13.5" font-weight="700" font-style="italic" fill="#5b84ad">D</text>
    <text x="129" y="72" font-size="13.5" font-weight="700" font-style="italic" fill="#16a078">E</text>
    <text x="180" y="164" font-size="13" font-weight="700" font-style="italic" fill="#16a078">O</text>
  </svg>`,

  questions: [
    {
      id: "q1",
      number: "1",
      type: "单选题",
      difficulty: "基础",
      grade: "高三",
      knowledge: "函数与导数",
      source: "2026春季高三数学模拟卷（一）",
      stem: "已知集合 $A = \\{x \\mid x^2 - 3x - 4 \\le 0\\}$，$B = \\{x \\mid \\ln(x - 1) > 0\\}$，则 $A \\cap B =$",
      options: ["$(1, 4]$", "$(2, 4]$", "$[-1, 2)$", "$(2, 4)$"],
      answer: "B",
      analysis: "由 $x^2 - 3x - 4 \\le 0$ 解得 $A = [-1, 4]$；由 $\\ln(x - 1) > 0 = \\ln 1$ 得 $x - 1 > 1$，即 $B = (2, +\\infty)$。因此 $A \\cap B = (2, 4]$，故选 **B**。",
      score: 5,
      variation: {
        stem: "已知集合 $A = \\{x \\mid x^2 - 2x - 8 \\le 0\\}$，$B = \\{x \\mid \\log_2(x - 1) > 1\\}$，则 $A \\cap B =$",
        options: ["$(2, 4]$", "$(3, 4]$", "$[-2, 3)$", "$(3, 4)$"],
        answer: "B",
        analysis: "由 $x^2 - 2x - 8 \\le 0$ 得 $A = [-2, 4]$；由 $\\log_2(x - 1) > 1$ 得 $x - 1 > 2$，即 $B = (3, +\\infty)$，故 $A \\cap B = (3, 4]$，选 **B**。",
      },
    },
    {
      id: "q2",
      number: "4",
      type: "单选题",
      difficulty: "中档",
      grade: "高一",
      knowledge: "三角函数",
      source: "高一三角函数与平面向量期中测评",
      stem: "已知 $\\sin\\left(\\alpha + \\dfrac{\\pi}{6}\\right) = \\dfrac{1}{3}$，则 $\\cos\\left(2\\alpha - \\dfrac{2\\pi}{3}\\right) =$",
      options: ["$\\dfrac{7}{9}$", "$-\\dfrac{7}{9}$", "$\\dfrac{2}{9}$", "$-\\dfrac{2}{9}$"],
      answer: "B",
      analysis: "记 $\\theta = \\alpha + \\dfrac{\\pi}{6}$，则 $2\\alpha - \\dfrac{2\\pi}{3} = 2\\theta - \\pi$。由诱导公式与二倍角公式得：$$\\cos\\left(2\\alpha - \\frac{2\\pi}{3}\\right) = \\cos(2\\theta - \\pi) = -\\cos 2\\theta = 2\\sin^2\\theta - 1 = 2\\times\\frac{1}{9} - 1 = -\\frac{7}{9}$$故选 **B**。",
      score: 5,
      variation: {
        stem: "已知 $\\cos\\left(\\alpha - \\dfrac{\\pi}{4}\\right) = \\dfrac{1}{4}$，则 $\\sin 2\\alpha =$",
        options: ["$-\\dfrac{7}{8}$", "$\\dfrac{7}{8}$", "$-\\dfrac{3}{4}$", "$\\dfrac{3}{4}$"],
        answer: "A",
        analysis: "注意到 $2\\alpha = 2\\left(\\alpha - \\dfrac{\\pi}{4}\\right) + \\dfrac{\\pi}{2}$，故 $\\sin 2\\alpha = \\cos\\left(2\\alpha - \\dfrac{\\pi}{2}\\right) = 2\\cos^2\\left(\\alpha - \\dfrac{\\pi}{4}\\right) - 1 = \\dfrac{2}{16} - 1 = -\\dfrac{7}{8}$，选 **A**。",
      },
    },
    {
      id: "q3",
      number: "5",
      type: "单选题",
      difficulty: "中档",
      grade: "高二",
      knowledge: "数列",
      source: "高二数列与圆锥曲线周测卷",
      stem: "已知等差数列 $\\{a_n\\}$ 的前 $n$ 项和为 $S_n$，若 $a_3 + a_7 = 12$，则 $S_9 =$",
      options: ["$36$", "$45$", "$54$", "$72$"],
      answer: "C",
      analysis: "在等差数列中，由下标和性质知 $a_1 + a_9 = a_3 + a_7 = 12$，因此：$$S_9 = \\frac{9(a_1 + a_9)}{2} = \\frac{9 \\times 12}{2} = 54$$故选 **C**。",
      score: 5,
      variation: {
        stem: "已知等差数列 $\\{a_n\\}$ 的前 $n$ 项和为 $S_n$，若 $a_2 + a_{10} = 16$，则 $S_{11} =$",
        options: ["$64$", "$77$", "$88$", "$96$"],
        answer: "C",
        analysis: "由 $a_1 + a_{11} = a_2 + a_{10} = 16$，得 $S_{11} = \\dfrac{11 \\times 16}{2} = 88$，选 **C**。",
      },
    },
    {
      id: "q4",
      number: "7",
      type: "单选题",
      difficulty: "拔高",
      grade: "高二",
      knowledge: "圆锥曲线",
      source: "高二数列与圆锥曲线周测卷",
      stem: "已知椭圆 $C:\\dfrac{x^2}{a^2}+\\dfrac{y^2}{b^2}=1\\,(a>b>0)$ 的左、右焦点分别为 $F_1,F_2$，点 $P$ 在 $C$ 上且 $PF_1\\perp PF_2$，$\\angle PF_1F_2=30^\\circ$，则椭圆 $C$ 的离心率 $e =$",
      options: ["$\\sqrt{3}-1$", "$\\dfrac{\\sqrt{3}-1}{2}$", "$\\sqrt{2}-1$", "$\\dfrac{\\sqrt{6}-\\sqrt{2}}{2}$"],
      answer: "A",
      analysis: "在 $\\mathrm{Rt}\\triangle PF_1F_2$ 中，$|F_1F_2|=2c$，$\\angle PF_1F_2=30^\\circ$，故 $|PF_2|=c$，$|PF_1|=\\sqrt{3}c$。由椭圆定义得 $2a = |PF_1| + |PF_2| = (\\sqrt{3}+1)c$，所以：$$e = \\frac{2c}{2a} = \\frac{2}{\\sqrt{3}+1} = \\sqrt{3}-1$$故选 **A**。",
      score: 5,
      variation: {
        stem: "已知椭圆 $C:\\dfrac{x^2}{a^2}+\\dfrac{y^2}{b^2}=1\\,(a>b>0)$ 的左、右焦点为 $F_1,F_2$，若 $C$ 上存在点 $P$ 满足 $PF_1\\perp PF_2$ 且 $|PF_1|=|PF_2|$，则离心率 $e =$",
        options: ["$\\dfrac{\\sqrt{2}}{2}$", "$\\dfrac{\\sqrt{3}}{2}$", "$\\sqrt{2}-1$", "$\\dfrac{1}{2}$"],
        answer: "A",
        analysis: "此时 $\\triangle PF_1F_2$ 为等腰直角三角形，$|PF_1|=|PF_2|=\\sqrt{2}c$，故 $2a=2\\sqrt{2}c \\Rightarrow e = \\dfrac{\\sqrt{2}}{2}$，选 **A**。",
      },
    },
    {
      id: "q5",
      number: "9",
      type: "多选题",
      difficulty: "拔高",
      grade: "高三",
      knowledge: "函数与导数",
      source: "高三函数与导数压轴突破套卷",
      stem: "已知函数 $f(x) = x^3 - 3x + 1$，则下列说法正确的是",
      options: [
        "$f(x)$ 在 $(-1, 1)$ 上单调递减",
        "$f(x)$ 的极大值为 $3$",
        "$f(x)$ 共有 $3$ 个零点",
        "曲线 $y = f(x)$ 在 $x = 0$ 处的切线方程为 $y = 3x + 1$",
      ],
      answer: "ABC",
      analysis: "求导得 $f'(x) = 3x^2 - 3 = 3(x-1)(x+1)$。当 $x\\in(-1,1)$ 时 $f'(x)<0$，A 正确；极大值 $f(-1) = 3$，极小值 $f(1) = -1$，B 正确；因极大值大于 $0$、极小值小于 $0$ 且两端趋于 $\\pm\\infty$，共有 $3$ 个零点，C 正确；在 $x=0$ 处 $f'(0)=-3$，切线应为 $y=-3x+1$，D 错误。故选 **ABC**。",
      score: 6,
      variation: {
        stem: "已知函数 $g(x) = x^3 - 12x + 2$，则下列说法正确的是",
        options: [
          "$g(x)$ 在 $(-2, 2)$ 上单调递减",
          "$g(x)$ 的极大值为 $18$",
          "$g(x)$ 共有 $3$ 个零点",
          "$g(x)$ 的极小值为 $-10$",
        ],
        answer: "ABC",
        analysis: "$g'(x)=3(x-2)(x+2)$，极大值 $g(-2)=18$，极小值 $g(2)=-14$，故 A、B、C 正确，D 错误。",
      },
    },
    {
      id: "q6",
      number: "10",
      type: "多选题",
      difficulty: "基础",
      grade: "高三",
      knowledge: "概率与统计",
      source: "2026春季高三数学模拟卷（一）",
      stem: "某次数学测验中，高三（1）班学生成绩 $X$ 近似服从正态分布 $N(110, 10^2)$，已知 $P(100 \\le X \\le 120) \\approx 0.6827$，则下列说法正确的是",
      options: [
        "成绩均值 $\\mu = 110$，标准差 $\\sigma = 10$",
        "$P(X > 110) = 0.5$",
        "$P(X > 120) \\approx 0.15865$",
        "$P(X < 100) > 0.2$",
      ],
      answer: "ABC",
      analysis: "由 $X\\sim N(110,10^2)$ 知 $\\mu=110,\\sigma=10$，A、B 正确；由对称性得 $P(X>120)=P(X<100)=\\dfrac{1-0.6827}{2}=0.15865<0.2$，故 C 正确、D 错误。选 **ABC**。",
      score: 6,
    },
    {
      id: "q7",
      number: "12",
      type: "填空题",
      difficulty: "中档",
      grade: "高一",
      knowledge: "平面向量",
      source: "高一三角函数与平面向量期中测评",
      stem: "已知向量 $\\vec{a} = (1, 2)$，$\\vec{b} = (m, -1)$，若 $\\vec{a} \\perp (\\vec{a} - 2\\vec{b})$，则实数 $m =$ ______。",
      options: [],
      answer: "$\\dfrac{9}{2}$",
      analysis: "由垂直条件得 $\\vec{a}\\cdot(\\vec{a} - 2\\vec{b}) = |\\vec{a}|^2 - 2\\vec{a}\\cdot\\vec{b} = 0$。代入 $|\\vec{a}|^2 = 5$，$\\vec{a}\\cdot\\vec{b} = m - 2$，得 $5 - 2(m - 2) = 0 \\Rightarrow m = \\dfrac{9}{2}$。",
      score: 5,
    },
    {
      id: "q8",
      number: "13",
      type: "填空题",
      difficulty: "拔高",
      grade: "高三",
      knowledge: "函数与导数",
      source: "高三函数与导数压轴突破套卷",
      stem: "若曲线 $y = e^x + ax$ 在点 $(0, 1)$ 处的切线与直线 $2x - y + 3 = 0$ 垂直，则实数 $a =$ ______。",
      options: [],
      answer: "$-\\dfrac{3}{2}$",
      analysis: "求导得 $y' = e^x + a$，在 $x=0$ 处切线斜率为 $k = 1 + a$。直线 $2x - y + 3 = 0$ 斜率为 $2$，由两线垂直得 $2(1 + a) = -1$，解得 $a = -\\dfrac{3}{2}$。",
      score: 5,
    },
    {
      id: "q9",
      number: "16",
      type: "解答题",
      difficulty: "压轴",
      grade: "高二",
      knowledge: "立体几何",
      source: "高二立体几何与空间向量专题测试卷",
      stem: "如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是边长为 $2$ 的正方形，$PA \\perp$ 平面 $ABCD$，$PA = 2$，$E$ 为 $PD$ 的中点。<br/>(1) 求证：$PB \\parallel$ 平面 $ACE$；<br/>(2) 求直线 $PC$ 与平面 $ACE$ 所成角的正弦值。",
      hasFigure: true,
      figureCaption: "通用多面体矢量模板（自动虚线遮挡 + 辅助线 OE 标注）",
      options: [],
      answer: "(1) 见证明；(2) $\\dfrac{1}{3}$",
      analysis: "**(1) 证明：**连接 $BD$ 交 $AC$ 于点 $O$，连接 $OE$。因为底面 $ABCD$ 为正方形，所以 $O$ 为 $BD$ 中点；又 $E$ 为 $PD$ 中点，故在 $\\triangle PBD$ 中 $OE \\parallel PB$。由于 $OE \\subset$ 平面 $ACE$，$PB \\not\\subset$ 平面 $ACE$，所以 $PB \\parallel$ 平面 $ACE$。<br/>**(2) 解：**以 $A$ 为坐标原点，$AB,AD,AP$ 所在直线分别为 $x,y,z$ 轴建立空间直角坐标系，则 $A(0,0,0),C(2,2,0),P(0,0,2),E(0,1,1)$。得 $\\overrightarrow{AC}=(2,2,0)$，$\\overrightarrow{AE}=(0,1,1)$，$\\overrightarrow{PC}=(2,2,-2)$。设平面 $ACE$ 的法向量为 $\\vec{n}=(x,y,z)$，由 $\\begin{cases}2x+2y=0\\\\y+z=0\\end{cases}$ 取 $\\vec{n}=(1,-1,1)$。记所求线面角为 $\\theta$，则：$$\\sin\\theta = \\frac{|\\vec{n}\\cdot\\overrightarrow{PC}|}{|\\vec{n}||\\overrightarrow{PC}|} = \\frac{|2-2-2|}{\\sqrt{3}\\cdot 2\\sqrt{3}} = \\frac{1}{3}$$",
      score: 15,
    },
    {
      id: "q10",
      number: "17",
      type: "解答题",
      difficulty: "压轴",
      grade: "高二",
      knowledge: "数列",
      source: "高二数列与圆锥曲线周测卷",
      stem: "已知数列 $\\{a_n\\}$ 满足 $a_1 = 1$，$a_{n+1} = 2a_n + 1\\,(n\\in\\mathbf{N}^*)$。<br/>(1) 证明 $\\{a_n + 1\\}$ 是等比数列，并求 $\\{a_n\\}$ 的通项公式；<br/>(2) 求数列 $\\{n(a_n + 1)\\}$ 的前 $n$ 项和 $T_n$。",
      options: [],
      answer: "(1) $a_n = 2^n - 1$；(2) $T_n = (n-1)\\cdot 2^{n+1} + 2$",
      analysis: "**(1)** 由 $a_{n+1} = 2a_n + 1$ 两边加 $1$ 得 $a_{n+1} + 1 = 2(a_n + 1)$，且 $a_1 + 1 = 2 \\ne 0$，故 $\\{a_n + 1\\}$ 是以 $2$ 为首项、$2$ 为公比的等比数列，因此 $a_n + 1 = 2^n \\Rightarrow a_n = 2^n - 1$。<br/>**(2)** $T_n = 1\\cdot 2 + 2\\cdot 2^2 + \\cdots + n\\cdot 2^n$，两边同乘 $2$ 后错位相减：$$T_n = 2T_n - T_n = n\\cdot 2^{n+1} - (2 + 2^2 + \\cdots + 2^n) = n\\cdot 2^{n+1} - (2^{n+1} - 2) = (n - 1)\\cdot 2^{n+1} + 2$$",
      score: 15,
    },
  ],
};
