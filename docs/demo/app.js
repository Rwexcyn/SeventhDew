(() => {
  const DATA = window.JIANTI_DEMO_DATA;
  const FX = window.DemoEffects;
  const FEATURES = window.DemoFeatures;
  const V2 = window.QimoDemoV2;
  const state = {
    view: "lessons",
    visualStyle: "vivid",
    theme: "light",
    paperSets: structuredClone(DATA.paperSets),
    savedPapers: structuredClone(DATA.savedPapers),
    questions: structuredClone(DATA.questions),
    expandedSets: new Set(["set-1"]),
    setFilter: "all",
    setSearch: "",
    kp: "ALL",
    qSearch: "",
    qType: "全部",
    qDiff: "全部",
    showOptions: true,
    expandedSolutions: new Set(["q9"]),
    basket: new Set(["q2", "q5", "q9", "q10"]),
    paperMode: "student",
    paperTitle: "高三数学滚动精选周测（晴空蓝演示卷）",
    papersTab: "all",
    presentIndex: 0,
    presentShowSol: false,
    presentFontSize: 22,
    presentDark: false,
    presentList: null,
    editingId: null,
    variationTargetId: null,
    starMapSelected: "函数与导数",
    starMapFilter: "all",
    mathLabModule: "function",
    factoryTopicId: "deriv",
    factoryPreviewTab: "teacher",
    factoryPptDark: false,
    factorySlideIdx: 0,
    backups: [
      {
        id: "snap-init",
        note: "演示题库初始快照",
        target: "local",
        createdAt: "刚刚",
        hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        verified: true,
        questions: structuredClone(DATA.questions),
        paperSets: structuredClone(DATA.paperSets),
        basket: ["q2", "q5", "q9", "q10"],
      },
    ],
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function renderRich(text) {
    return esc(text)
      .replaceAll("&lt;br/&gt;", "<br/>")
      .replaceAll("&lt;br&gt;", "<br/>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  function typesetMath(el) {
    if (typeof window.renderMathInElement === "function" && el) {
      window.renderMathInElement(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false },
        ],
        throwOnError: false,
      });
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function diffClass(diff) {
    return {
      基础: "diff-easy",
      中档: "diff-mid",
      拔高: "diff-hard",
      压轴: "diff-boss",
    }[diff] || "diff-mid";
  }

  function applyThemeClasses(theme) {
    state.theme = theme;
    if (theme === "light") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    $$(".theme-btn").forEach((b) => b.classList.toggle("active", b.dataset.theme === theme));
    FX?.setTheme(theme);
  }

  function setTheme(theme, triggerEvent) {
    if (
      theme === state.theme ||
      !FX?.isEnabled() ||
      typeof document.startViewTransition !== "function" ||
      !triggerEvent
    ) {
      applyThemeClasses(theme);
      return;
    }
    const x = triggerEvent.clientX ?? window.innerWidth / 2;
    const y = triggerEvent.clientY ?? window.innerHeight / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );
    const transition = document.startViewTransition(() => {
      applyThemeClasses(theme);
    });
    transition.ready.then(() => {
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
    }).catch(() => {});
  }

  function updateFxButton() {
    const btn = $("#btn-toggle-fx");
    if (!btn || !FX) return;
    const on = FX.isEnabled();
    btn.textContent = on ? "✨ 动效开" : "✨ 动效关";
    btn.classList.toggle("is-off", !on);
  }

  function updateNavCounts() {
    $("#nav-count-workbench").textContent = state.paperSets.length;
    $("#nav-count-bank").textContent = state.questions.length;
    $("#nav-count-papers").textContent = state.paperSets.length + state.savedPapers.length;
    $("#nav-count-builder").textContent = state.basket.size;
    const bk = $("#nav-count-backups");
    if (bk) bk.textContent = state.backups.length;
  }

  function activePresentList() {
    return Array.isArray(state.presentList) && state.presentList.length ? state.presentList : state.questions;
  }

  function openPresentationForQuestions(list, startIndex = 0) {
    state.presentList = list && list.length ? list : null;
    state.presentIndex = Math.max(0, startIndex);
    state.presentShowSol = false;
    $("#present-overlay").classList.add("open");
    renderPresentation();
  }

  function applyVisualStyle(vstyle) {
    state.visualStyle = vstyle === "minimal" ? "minimal" : "vivid";
    document.documentElement.setAttribute("data-visual-style", state.visualStyle);
    $$("[data-vstyle]").forEach((b) => b.classList.toggle("active", b.dataset.vstyle === state.visualStyle));
  }

  function setVisualStyle(vstyle, triggerEvent) {
    if (
      vstyle === state.visualStyle ||
      !FX?.isEnabled() ||
      typeof document.startViewTransition !== "function" ||
      !triggerEvent
    ) {
      applyVisualStyle(vstyle);
      showToast(vstyle === "minimal" ? "— 已切换为「简约风格」（克制扁平，专注阅题）" : "✨ 已切换为「炫彩风格」（清透毛玻璃与晨露微光）");
      return;
    }
    const x = triggerEvent.clientX ?? window.innerWidth / 2;
    const y = triggerEvent.clientY ?? window.innerHeight / 2;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = document.startViewTransition(() => {
      applyVisualStyle(vstyle);
    });
    transition.updateCallbackDone?.catch(() => applyVisualStyle(vstyle));
    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius.toFixed(1)}px at ${x}px ${y}px)`],
        },
        { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    showToast(vstyle === "minimal" ? "— 已切换为「简约风格」" : "✨ 已切换为「炫彩风格」");
  }

  function getFeatureCtx() {
    return {
      state,
      esc,
      renderRich,
      typesetMath,
      showToast,
      render,
      setTheme,
      setVisualStyle,
      openPresentationForQuestions,
      FX,
    };
  }

  function render(options = { animate: true }) {
    const animate = options.animate !== false;
    FEATURES?.cleanupActiveView();
    updateNavCounts();
    $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.view === state.view));
    const main = $("#main-view");
    const fCtx = getFeatureCtx();
    if (state.view === "workbench") main.innerHTML = renderWorkbench();
    else if (state.view === "bank") main.innerHTML = renderBank();
    else if (state.view === "lessons" && V2) main.innerHTML = V2.renderLessons(fCtx);
    else if (state.view === "studio" && V2) main.innerHTML = V2.renderStudio(fCtx);
    else if (state.view === "grading" && V2) main.innerHTML = V2.renderGrading(fCtx);
    else if (state.view === "starmap" && FEATURES) main.innerHTML = FEATURES.renderStarMap(fCtx);
    else if (state.view === "factory" && FEATURES) main.innerHTML = FEATURES.renderFactory(fCtx);
    else if (state.view === "mathlab" && FEATURES) main.innerHTML = FEATURES.renderMathLab(fCtx);
    else if (state.view === "papers") main.innerHTML = renderPapers();
    else if (state.view === "builder") main.innerHTML = renderBuilder();
    else if (state.view === "backups" && FEATURES) main.innerHTML = FEATURES.renderBackups(fCtx);

    main.classList.remove("view-enter");
    if (animate && state.visualStyle !== "minimal" && (!FX || FX.isEnabled())) {
      const staggerNodes = main.querySelectorAll(".q-card, .kpi-card, .data-table tbody tr.main-row, .tf-topic-card, .bk-stat-card");
      staggerNodes.forEach((el, idx) => {
        el.style.setProperty("--stagger-i", String(Math.min(idx, 8)));
      });
      void main.offsetWidth;
      main.classList.add("view-enter");
      FX?.animateNumbers(main);
    }

    if (state.visualStyle !== "minimal") FX?.attachCardSpotlights(main);
    if (state.view === "lessons" && V2) V2.mountLessons(fCtx);
    else if (state.view === "studio" && V2) V2.mountStudio(fCtx);
    else if (state.view === "grading" && V2) V2.mountGrading(fCtx);
    else if (state.view === "starmap" && FEATURES) FEATURES.mountStarMap(fCtx);
    else if (state.view === "factory" && FEATURES) FEATURES.mountFactory(fCtx);
    else if (state.view === "mathlab" && FEATURES) FEATURES.mountMathLab(fCtx);
    else if (state.view === "backups" && FEATURES) FEATURES.mountBackups(fCtx);
    else bindViewEvents();
    typesetMath(main);
  }

  // ---------- 1. WORKBENCH ----------
  function renderWorkbench() {
    const reviewingCount = state.paperSets.filter((s) => s.status === "reviewing").length;
    const approvedCount = state.paperSets.filter((s) => s.status === "approved").length;
    const nearDoneCount = state.paperSets.filter((s) => s.status === "reviewing" && s.total - s.approved <= 3).length;

    const filtered = state.paperSets.filter((s) => {
      if (state.setFilter === "reviewing" && s.status !== "reviewing") return false;
      if (state.setFilter === "near" && !(s.status === "reviewing" && s.total - s.approved <= 3)) return false;
      if (state.setFilter === "approved" && s.status !== "approved") return false;
      if (state.setSearch && !s.title.toLowerCase().includes(state.setSearch.toLowerCase())) return false;
      return true;
    });

    const rows = filtered
      .map((s) => {
        const expanded = state.expandedSets.has(s.id);
        const pagePct = Math.round((s.pagesDone / s.pagesTotal) * 100);
        const appPct = Math.round((s.approved / s.total) * 100);
        const isDone = s.status === "approved";
        return `
          <tr class="main-row">
            <td style="width:36px;">
              <button class="set-expand-btn" data-toggle-set="${s.id}" title="展开套内文件">${expanded ? "▾" : "▸"}</button>
            </td>
            <td>
              <div class="set-title">${esc(s.title)}</div>
              <div class="set-meta">${s.docs.length} 份文件 · 自动配对原卷与解析</div>
            </td>
            <td style="white-space:nowrap;">${esc(s.grade)} · ${esc(s.subject)}</td>
            <td>
              <div class="progress-box">
                <div class="progress-label">${s.pagesDone}/${s.pagesTotal} 页</div>
                <div class="progress-track"><div class="progress-fill mint" style="width:${pagePct}%"></div></div>
              </div>
            </td>
            <td>
              <div class="progress-box">
                <div class="progress-label">${s.approved}/${s.total} 题</div>
                <div class="progress-track"><div class="progress-fill ${isDone ? "mint" : "blue"}" style="width:${appPct}%"></div></div>
              </div>
            </td>
            <td>
              <span class="status-pill ${isDone ? "mint" : "amber"}">${isDone ? "已入库" : "待审核"}</span>
            </td>
            <td style="color:var(--text-3);white-space:nowrap;">${esc(s.updatedAt)}</td>
            <td style="white-space:nowrap;">
              <button class="btn btn-sm ${isDone ? "" : "btn-soft"}" data-open-bank-from-set="${s.id}">
                ${isDone ? "查看题目" : `审校 (${s.total - s.approved})`}
              </button>
            </td>
          </tr>
          ${
            expanded
              ? `<tr><td colspan="8" class="expanded-docs">
                  <div class="doc-chip-row">
                    ${s.docs
                      .map(
                        (d) => `<div class="doc-chip">
                          <span class="role-tag ${d.role}">${d.role === "paper" ? "原卷" : "解析 / 答案"}</span>
                          <strong>${esc(d.name)}</strong>
                          <span style="color:var(--text-3);">· ${esc(d.note)}</span>
                        </div>`
                      )
                      .join("")}
                  </div>
                </td></tr>`
              : ""
          }
        `;
      })
      .join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">工作台</h1>
          <div class="page-sub">按套识别：套内原卷出题后，Word / 纯答案解析走 0 Token 无损公式与配图对齐</div>
        </div>
        <div class="header-actions">
          <button class="btn" id="btn-go-builder">⚡ 出一份周测</button>
          <button class="btn btn-primary" id="btn-sim-import">＋ 模拟导入套卷演示</button>
        </div>
      </div>

      <div class="sim-box" id="sim-box">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>🚀 正在演示：导入《2026年6月名校联盟高三压轴模拟卷（原卷 + 全解析.docx）》</strong>
          <span style="font-size:12px;color:var(--primary);font-weight:700;" id="sim-timer">耗时 0.0s</span>
        </div>
        <div class="sim-steps">
          <div class="sim-step" id="sim-s1">1. 自动识别角色（原卷 / 解析）</div>
          <div class="sim-step" id="sim-s2">2. 0 Token 提取 Word OMML 公式</div>
          <div class="sim-step" id="sim-s3">3. 自动挂载解析插图 [[image:1]]</div>
          <div class="sim-step" id="sim-s4">4. 规则优先 + 4 路并发对齐入库</div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card blue muted">
          <div class="kpi-label">处理中</div>
          <div class="kpi-num-row"><span class="kpi-num" data-target="0">0</span><span class="kpi-unit">套试卷</span></div>
          <div class="kpi-desc">队列空闲 · 0 页待识别</div>
        </div>
        <div class="kpi-card amber">
          <div class="kpi-label">待审核</div>
          <div class="kpi-num-row"><span class="kpi-num" data-target="${reviewingCount}">${reviewingCount}</span><span class="kpi-unit">套试卷</span></div>
          <div class="kpi-desc">按套进入审核 · 支持差 ≤3 题收尾</div>
        </div>
        <div class="kpi-card mint">
          <div class="kpi-label">已入库</div>
          <div class="kpi-num-row"><span class="kpi-num" data-target="${approvedCount}">${approvedCount}</span><span class="kpi-unit">套试卷</span></div>
          <div class="kpi-desc">套内题目已全部对齐入库</div>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="tab-pills">
            <button class="pill-tab ${state.setFilter === "all" ? "active" : ""}" data-set-filter="all">全部 ${state.paperSets.length}</button>
            <button class="pill-tab ${state.setFilter === "reviewing" ? "active" : ""}" data-set-filter="reviewing">待审核 ${reviewingCount}</button>
            <button class="pill-tab ${state.setFilter === "near" ? "active" : ""}" data-set-filter="near">差≤3题收尾 ${nearDoneCount}</button>
            <button class="pill-tab ${state.setFilter === "approved" ? "active" : ""}" data-set-filter="approved">已入库 ${approvedCount}</button>
          </div>
          <input class="search-input" id="set-search" placeholder="搜索套名 / 试卷..." value="${esc(state.setSearch)}" />
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th></th>
                <th>套名</th>
                <th>学科 / 年级</th>
                <th>识别进度</th>
                <th>审核进度</th>
                <th>状态</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>${rows || `<tr><td colspan="8" style="text-align:center;color:var(--text-3);padding:32px;">没有匹配的试卷套</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---------- 2. QUESTION BANK ----------
  function getFilteredQuestions() {
    return state.questions.filter((q) => {
      if (state.kp !== "ALL" && q.knowledge !== state.kp) return false;
      if (state.qType !== "全部" && q.type !== state.qType) return false;
      if (state.qDiff !== "全部" && q.difficulty !== state.qDiff) return false;
      if (state.qSearch) {
        const hay = `${q.stem} ${q.knowledge} ${q.source} ${q.analysis}`.toLowerCase();
        if (!hay.includes(state.qSearch.toLowerCase())) return false;
      }
      return true;
    });
  }

  function renderBank() {
    const kpCounts = {};
    for (const q of state.questions) kpCounts[q.knowledge] = (kpCounts[q.knowledge] || 0) + 1;
    const kpNames = Object.keys(kpCounts).sort((a, b) => kpCounts[b] - kpCounts[a]);
    const list = getFilteredQuestions();

    const cards = list
      .map((q) => {
        const inBasket = state.basket.has(q.id);
        const solOpen = state.expandedSolutions.has(q.id);
        return `
          <article class="q-card">
            <div class="q-head">
              <div class="q-tags">
                <span class="tag type">${esc(q.type)}</span>
                <span class="tag ${diffClass(q.difficulty)}">${esc(q.difficulty)}</span>
                ${q.isVariation ? `<span class="tag var-badge">AI 变式</span>` : ""}
                <span class="tag">${esc(q.grade)} · 数学</span>
                <span class="tag">#${esc(q.knowledge)}</span>
                <span style="font-size:12px;color:var(--text-3);">${esc(q.source)} · 第 ${esc(q.number)} 题</span>
              </div>
              <div class="q-actions">
                <button class="btn btn-sm" data-present-q="${q.id}" title="课堂投屏讲题">🖥 投屏</button>
                <button class="btn btn-sm" data-var-q="${q.id}">✨ 变式</button>
                <button class="btn btn-sm" data-edit-q="${q.id}">✎ 编辑</button>
                <button class="btn btn-sm" data-toggle-sol="${q.id}">${solOpen ? "收起解析" : "展开解析"}</button>
                <button class="btn btn-sm btn-pill ${inBasket ? "btn-selected" : "btn-soft"}" data-toggle-basket="${q.id}">
                  ${inBasket ? "✓ 已在选题篮" : "＋ 选题"}
                </button>
              </div>
            </div>
            <div class="q-stem">${renderRich(q.stem)}</div>
            ${
              q.hasFigure
                ? `<div class="q-figure-wrap">
                    ${DATA.pyramidSvg}
                    <div class="q-figure-caption">${esc(q.figureCaption || "矢量几何配图")}</div>
                  </div>`
                : ""
            }
            ${
              state.showOptions && q.options && q.options.length
                ? `<div class="q-options">
                    ${q.options
                      .map(
                        (opt, idx) => `<div class="q-option">
                          <span class="opt-letter">${String.fromCharCode(65 + idx)}</span>
                          <span>${renderRich(opt)}</span>
                        </div>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
            ${
              solOpen
                ? `<div class="q-solution">
                    <div class="q-answer-line">参考答案：${renderRich(q.answer)}</div>
                    <div>${renderRich(q.analysis)}</div>
                  </div>`
                : ""
            }
          </article>
        `;
      })
      .join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">我的题库 <span style="font-size:13px;font-weight:600;color:var(--primary);background:var(--primary-soft);padding:3px 10px;border-radius:999px;vertical-align:middle;">高中 · 数学</span></h1>
          <div class="page-sub">当前演示库内置 ${state.questions.length} 道精选原创高中数学样题 · 支持直接编辑、AI 变式演示、课堂投屏讲题</div>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-quick-add">＋ 随手录单题</button>
          <button class="btn btn-soft btn-pill" id="btn-open-basket">🧺 选题篮 (${state.basket.size})</button>
        </div>
      </div>

      <div class="bank-layout">
        <aside class="kp-card">
          <div class="kp-title"><span>知识点目录</span><span style="color:var(--text-3);font-weight:500;">${kpNames.length} 项</span></div>
          <button class="kp-item ${state.kp === "ALL" ? "active" : ""}" data-kp="ALL">
            <span>全部知识点</span><span class="kp-badge">${state.questions.length}</span>
          </button>
          ${kpNames
            .map(
              (k) => `<button class="kp-item ${state.kp === k ? "active" : ""}" data-kp="${esc(k)}">
                <span>${esc(k)}</span><span class="kp-badge">${kpCounts[k]}</span>
              </button>`
            )
            .join("")}
        </aside>

        <div>
          <div class="filter-bar">
            <div class="filter-row" style="justify-content:space-between;">
              <input class="search-input" style="flex:1;min-width:200px;" id="q-search" placeholder="搜索题干、公式、知识点或来源..." value="${esc(state.qSearch)}" />
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-sm ${state.showOptions ? "btn-soft" : ""}" id="btn-toggle-opts">显示选项</button>
                <button class="btn btn-sm" id="btn-expand-all-sol">${state.expandedSolutions.size === list.length && list.length > 0 ? "全部收起解析" : "全部展开解析"}</button>
              </div>
            </div>
            <div class="filter-row">
              <span class="filter-label">题型</span>
              ${["全部", "单选题", "多选题", "填空题", "解答题"]
                .map((t) => `<button class="pill-tab ${state.qType === t ? "active" : ""}" data-q-type="${t}">${t}</button>`)
                .join("")}
              <span class="filter-label" style="margin-left:10px;">难度</span>
              ${["全部", "基础", "中档", "拔高", "压轴"]
                .map((d) => `<button class="pill-tab ${state.qDiff === d ? "active" : ""}" data-q-diff="${d}">${d}</button>`)
                .join("")}
            </div>
          </div>

          <div class="q-list">
            ${cards || `<div class="panel" style="text-align:center;padding:44px;color:var(--text-3);">当前筛选条件下暂无题目，点「全部」重置看看～</div>`}
          </div>
        </div>
      </div>
    `;
  }

  // ---------- 3. PAPER LIBRARY ----------
  function renderPapers() {
    const items = [
      ...state.paperSets.map((s) => ({
        title: s.title,
        kind: "上传原卷套",
        scope: `${s.grade} · ${s.subject}`,
        count: `${s.total} 题`,
        status: s.status === "approved" ? "已入库" : `待审核 ${s.approved}/${s.total}`,
        statusTone: s.status === "approved" ? "mint" : "amber",
        updatedAt: s.updatedAt,
      })),
      ...state.savedPapers.map((p) => ({
        title: p.title,
        kind: "组卷作品",
        scope: p.scope,
        count: `${p.count} 题`,
        status: p.status,
        statusTone: "blue",
        updatedAt: p.updatedAt,
      })),
    ].filter((it) => {
      if (state.papersTab === "sets") return it.kind === "上传原卷套";
      if (state.papersTab === "works") return it.kind === "组卷作品";
      return true;
    });

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">试卷库</h1>
          <div class="page-sub">${state.paperSets.length} 套原卷 · ${state.savedPapers.length} 份组卷作品 · 彩色状态胶囊一目了然</div>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-new-paper">＋ 新建组卷</button>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="tab-pills">
            <button class="pill-tab ${state.papersTab === "all" ? "active" : ""}" data-papers-tab="all">全部试卷 ${state.paperSets.length + state.savedPapers.length}</button>
            <button class="pill-tab ${state.papersTab === "sets" ? "active" : ""}" data-papers-tab="sets">上传原卷套 ${state.paperSets.length}</button>
            <button class="pill-tab ${state.papersTab === "works" ? "active" : ""}" data-papers-tab="works">组卷作品 ${state.savedPapers.length}</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>试卷名称</th>
                <th>类型</th>
                <th>学科 / 年级</th>
                <th>题量</th>
                <th>状态</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map(
                  (it) => `<tr class="main-row">
                    <td class="set-title">${esc(it.title)}</td>
                    <td><span class="tag">${esc(it.kind)}</span></td>
                    <td>${esc(it.scope)}</td>
                    <td>${esc(it.count)}</td>
                    <td><span class="status-pill ${it.statusTone}">${esc(it.status)}</span></td>
                    <td style="color:var(--text-3);">${esc(it.updatedAt)}</td>
                    <td><button class="btn btn-sm btn-soft" data-paper-preview="${esc(it.title)}">查看预览</button></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---------- 4. PAPER BUILDER ----------
  function renderBuilder() {
    const picked = state.questions.filter((q) => state.basket.has(q.id));
    const totalScore = picked.reduce((acc, q) => acc + (q.score || 5), 0);
    const typeCounts = {};
    const diffCounts = {};
    for (const q of picked) {
      typeCounts[q.type] = (typeCounts[q.type] || 0) + 1;
      diffCounts[q.difficulty] = (diffCounts[q.difficulty] || 0) + 1;
    }

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">智能组卷</h1>
          <div class="page-sub">所见即所得 A4 排版预览 · 完整本地版支持导出原生可编辑 Word（OMML 公式）与 PDF</div>
        </div>
        <div class="header-actions">
          <button class="btn btn-soft" id="btn-master-8335">📐 8+3+3+5 智能成套 + AI 补缺口</button>
          <button class="btn ${state.paperMode === "student" ? "btn-soft" : ""}" data-paper-mode="student">📄 学生卷预览</button>
          <button class="btn ${state.paperMode === "teacher" ? "btn-soft" : ""}" data-paper-mode="teacher">📝 教师解析卷</button>
          <button class="btn btn-primary" id="btn-export-demo">⬇ 导出 Word / PDF</button>
        </div>
      </div>

      <div class="builder-grid">
        <aside class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <div class="modal-field" style="margin:0;">
            <label>试卷标题</label>
            <input id="builder-title" value="${esc(state.paperTitle)}" />
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div style="background:var(--primary-soft);border-radius:10px;padding:10px 12px;">
              <div style="font-size:11.5px;color:var(--primary);font-weight:600;">已选题数</div>
              <div style="font-size:22px;font-weight:800;">${picked.length} 题</div>
            </div>
            <div style="background:var(--mint-bg);border-radius:10px;padding:10px 12px;">
              <div style="font-size:11.5px;color:var(--mint);font-weight:600;">试卷总分</div>
              <div style="font-size:22px;font-weight:800;color:var(--mint);">${totalScore} 分</div>
            </div>
          </div>

          <div>
            <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">题型分布</div>
            ${["单选题", "多选题", "填空题", "解答题"]
              .map((t) => {
                const n = typeCounts[t] || 0;
                const pct = picked.length ? Math.round((n / picked.length) * 100) : 0;
                return `<div class="stat-bar-row">
                  <span class="stat-bar-name">${t}</span>
                  <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct}%"></div></div>
                  <span style="width:24px;text-align:right;font-weight:600;">${n}</span>
                </div>`;
              })
              .join("")}
          </div>

          <div>
            <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">难度分布</div>
            ${["基础", "中档", "拔高", "压轴"]
              .map((d) => {
                const n = diffCounts[d] || 0;
                const pct = picked.length ? Math.round((n / picked.length) * 100) : 0;
                return `<div class="stat-bar-row">
                  <span class="stat-bar-name">${d}</span>
                  <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct}%;background:var(--mint);"></div></div>
                  <span style="width:24px;text-align:right;font-weight:600;">${n}</span>
                </div>`;
              })
              .join("")}
          </div>

          ${V2 ? V2.renderDifficultyCurveSvg(picked) : ""}
          <button class="btn btn-soft" id="btn-add-more-from-bank">＋ 前往题库继续选题</button>
        </aside>

        <section class="a4-paper">
          <div class="a4-title">${esc(state.paperTitle)}</div>
          <div class="a4-meta">
            高中数学 · 共 ${picked.length} 题 · 满分 ${totalScore} 分 · ${state.paperMode === "student" ? "学生作答卷" : "教师含解析卷"}
          </div>
          ${
            picked.length === 0
              ? `<div style="text-align:center;color:#7c96b0;padding:80px 0;">选题篮目前为空，去「我的题库」点几道题试试吧～</div>`
              : picked
                  .map(
                    (q, idx) => `<div class="a4-item">
                      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
                        <div><strong>${idx + 1}.</strong> <span style="color:#4b9be0;font-size:12px;font-weight:700;">[${esc(q.type)} · ${q.score}分]</span> ${renderRich(q.stem)}</div>
                        <button class="btn btn-sm" style="flex-shrink:0;" data-remove-basket="${q.id}">移出</button>
                      </div>
                      ${
                        q.hasFigure
                          ? `<div style="margin:10px 0;">${DATA.pyramidSvg}</div>`
                          : ""
                      }
                      ${
                        q.options && q.options.length
                          ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:6px;padding-left:18px;">
                              ${q.options.map((o, i) => `<div><strong>${String.fromCharCode(65 + i)}.</strong> ${renderRich(o)}</div>`).join("")}
                            </div>`
                          : ""
                      }
                      ${
                        state.paperMode === "teacher"
                          ? `<div class="a4-item-ans"><strong>【答案】</strong>${renderRich(q.answer)}<br/><strong>【解析】</strong>${renderRich(q.analysis)}</div>`
                          : q.type === "解答题"
                          ? `<div style="height:56px;border-bottom:1px dashed #d6e4f2;margin-top:8px;color:#a0b5cb;font-size:11.5px;display:flex;align-items:flex-end;padding-bottom:4px;">（正式导出 Word / PDF 时自动为解答题预留半页作答空白）</div>`
                          : ""
                      }
                    </div>`
                  )
                  .join("")
          }
        </section>
      </div>
    `;
  }

  // ---------- MODALS & CLASSROOM PRESENTATION ----------
  function openEditModal(qid) {
    const q = state.questions.find((x) => x.id === qid);
    if (!q) return;
    state.editingId = qid;
    $("#edit-stem").value = q.stem;
    $("#edit-answer").value = q.answer;
    $("#edit-diff").value = q.difficulty;
    $("#edit-modal").classList.add("open");
  }

  function openVariationModal(qid) {
    const q = state.questions.find((x) => x.id === qid);
    if (!q) return;
    state.variationTargetId = qid;
    const v = q.variation || {
      stem: q.stem.replace("2", "3").replace("12", "18"),
      options: q.options || [],
      answer: q.answer,
      analysis: "（演示变式题）完整本地版将调用你配置的 Gemini / DeepSeek 视觉与命题模型自动生成并独立审校打分（≥75 分方可采用）。",
    };
    $("#var-preview-box").innerHTML = `
      <div style="display:flex;gap:6px;margin-bottom:8px;">
        <span class="tag var-badge">AI 独立审校评分：94 / 100</span>
        <span class="tag type">${esc(q.type)}</span>
        <span class="tag ${diffClass(q.difficulty)}">${esc(q.difficulty)}</span>
      </div>
      <div class="q-stem">${renderRich(v.stem)}</div>
      ${
        v.options && v.options.length
          ? `<div class="q-options">${v.options
              .map((o, i) => `<div class="q-option"><span class="opt-letter">${String.fromCharCode(65 + i)}</span><span>${renderRich(o)}</span></div>`)
              .join("")}</div>`
          : ""
      }
      <div class="q-solution" style="margin-top:10px;">
        <div class="q-answer-line">参考答案：${renderRich(v.answer)}</div>
        <div>${renderRich(v.analysis)}</div>
      </div>
    `;
    typesetMath($("#var-preview-box"));
    $("#var-modal").classList.add("open");
  }

  function renderPresentation(dir) {
    const list = activePresentList();
    const q = list[state.presentIndex];
    if (!q) return;
    const overlay = $("#present-overlay");
    overlay.classList.toggle("board-dark", state.presentDark);
    $("#present-progress").textContent = `第 ${state.presentIndex + 1} / ${list.length} 题 · ${q.type} · ${q.difficulty} · #${q.knowledge}`;
    const body = $("#present-body");
    body.style.fontSize = `${state.presentFontSize}px`;
    body.classList.remove("present-slide-next", "present-slide-prev");
    body.innerHTML = `
      <div class="present-stem">${renderRich(q.stem)}</div>
      ${q.hasFigure ? `<div style="margin:20px 0;">${DATA.pyramidSvg}</div>` : ""}
      ${
        q.options && q.options.length
          ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px 28px;margin-top:22px;">
              ${q.options.map((o, i) => `<div><strong>${String.fromCharCode(65 + i)}.</strong> ${renderRich(o)}</div>`).join("")}
            </div>`
          : ""
      }
      ${
        state.presentShowSol
          ? `<div class="present-sol">
              <div style="font-weight:800;margin-bottom:8px;">参考答案：${renderRich(q.answer)}</div>
              <div>${renderRich(q.analysis)}</div>
            </div>`
          : ""
      }
    `;
    if (dir === "next" || dir === "prev") {
      void body.offsetWidth;
      body.classList.add(dir === "next" ? "present-slide-next" : "present-slide-prev");
    }
    $("#btn-present-sol").textContent = state.presentShowSol ? "隐藏解析" : "显示答案解析";
    $("#btn-present-theme").textContent = state.presentDark ? "☀ 切回浅蓝白板" : "🌙 黑板护眼模式";
    typesetMath(body);
  }

  function runImportSimulation() {
    const box = $("#sim-box");
    if (!box) return;
    box.classList.add("show");
    const steps = ["#sim-s1", "#sim-s2", "#sim-s3", "#sim-s4"];
    steps.forEach((s) => $(s)?.classList.remove("active", "done"));
    let t = 0;
    const timer = setInterval(() => {
      t += 0.2;
      const el = $("#sim-timer");
      if (el) el.textContent = `耗时 ${t.toFixed(1)}s`;
    }, 200);

    const runStep = (idx) => {
      if (idx > 0) {
        $(steps[idx - 1])?.classList.remove("active");
        $(steps[idx - 1])?.classList.add("done");
      }
      if (idx < steps.length) {
        $(steps[idx])?.classList.add("active");
        setTimeout(() => runStep(idx + 1), 650);
      } else {
        clearInterval(timer);
        if (!state.paperSets.some((s) => s.id === "set-demo-new")) {
          state.paperSets.unshift({
            id: "set-demo-new",
            title: "2026年6月名校联盟高三压轴模拟卷（模拟导入）",
            grade: "高三",
            subject: "数学",
            pagesDone: 16,
            pagesTotal: 16,
            approved: 19,
            total: 19,
            status: "approved",
            updatedAt: "刚刚",
            docs: [
              { name: "名校联盟高三压轴模拟卷原卷.docx", role: "paper", note: "19 题 · OMML 公式无损提取" },
              { name: "名校联盟高三压轴模拟卷全解析.docx", role: "answer", note: "0 Token 无损对齐 · 19/19 自动通过" },
            ],
          });
          state.expandedSets.add("set-demo-new");
        }
        const simRect = $("#sim-box")?.getBoundingClientRect();
        FX?.triggerBurst(
          simRect ? simRect.left + simRect.width / 2 : window.innerWidth / 2,
          simRect ? simRect.top + simRect.height / 2 : window.innerHeight * 0.3,
          30
        );
        showToast("🎉 模拟套卷 19/19 题无损对齐完成，已全部入库！");
        render();
      }
    };
    runStep(0);
  }

  // ---------- EVENTS ----------
  function bindViewEvents() {
    $$("[data-toggle-set]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.toggleSet;
        if (state.expandedSets.has(id)) state.expandedSets.delete(id);
        else state.expandedSets.add(id);
        render();
      })
    );
    $$("[data-set-filter]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.setFilter = btn.dataset.setFilter;
        render();
      })
    );
    $("#set-search")?.addEventListener("input", (e) => {
      state.setSearch = e.target.value;
      render({ animate: false });
      const inp = $("#set-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    $("#btn-sim-import")?.addEventListener("click", runImportSimulation);
    $("#btn-go-builder")?.addEventListener("click", () => {
      state.view = "builder";
      render();
    });
    $$("[data-open-bank-from-set]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.view = "bank";
        render();
        showToast("已跳转至题库视图，可直接编辑、投屏或生成变式");
      })
    );

    // Bank events
    $$("[data-kp]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.kp = btn.dataset.kp;
        render();
      })
    );
    $$("[data-q-type]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.qType = btn.dataset.qType;
        render();
      })
    );
    $$("[data-q-diff]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.qDiff = btn.dataset.qDiff;
        render();
      })
    );
    $("#q-search")?.addEventListener("input", (e) => {
      state.qSearch = e.target.value;
      render({ animate: false });
      const inp = $("#q-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    $("#btn-toggle-opts")?.addEventListener("click", () => {
      state.showOptions = !state.showOptions;
      render();
    });
    $("#btn-expand-all-sol")?.addEventListener("click", () => {
      const list = getFilteredQuestions();
      if (state.expandedSolutions.size === list.length) state.expandedSolutions.clear();
      else list.forEach((q) => state.expandedSolutions.add(q.id));
      render();
    });
    $$("[data-toggle-sol]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.toggleSol;
        if (state.expandedSolutions.has(id)) state.expandedSolutions.delete(id);
        else state.expandedSolutions.add(id);
        render();
      })
    );
    $$("[data-toggle-basket]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.toggleBasket;
        const fromRect = btn.getBoundingClientRect();
        const adding = !state.basket.has(id);
        if (!adding) {
          state.basket.delete(id);
          showToast("已从选题篮移出");
        } else {
          state.basket.add(id);
          showToast("已加入选题篮，可去「智能组卷」查看 A4 预览");
        }
        render({ animate: false });
        if (adding) FX?.flyToTarget(fromRect, $("#nav-count-builder"));
      })
    );
    $$("[data-edit-q]").forEach((btn) => btn.addEventListener("click", () => openEditModal(btn.dataset.editQ)));
    $$("[data-var-q]").forEach((btn) => btn.addEventListener("click", () => openVariationModal(btn.dataset.varQ)));
    $$("[data-present-q]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const idx = state.questions.findIndex((q) => q.id === btn.dataset.presentQ);
        openPresentationForQuestions(null, Math.max(0, idx));
      })
    );
    $("#btn-open-basket")?.addEventListener("click", () => {
      state.view = "builder";
      render();
    });
    $("#btn-quick-add")?.addEventListener("click", () => $("#add-modal").classList.add("open"));

    // Papers events
    $$("[data-papers-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.papersTab = btn.dataset.papersTab;
        render();
      })
    );
    $("#btn-new-paper")?.addEventListener("click", () => {
      state.view = "builder";
      render();
    });
    $$("[data-paper-preview]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.paperTitle = btn.dataset.paperPreview;
        state.view = "builder";
        render();
      })
    );

    // Builder events
    $$("[data-paper-mode]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.paperMode = btn.dataset.paperMode;
        render();
      })
    );
    $("#builder-title")?.addEventListener("input", (e) => {
      state.paperTitle = e.target.value;
      const t = $(".a4-title");
      if (t) t.textContent = state.paperTitle;
    });
    $$("[data-remove-basket]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.basket.delete(btn.dataset.removeBasket);
        render();
      })
    );
    $("#btn-add-more-from-bank")?.addEventListener("click", () => {
      state.view = "bank";
      render();
    });
    $("#btn-master-8335")?.addEventListener("click", () => {
      V2?.assembleMaster8335(getFeatureCtx());
    });
    $("#btn-export-demo")?.addEventListener("click", () => {
      showToast("演示版仅作在线交互体验；克隆本地版即可一键导出原生 OMML 公式 Word / PDF！");
    });
  }

  // Global static bindings
  $$(".nav-item").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.view = btn.dataset.view;
      render();
    })
  );
  $$(".theme-btn").forEach((btn) => btn.addEventListener("click", (e) => setTheme(btn.dataset.theme, e)));
  $$("[data-vstyle]").forEach((btn) => btn.addEventListener("click", (e) => setVisualStyle(btn.dataset.vstyle, e)));

  $("#btn-toggle-fx")?.addEventListener("click", () => {
    if (!FX) return;
    const next = !FX.isEnabled();
    FX.setEnabled(next);
    updateFxButton();
    showToast(next ? "✨ 动态特效已开启" : "已关闭动态特效（极简省电模式）");
  });

  // Hidden 7-click brand logo sparkle effect
  let brandClicks = 0;
  let brandClickTimer = null;
  function fireSparkleCurve(el) {
    const r = el?.getBoundingClientRect();
    FX?.triggerSparkleCurve(
      r ? r.left + r.width / 2 : undefined,
      r ? r.top + r.height / 2 : undefined
    );
    showToast("✨ 微光特效已点亮");
  }
  $("#brand-logo")?.addEventListener("click", (e) => {
    brandClicks += 1;
    clearTimeout(brandClickTimer);
    if (brandClicks >= 7) {
      brandClicks = 0;
      fireSparkleCurve(e.currentTarget);
    } else {
      brandClickTimer = setTimeout(() => {
        brandClicks = 0;
      }, 3000);
    }
  });

  // Modal close
  $$("[data-close-modal]").forEach((btn) =>
    btn.addEventListener("click", () => {
      btn.closest(".modal-backdrop").classList.remove("open");
    })
  );
  $("#btn-save-edit").addEventListener("click", () => {
    const q = state.questions.find((x) => x.id === state.editingId);
    if (q) {
      q.stem = $("#edit-stem").value.trim() || q.stem;
      q.answer = $("#edit-answer").value.trim() || q.answer;
      q.difficulty = $("#edit-diff").value;
      showToast("✓ 题目修改已生效（当前浏览器会话内保存）");
    }
    $("#edit-modal").classList.remove("open");
    render();
  });
  $("#btn-adopt-var").addEventListener("click", () => {
    const base = state.questions.find((x) => x.id === state.variationTargetId);
    if (base) {
      const v = base.variation || {
        stem: `${base.stem}（变式练习）`,
        options: base.options || [],
        answer: base.answer,
        analysis: base.analysis,
      };
      const newId = `var-${Date.now()}`;
      state.questions.unshift({
        ...base,
        id: newId,
        number: `${base.number}-变式`,
        stem: v.stem,
        options: v.options,
        answer: v.answer,
        analysis: v.analysis,
        source: `由「${base.source}」AI 变式生成`,
        isVariation: true,
        hasFigure: false,
      });
      state.expandedSolutions.add(newId);
      showToast("✨ 变式题已采用入库并置顶！");
      FX?.triggerBurst(window.innerWidth * 0.5, window.innerHeight * 0.42, 28);
    }
    $("#var-modal").classList.remove("open");
    render();
  });
  $("#btn-save-add").addEventListener("click", () => {
    const stem = $("#add-stem").value.trim();
    if (!stem) {
      showToast("请先输入题干内容～");
      return;
    }
    const newId = `custom-${Date.now()}`;
    state.questions.unshift({
      id: newId,
      number: "新",
      type: $("#add-type").value,
      difficulty: $("#add-diff").value,
      grade: "高三",
      knowledge: $("#add-kp").value,
      source: "随手录单题（在线演示）",
      stem,
      options: [],
      answer: $("#add-answer").value.trim() || "略",
      analysis: "由「随手录单题」快捷录入，完整本地版还支持直接粘贴截图 AI 识别入库。",
      score: 5,
    });
    state.expandedSolutions.add(newId);
    $("#add-stem").value = "";
    $("#add-answer").value = "";
    $("#add-modal").classList.remove("open");
    showToast("✓ 已录单题并加入题库顶部！");
    FX?.triggerBurst(window.innerWidth * 0.5, window.innerHeight * 0.42, 24);
    render();
  });

  // Presentation bindings
  $("#btn-present-close").addEventListener("click", () => {
    state.presentList = null;
    $("#present-overlay").classList.remove("open");
  });
  $("#btn-present-mathlab")?.addEventListener("click", () => {
    const list = activePresentList();
    const q = list[state.presentIndex];
    state.mathLabModule = FEATURES?.inferMathLabFromQuestion(q) || "function";
    state.presentList = null;
    $("#present-overlay").classList.remove("open");
    state.view = "mathlab";
    render();
  });
  $("#btn-present-sol").addEventListener("click", () => {
    state.presentShowSol = !state.presentShowSol;
    renderPresentation();
  });
  $("#btn-present-theme").addEventListener("click", () => {
    state.presentDark = !state.presentDark;
    renderPresentation();
  });
  $("#btn-present-smaller").addEventListener("click", () => {
    state.presentFontSize = Math.max(16, state.presentFontSize - 2);
    renderPresentation();
  });
  $("#btn-present-larger").addEventListener("click", () => {
    state.presentFontSize = Math.min(34, state.presentFontSize + 2);
    renderPresentation();
  });
  $("#btn-present-prev").addEventListener("click", () => {
    const len = activePresentList().length;
    state.presentIndex = (state.presentIndex - 1 + len) % len;
    state.presentShowSol = false;
    renderPresentation("prev");
  });
  $("#btn-present-next").addEventListener("click", () => {
    const len = activePresentList().length;
    state.presentIndex = (state.presentIndex + 1) % len;
    state.presentShowSol = false;
    renderPresentation("next");
  });
  document.addEventListener("keydown", (e) => {
    const overlay = $("#present-overlay");
    if (!overlay || !overlay.classList.contains("open")) return;
    const len = activePresentList().length;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      state.presentIndex = (state.presentIndex + 1) % len;
      state.presentShowSol = false;
      renderPresentation("next");
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.presentIndex = (state.presentIndex - 1 + len) % len;
      state.presentShowSol = false;
      renderPresentation("prev");
    } else if (e.key === " ") {
      e.preventDefault();
      state.presentShowSol = !state.presentShowSol;
      renderPresentation();
    } else if (e.key === "Escape") {
      e.preventDefault();
      state.presentList = null;
      overlay.classList.remove("open");
    }
  });

  // Close modal when clicking backdrop
  $$(".modal-backdrop").forEach((backdrop) =>
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.remove("open");
    })
  );

  // Initialize command palette, laser pointer, and seed initial snapshot SHA-256
  FEATURES?.initCommandPalette(getFeatureCtx());
  FEATURES?.initPresenterLaser();
  V2?.initPresenterToolboxDemo(getFeatureCtx());
  if (FEATURES?.computeSha256 && state.backups[0]) {
    FEATURES.computeSha256(JSON.stringify({
      questions: state.backups[0].questions,
      paperSets: state.backups[0].paperSets,
      basket: state.backups[0].basket,
    })).then((h) => { state.backups[0].hash = h; });
  }

  updateFxButton();
  FX?.setTheme(state.theme);
  render();
})();
