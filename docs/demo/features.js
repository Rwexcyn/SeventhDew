(() => {
  let activeCleanup = null;

  function cleanupActiveView() {
    if (typeof activeCleanup === "function") {
      try { activeCleanup(); } catch {}
      activeCleanup = null;
    }
  }

  function registerCleanup(fn) {
    cleanupActiveView();
    activeCleanup = fn;
  }

  function fmt(v, digits = 2) {
    if (!Number.isFinite(v)) return "—";
    const s = v.toFixed(digits);
    return s === "-0.00" || s === "-0.0" ? s.slice(1) : s;
  }

  function isDarkTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  function mathPalette() {
    if (isDarkTheme()) {
      return {
        bg: "#122036",
        grid: "rgba(130, 185, 240, 0.12)",
        axis: "rgba(195, 224, 255, 0.58)",
        text: "#e7f2ff",
        muted: "#95b2cf",
        c0: "#63b3ff",
        c1: "#42d3a8",
        c2: "#f5b04f",
        tangent: "#f57c92",
        fill: "rgba(99, 179, 255, 0.18)",
        fillWarm: "rgba(245, 176, 79, 0.2)",
        edge: "#d7ebff",
        hidden: "rgba(155, 195, 235, 0.45)",
      };
    }
    return {
      bg: "#fbfdff",
      grid: "rgba(75, 155, 224, 0.12)",
      axis: "rgba(38, 72, 108, 0.55)",
      text: "#183350",
      muted: "#6482a0",
      c0: "#3586cd",
      c1: "#16a078",
      c2: "#d98218",
      tangent: "#d94c64",
      fill: "rgba(75, 155, 224, 0.14)",
      fillWarm: "rgba(217, 130, 24, 0.18)",
      edge: "#1c3d5e",
      hidden: "rgba(90, 128, 168, 0.48)",
    };
  }

  function syncCanvasDpr(canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  function drawGrid2D(ctx, width, height, cx, cy, scale, pal) {
    const rawStep = 48 / Math.max(1, scale);
    const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / pow;
    const step = norm <= 1 ? pow : norm <= 2 ? 2 * pow : norm <= 5 ? 5 * pow : 10 * pow;
    const digits = step < 1 ? Math.min(2, Math.ceil(-Math.log10(step))) : 0;

    ctx.save();
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    const minX = Math.floor((-cx / scale) / step) * step;
    const maxX = Math.ceil(((width - cx) / scale) / step) * step;
    for (let x = minX; x <= maxX; x += step) {
      const px = cx + x * scale;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
    const minY = Math.floor((-(height - cy) / scale) / step) * step;
    const maxY = Math.ceil((cy / scale) / step) * step;
    for (let y = minY; y <= maxY; y += step) {
      const py = cy - y * scale;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
      ctx.stroke();
    }

    // Axes
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.stroke();

    // Arrows
    ctx.fillStyle = pal.axis;
    ctx.beginPath();
    ctx.moveTo(width - 10, cy - 4);
    ctx.lineTo(width - 2, cy);
    ctx.lineTo(width - 10, cy + 4);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 4, 10);
    ctx.lineTo(cx, 2);
    ctx.lineTo(cx + 4, 10);
    ctx.fill();

    // Labels
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let x = minX; x <= maxX; x += step) {
      if (Math.abs(x) < step * 0.1) continue;
      const px = cx + x * scale;
      if (px < 18 || px > width - 22) continue;
      const ty = Math.min(height - 18, Math.max(4, cy + 5));
      ctx.fillText(x.toFixed(digits), px, ty);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let y = minY; y <= maxY; y += step) {
      if (Math.abs(y) < step * 0.1) continue;
      const py = cy - y * scale;
      if (py < 14 || py > height - 14) continue;
      const tx = Math.max(30, Math.min(width - 6, cx - 6));
      ctx.fillText(y.toFixed(digits), tx, py);
    }
    ctx.font = "italic 700 13px Georgia, serif";
    ctx.fillStyle = pal.text;
    ctx.textAlign = "right";
    ctx.fillText("x", width - 8, cy - 12);
    ctx.textAlign = "left";
    ctx.fillText("y", cx + 8, 12);
    ctx.restore();
  }

  function drawDot(ctx, x, y, r, fill, stroke, label, ox = 8, oy = -10, pal) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    if (label) {
      ctx.font = "700 12px -apple-system, BlinkMacSystemFont, PingFang SC, sans-serif";
      ctx.fillStyle = pal ? pal.text : "#183350";
      ctx.textAlign = ox < 0 ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + ox, y + oy);
    }
    ctx.restore();
  }

  function simpson(fn, a, b, n = 64) {
    if (Math.abs(b - a) < 1e-8) return 0;
    const h = (b - a) / n;
    let sum = fn(a) + fn(b);
    for (let i = 1; i < n; i++) {
      const v = fn(a + i * h);
      sum += (i % 2 === 0 ? 2 : 4) * (Number.isFinite(v) ? v : 0);
    }
    return (h / 3) * sum;
  }

  // ---------- MODULE A: KNOWLEDGE STAR MAP ----------
  const CONSTELLATIONS = [
    { id: "函数与导数", label: "函数与导数", color: "#58b4ff", center: [-190, -70], mathLab: "function", topicId: "deriv" },
    { id: "三角函数", label: "三角函数", color: "#34d3a6", center: [175, -100], mathLab: "function", topicId: "trig" },
    { id: "数列", label: "数列", color: "#a78bfa", center: [-225, 115], mathLab: "function", topicId: "seq" },
    { id: "立体几何", label: "立体几何", color: "#fbbf24", center: [-20, 75], mathLab: "solid3d", topicId: "solid" },
    { id: "圆锥曲线", label: "圆锥曲线", color: "#fb7185", center: [220, 80], mathLab: "conic", topicId: "conic" },
    { id: "平面向量", label: "平面向量", color: "#38bdf8", center: [75, -10], mathLab: "hidden_circle", topicId: "trig" },
    { id: "概率与统计", label: "概率与统计", color: "#facc15", center: [-10, -145], mathLab: "normal", topicId: "prob" },
  ];

  const EXTRA_STARS = [
    { id: "s-set", name: "集合与逻辑", kp: "函数与导数", cId: "函数与导数", dx: -105, dy: -65, bonus: 1 },
    { id: "s-exp", name: "指对同构", kp: "函数与导数", cId: "函数与导数", dx: -68, dy: 42, bonus: 1 },
    { id: "s-ext", name: "极值与零点", kp: "函数与导数", cId: "函数与导数", dx: 68, dy: -46, bonus: 1 },
    { id: "s-tan", name: "切线放缩", kp: "函数与导数", cId: "函数与导数", dx: 52, dy: 56, bonus: 0 },
    { id: "s-ind", name: "诱导与二倍角", kp: "三角函数", cId: "三角函数", dx: -64, dy: -44, bonus: 1 },
    { id: "s-tri", name: "解三角形", kp: "三角函数", cId: "三角函数", dx: 76, dy: -22, bonus: 0 },
    { id: "s-ap", name: "等差等比性质", kp: "数列", cId: "数列", dx: -60, dy: 48, bonus: 1 },
    { id: "s-sum", name: "错位相减", kp: "数列", cId: "数列", dx: 74, dy: 30, bonus: 1 },
    { id: "s-sph", name: "外接球球心", kp: "立体几何", cId: "立体几何", dx: -74, dy: 56, bonus: 0 },
    { id: "s-vec3", name: "空间向量法", kp: "立体几何", cId: "立体几何", dx: 72, dy: 58, bonus: 1 },
    { id: "s-ell", name: "椭圆离心率", kp: "圆锥曲线", cId: "圆锥曲线", dx: -56, dy: 62, bonus: 1 },
    { id: "s-hyp", name: "双曲线渐近线", kp: "圆锥曲线", cId: "圆锥曲线", dx: 66, dy: 46, bonus: 0 },
    { id: "s-dot", name: "数量积与投影", kp: "平面向量", cId: "平面向量", dx: 58, dy: -40, bonus: 1 },
    { id: "s-hc", name: "阿氏圆隐圆", kp: "平面向量", cId: "平面向量", dx: -16, dy: 60, bonus: 0 },
    { id: "s-norm", name: "正态分布", kp: "概率与统计", cId: "概率与统计", dx: -66, dy: -28, bonus: 1 },
    { id: "s-hist", name: "直方图与回归", kp: "概率与统计", cId: "概率与统计", dx: 66, dy: -22, bonus: 0 },
  ];

  const STAR_EDGES = [
    ["函数与导数", "三角函数"],
    ["函数与导数", "数列"],
    ["函数与导数", "立体几何"],
    ["函数与导数", "概率与统计"],
    ["三角函数", "平面向量"],
    ["平面向量", "立体几何"],
    ["平面向量", "圆锥曲线"],
    ["立体几何", "圆锥曲线"],
    ["概率与统计", "三角函数"],
  ];

  function buildStarData(questions) {
    const counts = {};
    const hardCounts = {};
    for (const q of questions) {
      counts[q.knowledge] = (counts[q.knowledge] || 0) + 1;
      if (q.difficulty === "压轴" || q.difficulty === "拔高") {
        hardCounts[q.knowledge] = (hardCounts[q.knowledge] || 0) + 1;
      }
    }
    const stars = [];
    for (const c of CONSTELLATIONS) {
      const cnt = counts[c.id] || 0;
      const hard = hardCounts[c.id] || 0;
      stars.push({
        id: c.id,
        name: c.label,
        kp: c.id,
        cId: c.id,
        color: c.color,
        x: c.center[0],
        y: c.center[1],
        major: true,
        count: cnt,
        hardCount: hard,
        radius: 11 + Math.min(9, cnt * 2.4),
        mathLab: c.mathLab,
        topicId: c.topicId,
      });
    }
    for (const ex of EXTRA_STARS) {
      const parent = CONSTELLATIONS.find((c) => c.id === ex.cId);
      const cnt = Math.max(0, (counts[ex.kp] || 0) > 0 ? ex.bonus : 0);
      stars.push({
        id: ex.id,
        name: ex.name,
        kp: ex.kp,
        cId: ex.cId,
        color: parent.color,
        x: parent.center[0] + ex.dx,
        y: parent.center[1] + ex.dy,
        major: false,
        count: cnt,
        hardCount: 0,
        radius: 5.5 + cnt * 1.4,
        mathLab: parent.mathLab,
        topicId: parent.topicId,
      });
    }
    const edges = [];
    for (const ex of EXTRA_STARS) edges.push([ex.cId, ex.id, true]);
    for (const [a, b] of STAR_EDGES) edges.push([a, b, false]);
    return { stars, edges };
  }

  function renderStarMap(ctx) {
    const { state, esc, renderRich } = ctx;
    const { stars } = buildStarData(state.questions);
    const totalCount = state.questions.length;
    const litCount = stars.filter((s) => s.count > 0).length;
    const selected = stars.find((s) => s.id === state.starMapSelected) || stars[0];
    const sampleQ = state.questions.find((q) => q.knowledge === selected.kp) || state.questions[0];
    const neighbors = STAR_EDGES
      .filter(([a, b]) => a === selected.cId || b === selected.cId)
      .map(([a, b]) => (a === selected.cId ? b : a));

    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">✨ 交互式知识星图 · 高中数学</div>
          <h1 class="page-title">知识星图</h1>
          <div class="page-sub">题库每录入一题或采纳变式，对应星域实时点亮；拖拽平移、滚轮缩放，点哪颗星直达题库 / 讲义 / 画板</div>
        </div>
        <div class="header-actions" style="align-items:center;">
          <div class="km-mode-tabs">
            <button type="button" class="km-mode-tab" data-km-switch="lessons">📖 新课目录 (40节)</button>
            <button type="button" class="km-mode-tab active" data-km-switch="starmap">✨ 复习知识星图</button>
          </div>
          <span class="tag type">已点亮 ${litCount} / ${stars.length} 星体</span>
          <span class="tag diff-easy">共 ${totalCount} 道样题联动</span>
        </div>
      </div>

      <div class="sm-toolbar">
        <button class="sm-chip ${state.starMapFilter === "all" ? "active" : ""}" data-sm-filter="all">全部星域</button>
        ${CONSTELLATIONS.map((c) => `
          <button class="sm-chip ${state.starMapFilter === c.id ? "active" : ""}" data-sm-filter="${esc(c.id)}">
            <span class="sm-dot" style="background:${c.color};"></span>${esc(c.label)}
          </button>
        `).join("")}
      </div>

      <div class="sm-grid">
        <div class="sm-stage">
          <canvas class="sm-canvas" id="sm-canvas"></canvas>
          <div class="sm-zoom-bar">
            <button type="button" id="sm-zoom-out" title="缩小">−</button>
            <span id="sm-zoom-pct">80%</span>
            <button type="button" id="sm-zoom-in" title="放大">＋</button>
            <button type="button" id="sm-zoom-reset" title="重置视角">⟲</button>
          </div>
          <div class="sm-hint">拖拽平移 · 滚轮缩放 · 点击星体聚焦联动</div>
        </div>

        <aside class="sm-inspector">
          <div class="sm-const-badge">
            <span class="sm-dot" style="background:${selected.color};"></span>
            <span>${esc(selected.cId)}星域</span>
          </div>
          <h2 class="sm-star-title">${esc(selected.name)}</h2>
          <div class="sm-stat-grid">
            <div class="sm-stat">
              <strong>${state.questions.filter((q) => q.knowledge === selected.kp).length}</strong>
              <span>关联题库好题</span>
            </div>
            <div class="sm-stat">
              <strong>${state.questions.filter((q) => q.knowledge === selected.kp && (q.difficulty === "压轴" || q.difficulty === "拔高")).length}</strong>
              <span>拔高 / 压轴题</span>
            </div>
          </div>
          ${sampleQ ? `<div class="sm-sample"><strong>样题预览：</strong><br/>${renderRich(sampleQ.stem)}</div>` : ""}
          <div class="sm-actions">
            <button class="btn btn-primary" id="sm-go-bank">📚 直达「${esc(selected.kp)}」题库</button>
            <button class="btn btn-soft" id="sm-go-factory">🪄 一键生成微专题讲义</button>
            <button class="btn" id="sm-go-lab">🧭 在动态画板中演示</button>
          </div>
          ${neighbors.length ? `
            <div>
              <div class="ml-sec-title" style="margin-bottom:6px;">关联星域（点击飞跃）</div>
              <div class="sm-neighbor-list">
                ${neighbors.map((n) => `<button type="button" class="sm-neighbor" data-sm-jump="${esc(n)}">${esc(n)} →</button>`).join("")}
              </div>
            </div>
          ` : ""}
        </aside>
      </div>
    `;
  }

  function mountStarMap(ctx) {
    const canvas = document.getElementById("sm-canvas");
    if (!canvas) return;
    const { state, render, FX } = ctx;
    const { stars, edges } = buildStarData(state.questions);
    const starById = new Map(stars.map((s) => [s.id, s]));

    // Subtle background starfield
    const bgStars = Array.from({ length: 85 }, (_, i) => ({
      x: ((i * 197 + 43) % 1000) / 1000,
      y: ((i * 313 + 71) % 1000) / 1000,
      r: 0.6 + (i % 3) * 0.55,
      p: i * 0.7,
    }));

    const cam = { x: 0, y: -15, zoom: 0.8, tx: 0, ty: -15, tz: 0.8 };
    const filterInit = state.starMapFilter;
    if (filterInit !== "all") {
      const c = CONSTELLATIONS.find((x) => x.id === filterInit);
      if (c) { cam.x = cam.tx = c.center[0]; cam.y = cam.ty = c.center[1]; cam.zoom = cam.tz = 1.15; }
    }

    const zoomEl = document.getElementById("sm-zoom-pct");
    let hoveredId = null;
    let drag = null;
    let rafId = 0;

    function updateZoomLabel() {
      if (zoomEl) zoomEl.textContent = `${Math.round(cam.tz * 100)}%`;
    }
    updateZoomLabel();

    function draw(now) {
      const { ctx: c, width, height } = syncCanvasDpr(canvas);
      const t = now / 1000;
      const lerp = FX && !FX.isEnabled() ? 1 : 0.16;
      cam.x += (cam.tx - cam.x) * lerp;
      cam.y += (cam.ty - cam.y) * lerp;
      cam.zoom += (cam.tz - cam.zoom) * lerp;

      const toScreen = (wx, wy) => [width / 2 + (wx - cam.x) * cam.zoom, height / 2 + (wy - cam.y) * cam.zoom];
      c.clearRect(0, 0, width, height);

      // Background twinkle stars
      for (const b of bgStars) {
        const a = 0.25 + 0.3 * Math.sin(t * 1.4 + b.p);
        c.fillStyle = `rgba(215, 236, 255, ${a.toFixed(3)})`;
        c.beginPath();
        c.arc(b.x * width, b.y * height, b.r, 0, Math.PI * 2);
        c.fill();
      }

      // Soft constellation nebula glows
      for (const con of CONSTELLATIONS) {
        const [sx, sy] = toScreen(con.center[0], con.center[1]);
        const r = Math.max(85, 130 * cam.zoom);
        const grad = c.createRadialGradient(sx, sy, 6, sx, sy, r);
        grad.addColorStop(0, `${con.color}28`);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = grad;
        c.beginPath();
        c.arc(sx, sy, r, 0, Math.PI * 2);
        c.fill();
      }

      // Edges
      for (const [aId, bId, inner] of edges) {
        const sa = starById.get(aId);
        const sb = starById.get(bId);
        if (!sa || !sb) continue;
        const [ax, ay] = toScreen(sa.x, sa.y);
        const [bx, by] = toScreen(sb.x, sb.y);
        const dimmed = state.starMapFilter !== "all" && sa.cId !== state.starMapFilter && sb.cId !== state.starMapFilter;
        c.save();
        c.beginPath();
        c.moveTo(ax, ay);
        c.lineTo(bx, by);
        if (!inner) c.setLineDash([5, 5]);
        c.strokeStyle = inner
          ? `rgba(195, 224, 255, ${dimmed ? 0.08 : 0.34})`
          : `rgba(120, 185, 245, ${dimmed ? 0.05 : 0.24})`;
        c.lineWidth = inner ? 1.25 : 1;
        c.stroke();
        c.restore();
      }

      // Stars
      for (const s of stars) {
        const [sx, sy] = toScreen(s.x, s.y);
        const isSel = s.id === state.starMapSelected;
        const isHov = s.id === hoveredId;
        const dimmed = state.starMapFilter !== "all" && s.cId !== state.starMapFilter;
        const rad = Math.max(4, s.radius * Math.min(1.3, Math.max(0.65, cam.zoom))) * (isSel ? 1.2 : isHov ? 1.1 : 1);
        const pulse = s.major ? 1 + 0.08 * Math.sin(t * 2 + s.x * 0.02) : 1;

        c.save();
        c.globalAlpha = dimmed ? 0.26 : 1;
        // Glow halo
        const halo = c.createRadialGradient(sx, sy, 1, sx, sy, rad * 2.7 * pulse);
        halo.addColorStop(0, s.color);
        halo.addColorStop(0.35, `${s.color}66`);
        halo.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = halo;
        c.beginPath();
        c.arc(sx, sy, rad * 2.7 * pulse, 0, Math.PI * 2);
        c.fill();

        if (isSel) {
          c.strokeStyle = "#ffffff";
          c.lineWidth = 1.8;
          c.beginPath();
          c.arc(sx, sy, rad + 6, 0, Math.PI * 2);
          c.stroke();
        }

        // Core orb
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(sx, sy, rad * 0.56, 0, Math.PI * 2);
        c.fill();

        // Label
        if (s.major || isSel || isHov || cam.zoom >= 0.85) {
          c.font = `${s.major ? 700 : 500} ${s.major ? 12.5 : 10.5}px -apple-system, BlinkMacSystemFont, PingFang SC, sans-serif`;
          c.textAlign = "center";
          c.textBaseline = "top";
          c.fillStyle = s.major ? "#f2f8ff" : "rgba(218, 236, 255, 0.82)";
          const label = s.major ? `${s.name} (${s.count})` : s.name;
          c.fillText(label, sx, sy + rad + 6);
        }
        c.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    }

    rafId = window.requestAnimationFrame(draw);

    function hitStar(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      let hit = null;
      let best = Infinity;
      for (const s of stars) {
        const sx = rect.width / 2 + (s.x - cam.x) * cam.zoom;
        const sy = rect.height / 2 + (s.y - cam.y) * cam.zoom;
        const d = Math.hypot(px - sx, py - sy);
        const tol = Math.max(18, s.radius * cam.zoom + 8);
        if (d < tol && d < best) { best = d; hit = s; }
      }
      return hit;
    }

    const onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      cam.tz = Math.max(0.5, Math.min(2.2, cam.tz * factor));
      updateZoomLabel();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });

    canvas.addEventListener("pointerdown", (e) => {
      drag = { sx: e.clientX, sy: e.clientY, cx: cam.tx, cy: cam.ty, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.sx;
        const dy = e.clientY - drag.sy;
        if (Math.hypot(dx, dy) > 4) drag.moved = true;
        cam.tx = drag.cx - dx / cam.zoom;
        cam.ty = drag.cy - dy / cam.zoom;
      } else {
        const h = hitStar(e.clientX, e.clientY);
        hoveredId = h ? h.id : null;
        canvas.style.cursor = h ? "pointer" : "grab";
      }
    });
    canvas.addEventListener("pointerup", (e) => {
      if (drag && !drag.moved) {
        const hit = hitStar(e.clientX, e.clientY);
        if (hit) {
          state.starMapSelected = hit.id;
          render({ animate: false });
        }
      }
      drag = null;
    });

    document.getElementById("sm-zoom-in")?.addEventListener("click", () => {
      cam.tz = Math.min(2.2, cam.tz * 1.18);
      updateZoomLabel();
    });
    document.getElementById("sm-zoom-out")?.addEventListener("click", () => {
      cam.tz = Math.max(0.5, cam.tz / 1.18);
      updateZoomLabel();
    });
    document.getElementById("sm-zoom-reset")?.addEventListener("click", () => {
      cam.tx = 0; cam.ty = -15; cam.tz = 0.8;
      updateZoomLabel();
    });
    document.querySelectorAll("[data-km-switch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.view = btn.dataset.kmSwitch;
        render();
      })
    );
    document.querySelectorAll("[data-sm-filter]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.starMapFilter = btn.dataset.smFilter;
        if (state.starMapFilter !== "all") state.starMapSelected = state.starMapFilter;
        render({ animate: false });
      })
    );
    document.querySelectorAll("[data-sm-jump]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.starMapSelected = btn.dataset.smJump;
        state.starMapFilter = "all";
        render({ animate: false });
      })
    );

    const selected = starById.get(state.starMapSelected) || stars[0];
    document.getElementById("sm-go-bank")?.addEventListener("click", () => {
      state.kp = selected.kp;
      state.qType = "全部";
      state.qDiff = "全部";
      state.view = "bank";
      render();
    });
    document.getElementById("sm-go-factory")?.addEventListener("click", () => {
      state.factoryTopicId = selected.topicId || "deriv";
      state.view = "factory";
      render();
    });
    document.getElementById("sm-go-lab")?.addEventListener("click", () => {
      state.mathLabModule = selected.mathLab || "function";
      state.view = "mathlab";
      render();
    });

    registerCleanup(() => {
      if (rafId) window.cancelAnimationFrame(rafId);
      canvas.removeEventListener("wheel", onWheel);
    });
  }

  // ---------- MODULE B: DYNAMIC MATH LAB 2.0 ----------
  const FUNC_PRESETS = [
    { id: "exp_line", label: "切线放缩 eˣ≥x+1", fn: (x, a) => Math.exp(a * x), g: (x, a) => a * x + 1, x0: 0.6, aLabel: "a", aMin: 0.4, aMax: 1.6, aVal: 1.0, bVal: 0, note: "高考导数核心不等式：x=0 处恰好相切" },
    { id: "hook", label: "对勾函数 x+a/x", fn: (x, a) => (Math.abs(x) < 0.08 ? NaN : x + a / x), g: () => NaN, x0: 1.5, aLabel: "a", aMin: 0.5, aMax: 4, aVal: 1.0, bVal: 0, note: "极值点在 x = ±√a 处取得" },
    { id: "cubic", label: "三次极值 x³-3ax+b", fn: (x, a, b) => x * x * x - 3 * a * x + b, g: () => NaN, x0: 0.8, aLabel: "a", aMin: 0.2, aMax: 2.2, aVal: 1.0, bVal: 0.5, note: "导函数零点决定极大值与极小值位置" },
    { id: "sine", label: "三角变换 a·sin(bx)", fn: (x, a, b) => a * Math.sin(b * x), g: (x, a, b) => a * Math.cos(b * x), x0: 0.7, aLabel: "A", aMin: 0.5, aMax: 3, aVal: 1.5, bVal: 1.2, note: "同时对比正弦曲线与余弦相移" },
  ];

  function buildSolid(kind) {
    if (kind === "pyramid") {
      const s = 1.15, h = 1.85;
      return {
        label: "正四棱锥 P-ABCD",
        verts: [[-s, -s, 0], [s, -s, 0], [s, s, 0], [-s, s, 0], [0, 0, h]],
        labels: ["A", "B", "C", "D", "P"],
        edges: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [2, 4], [3, 4]],
        baseCenter: [0, 0, 0],
        baseR: s * Math.SQRT2,
        sphereZ: (h * h - 2 * s * s) / (2 * h),
        apexIdx: 4,
      };
    }
    if (kind === "tetra") {
      const s = 1.25;
      return {
        label: "正四面体 ABCD",
        verts: [[s, s, s], [-s, -s, s], [-s, s, -s], [s, -s, -s]],
        labels: ["A", "B", "C", "D"],
        edges: [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]],
        baseCenter: [0, 0, 0],
        baseR: s * Math.sqrt(2),
        sphereZ: 0,
        sphereR: s * Math.sqrt(3),
        apexIdx: 0,
      };
    }
    const s = 1.05;
    return {
      label: "正方体 ABCD-A₁B₁C₁D₁",
      verts: [
        [-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s],
        [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s],
      ],
      labels: ["A", "B", "C", "D", "A₁", "B₁", "C₁", "D₁"],
      edges: [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ],
      baseCenter: [0, 0, -s],
      baseR: s * Math.SQRT2,
      sphereZ: 0,
      sphereR: s * Math.sqrt(3),
      apexIdx: 6,
    };
  }

  function sliceSolid(solid, normal, d) {
    const pts = [];
    for (const [i, j] of solid.edges) {
      const a = solid.verts[i], b = solid.verts[j];
      const da = a[0] * normal[0] + a[1] * normal[1] + a[2] * normal[2] - d;
      const db = b[0] * normal[0] + b[1] * normal[1] + b[2] * normal[2] - d;
      if (Math.abs(da) < 1e-6) pts.push(a);
      else if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const t = da / (da - db);
        pts.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
      }
    }
    if (pts.length < 3) return [];
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[2], 0) / pts.length;
    const ref = [pts[0][0] - cx, pts[0][1] - cy, pts[0][2] - cz];
    const rLen = Math.hypot(...ref) || 1;
    const u = ref.map((v) => v / rLen);
    const v = [
      normal[1] * u[2] - normal[2] * u[1],
      normal[2] * u[0] - normal[0] * u[2],
      normal[0] * u[1] - normal[1] * u[0],
    ];
    return pts.sort((p1, p2) => {
      const d1 = [p1[0] - cx, p1[1] - cy, p1[2] - cz];
      const d2 = [p2[0] - cx, p2[1] - cy, p2[2] - cz];
      return Math.atan2(d1[0] * v[0] + d1[1] * v[1] + d1[2] * v[2], d1[0] * u[0] + d1[1] * u[1] + d1[2] * u[2]) -
             Math.atan2(d2[0] * v[0] + d2[1] * v[1] + d2[2] * v[2], d2[0] * u[0] + d2[1] * u[1] + d2[2] * u[2]);
    });
  }

  function renderMathLab(ctx) {
    const { state } = ctx;
    const mod = state.mathLabModule || "function";
    const tabs = [
      { id: "function", label: "📈 函数 / 放缩" },
      { id: "hidden_circle", label: "⭕ 隐圆 / 阿氏圆" },
      { id: "conic", label: "🌀 圆锥曲线" },
      { id: "solid3d", label: "🧊 3D 外接球与截面" },
      { id: "normal", label: "📊 正态分布" },
    ];
    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">🧭 纯前端交互式几何与函数实验室</div>
          <h1 class="page-title">动态数学画板 2.0</h1>
          <div class="page-sub">内置 5 大高考压轴动态模型：参数联动、鼠标直拖动点、实时数值验证，支持一键导出高清 PNG 或复制插图</div>
        </div>
      </div>

      <div class="ml-tabs">
        ${tabs.map((t) => `<button type="button" class="ml-tab ${mod === t.id ? "active" : ""}" data-ml-tab="${t.id}">${t.label}</button>`).join("")}
      </div>

      <div class="ml-grid">
        <aside class="ml-controls" id="ml-controls"></aside>
        <section class="ml-canvas-card">
          <div class="ml-canvas-bar">
            <span class="ml-canvas-label" id="ml-title">动态画板</span>
            <div class="ml-canvas-actions">
              <button type="button" class="btn btn-sm" id="ml-reset">⟲ 重置视角</button>
              <button type="button" class="btn btn-sm" id="ml-copy">📋 复制图片</button>
              <button type="button" class="btn btn-sm btn-primary" id="ml-export">⬇ 导出高清 PNG</button>
            </div>
          </div>
          <div class="ml-canvas-wrap">
            <canvas class="ml-canvas" id="ml-canvas"></canvas>
            <div class="ml-hint" id="ml-hint">拖拽画面中的关键白圈点实时互动</div>
          </div>
        </section>
      </div>
    `;
  }

  function mountMathLab(ctx) {
    const canvas = document.getElementById("ml-canvas");
    const ctrlEl = document.getElementById("ml-controls");
    const titleEl = document.getElementById("ml-title");
    const hintEl = document.getElementById("ml-hint");
    if (!canvas || !ctrlEl) return;
    const { state, showToast, typesetMath, render } = ctx;
    const mod = state.mathLabModule || "function";

    // Local lab state per mount
    const lab = {
      funcPreset: "exp_line",
      a: 1.0,
      b: 0.5,
      x0: 0.6,
      showDeriv: true,
      showInt: true,
      zoom: 1,
      playing: false,
      // Apollonius
      apolK: 2.0,
      apolHalf: 2.0,
      apolTheta: 0.85,
      // Conic
      conicKind: "ellipse",
      conicA: 4.0,
      conicB: 2.6,
      conicT: 0.8,
      // 3D
      solidKind: "cube",
      yaw: 0.72,
      pitch: 0.42,
      slicePos: 0.15,
      showSphere: true,
      // Normal
      mu: 0,
      sigma: 1.0,
      x1: -1.0,
      x2: 1.0,
    };

    let rafId = 0;
    let dragging = null;

    function updateReadout(html) {
      const box = document.getElementById("ml-readout");
      if (box) {
        box.innerHTML = html;
        typesetMath(box);
      }
    }

    function buildControls() {
      if (mod === "function") {
        const p = FUNC_PRESETS.find((x) => x.id === lab.funcPreset) || FUNC_PRESETS[0];
        ctrlEl.innerHTML = `
          <div>
            <div class="ml-sec-title">压轴函数预设</div>
            <div class="ml-preset-row">
              ${FUNC_PRESETS.map((it) => `<button type="button" class="ml-chip ${lab.funcPreset === it.id ? "active" : ""}" data-fn-preset="${it.id}">${it.label}</button>`).join("")}
            </div>
          </div>
          <div>
            <div class="ml-sec-title">参数实时微调</div>
            <div class="ml-slider-row"><label>${p.aLabel}</label><input id="ml-a" type="range" min="${p.aMin}" max="${p.aMax}" step="0.05" value="${lab.a}"><span class="ml-slider-val" id="ml-a-v">${fmt(lab.a)}</span></div>
            ${lab.funcPreset === "cubic" || lab.funcPreset === "sine" ? `<div class="ml-slider-row"><label>${lab.funcPreset === "sine" ? "ω" : "b"}</label><input id="ml-b" type="range" min="-2" max="2.5" step="0.05" value="${lab.b}"><span class="ml-slider-val" id="ml-b-v">${fmt(lab.b)}</span></div>` : ""}
            <div class="ml-slider-row"><label>x₀</label><input id="ml-x0" type="range" min="-2.6" max="2.6" step="0.02" value="${lab.x0}"><span class="ml-slider-val" id="ml-x0-v">${fmt(lab.x0)}</span></div>
            <div class="ml-preset-row" style="margin-top:6px;">
              <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="ml-deriv" ${lab.showDeriv ? "checked" : ""}> 导函数</label>
              <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="ml-int" ${lab.showInt ? "checked" : ""}> 积分阴影</label>
              <button type="button" class="ml-chip" id="ml-play">${lab.playing ? "⏸ 暂停" : "▶ 自动演示"}</button>
            </div>
          </div>
          <div class="ml-readout" id="ml-readout"></div>
        `;
        ctrlEl.querySelectorAll("[data-fn-preset]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const np = FUNC_PRESETS.find((x) => x.id === btn.dataset.fnPreset);
            lab.funcPreset = np.id; lab.a = np.aVal; lab.b = np.bVal; lab.x0 = np.x0;
            buildControls(); draw();
          })
        );
        document.getElementById("ml-a")?.addEventListener("input", (e) => { lab.a = Number(e.target.value); document.getElementById("ml-a-v").textContent = fmt(lab.a); draw(); });
        document.getElementById("ml-b")?.addEventListener("input", (e) => { lab.b = Number(e.target.value); document.getElementById("ml-b-v").textContent = fmt(lab.b); draw(); });
        document.getElementById("ml-x0")?.addEventListener("input", (e) => { lab.x0 = Number(e.target.value); document.getElementById("ml-x0-v").textContent = fmt(lab.x0); draw(); });
        document.getElementById("ml-deriv")?.addEventListener("change", (e) => { lab.showDeriv = e.target.checked; draw(); });
        document.getElementById("ml-int")?.addEventListener("change", (e) => { lab.showInt = e.target.checked; draw(); });
        document.getElementById("ml-play")?.addEventListener("click", () => { lab.playing = !lab.playing; buildControls(); });
        if (titleEl) titleEl.textContent = `函数与切线放缩 · ${p.label}`;
        if (hintEl) hintEl.textContent = "左右拖动切点白圈观察切线斜率 · 滚轮缩放";
      } else if (mod === "hidden_circle") {
        ctrlEl.innerHTML = `
          <div>
            <div class="ml-sec-title">阿波罗尼斯圆（|PA| / |PB| = k）</div>
            <div class="ml-slider-row"><label>k</label><input id="ml-k" type="range" min="0.5" max="3.0" step="0.05" value="${lab.apolK}"><span class="ml-slider-val" id="ml-k-v">${fmt(lab.apolK)}</span></div>
            <div class="ml-slider-row"><label>半距</label><input id="ml-hd" type="range" min="1.2" max="3.2" step="0.1" value="${lab.apolHalf}"><span class="ml-slider-val" id="ml-hd-v">${fmt(lab.apolHalf, 1)}</span></div>
            <div class="ml-slider-row"><label>角度</label><input id="ml-th" type="range" min="0" max="6.28" step="0.03" value="${lab.apolTheta}"><span class="ml-slider-val" id="ml-th-v">${Math.round((lab.apolTheta * 180) / Math.PI)}°</span></div>
          </div>
          <div class="ml-readout" id="ml-readout"></div>
        `;
        document.getElementById("ml-k")?.addEventListener("input", (e) => { lab.apolK = Number(e.target.value); document.getElementById("ml-k-v").textContent = fmt(lab.apolK); draw(); });
        document.getElementById("ml-hd")?.addEventListener("input", (e) => { lab.apolHalf = Number(e.target.value); document.getElementById("ml-hd-v").textContent = fmt(lab.apolHalf, 1); draw(); });
        document.getElementById("ml-th")?.addEventListener("input", (e) => { lab.apolTheta = Number(e.target.value); document.getElementById("ml-th-v").textContent = `${Math.round((lab.apolTheta * 180) / Math.PI)}°`; draw(); });
        if (titleEl) titleEl.textContent = "压轴隐圆 · 阿波罗尼斯圆动态演示";
        if (hintEl) hintEl.textContent = "直接拖动动点 P 验证 |PA| / |PB| 始终等于 k";
      } else if (mod === "conic") {
        ctrlEl.innerHTML = `
          <div>
            <div class="ml-sec-title">圆锥曲线类型</div>
            <div class="ml-preset-row">
              ${[["ellipse", "椭圆"], ["hyperbola", "双曲线"], ["parabola", "抛物线"]].map(([id, l]) => `<button type="button" class="ml-chip ${lab.conicKind === id ? "active" : ""}" data-ck="${id}">${l}</button>`).join("")}
            </div>
          </div>
          <div>
            <div class="ml-slider-row"><label>${lab.conicKind === "parabola" ? "p" : "a"}</label><input id="ml-ca" type="range" min="${lab.conicKind === "parabola" ? 0.8 : 2.0}" max="5.0" step="0.1" value="${lab.conicA}"><span class="ml-slider-val" id="ml-ca-v">${fmt(lab.conicA, 1)}</span></div>
            ${lab.conicKind !== "parabola" ? `<div class="ml-slider-row"><label>b</label><input id="ml-cb" type="range" min="1.2" max="4.2" step="0.1" value="${lab.conicB}"><span class="ml-slider-val" id="ml-cb-v">${fmt(lab.conicB, 1)}</span></div>` : ""}
            <div class="ml-slider-row"><label>动点</label><input id="ml-ct" type="range" min="-2.6" max="2.6" step="0.03" value="${lab.conicT}"><span class="ml-slider-val" id="ml-ct-v">${fmt(lab.conicT, 2)}</span></div>
          </div>
          <div class="ml-readout" id="ml-readout"></div>
        `;
        ctrlEl.querySelectorAll("[data-ck]").forEach((btn) =>
          btn.addEventListener("click", () => {
            lab.conicKind = btn.dataset.ck;
            lab.conicA = lab.conicKind === "parabola" ? 1.8 : lab.conicKind === "hyperbola" ? 2.4 : 4.0;
            lab.conicB = lab.conicKind === "hyperbola" ? 2.0 : 2.6;
            lab.conicT = lab.conicKind === "parabola" ? 1.6 : 0.8;
            buildControls(); draw();
          })
        );
        document.getElementById("ml-ca")?.addEventListener("input", (e) => { lab.conicA = Number(e.target.value); document.getElementById("ml-ca-v").textContent = fmt(lab.conicA, 1); draw(); });
        document.getElementById("ml-cb")?.addEventListener("input", (e) => { lab.conicB = Number(e.target.value); document.getElementById("ml-cb-v").textContent = fmt(lab.conicB, 1); draw(); });
        document.getElementById("ml-ct")?.addEventListener("input", (e) => { lab.conicT = Number(e.target.value); document.getElementById("ml-ct-v").textContent = fmt(lab.conicT, 2); draw(); });
        if (titleEl) titleEl.textContent = "圆锥曲线焦点定义与离心率";
        if (hintEl) hintEl.textContent = "拖动滑块或曲线上动点 P 实时验证定义等式";
      } else if (mod === "solid3d") {
        ctrlEl.innerHTML = `
          <div>
            <div class="ml-sec-title">几何体选择</div>
            <div class="ml-preset-row">
              ${[["cube", "正方体"], ["pyramid", "正四棱锥"], ["tetra", "正四面体"]].map(([id, l]) => `<button type="button" class="ml-chip ${lab.solidKind === id ? "active" : ""}" data-sk="${id}">${l}</button>`).join("")}
            </div>
          </div>
          <div>
            <div class="ml-slider-row"><label>截面</label><input id="ml-slice" type="range" min="-1.1" max="1.1" step="0.02" value="${lab.slicePos}"><span class="ml-slider-val" id="ml-sl-v">${fmt(lab.slicePos, 2)}</span></div>
            <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px;"><input type="checkbox" id="ml-sph" ${lab.showSphere ? "checked" : ""}> 显示外接球心 O 与 Rt△OO₁A</label>
          </div>
          <div class="ml-readout" id="ml-readout"></div>
        `;
        ctrlEl.querySelectorAll("[data-sk]").forEach((btn) =>
          btn.addEventListener("click", () => { lab.solidKind = btn.dataset.sk; buildControls(); draw(); })
        );
        document.getElementById("ml-slice")?.addEventListener("input", (e) => { lab.slicePos = Number(e.target.value); document.getElementById("ml-sl-v").textContent = fmt(lab.slicePos, 2); draw(); });
        document.getElementById("ml-sph")?.addEventListener("change", (e) => { lab.showSphere = e.target.checked; draw(); });
        if (titleEl) titleEl.textContent = "3D 立体几何 · 外接球球心与动态截面";
        if (hintEl) hintEl.textContent = "按住画面 360° 自由拖拽旋转立体图形";
      } else {
        ctrlEl.innerHTML = `
          <div>
            <div class="ml-sec-title">正态分布 N(μ, σ²)</div>
            <div class="ml-slider-row"><label>μ</label><input id="ml-mu" type="range" min="-2.0" max="2.0" step="0.1" value="${lab.mu}"><span class="ml-slider-val" id="ml-mu-v">${fmt(lab.mu, 1)}</span></div>
            <div class="ml-slider-row"><label>σ</label><input id="ml-sg" type="range" min="0.5" max="2.0" step="0.05" value="${lab.sigma}"><span class="ml-slider-val" id="ml-sg-v">${fmt(lab.sigma, 2)}</span></div>
            <div class="ml-slider-row"><label>x₁</label><input id="ml-x1" type="range" min="-4.0" max="4.0" step="0.05" value="${lab.x1}"><span class="ml-slider-val" id="ml-x1-v">${fmt(lab.x1, 2)}</span></div>
            <div class="ml-slider-row"><label>x₂</label><input id="ml-x2" type="range" min="-4.0" max="4.0" step="0.05" value="${lab.x2}"><span class="ml-slider-val" id="ml-x2-v">${fmt(lab.x2, 2)}</span></div>
          </div>
          <div class="ml-readout" id="ml-readout"></div>
        `;
        document.getElementById("ml-mu")?.addEventListener("input", (e) => { lab.mu = Number(e.target.value); document.getElementById("ml-mu-v").textContent = fmt(lab.mu, 1); draw(); });
        document.getElementById("ml-sg")?.addEventListener("input", (e) => { lab.sigma = Number(e.target.value); document.getElementById("ml-sg-v").textContent = fmt(lab.sigma, 2); draw(); });
        document.getElementById("ml-x1")?.addEventListener("input", (e) => { lab.x1 = Number(e.target.value); document.getElementById("ml-x1-v").textContent = fmt(lab.x1, 2); draw(); });
        document.getElementById("ml-x2")?.addEventListener("input", (e) => { lab.x2 = Number(e.target.value); document.getElementById("ml-x2-v").textContent = fmt(lab.x2, 2); draw(); });
        if (titleEl) titleEl.textContent = "概率统计 · 正态分布曲线与 3σ 原则";
        if (hintEl) hintEl.textContent = "左右拖动横轴上的 x₁ / x₂ 白点实时积分求概率";
      }
    }

    function draw() {
      const { ctx: c, width, height } = syncCanvasDpr(canvas);
      const pal = mathPalette();
      c.fillStyle = pal.bg;
      c.fillRect(0, 0, width, height);

      if (mod === "function") {
        const p = FUNC_PRESETS.find((x) => x.id === lab.funcPreset) || FUNC_PRESETS[0];
        const cx = width / 2, cy = height * 0.56;
        const scale = Math.min(width, height) / 8.2 * lab.zoom;
        drawGrid2D(c, width, height, cx, cy, scale, pal);

        const plot = (fn, color, lw, dash) => {
          c.save();
          c.strokeStyle = color;
          c.lineWidth = lw;
          if (dash) c.setLineDash(dash);
          c.beginPath();
          let pen = false;
          for (let px = 0; px <= width; px += 2) {
            const x = (px - cx) / scale;
            const y = fn(x);
            if (!Number.isFinite(y) || Math.abs(y) > 40) { pen = false; continue; }
            const py = cy - y * scale;
            if (!pen) { c.moveTo(px, py); pen = true; } else c.lineTo(px, py);
          }
          c.stroke();
          c.restore();
        };

        const f = (x) => p.fn(x, lab.a, lab.b);
        const g = (x) => p.g(x, lab.a, lab.b);

        if (lab.showInt) {
          const iA = Math.min(0, lab.x0), iB = Math.max(0, lab.x0);
          c.save();
          c.fillStyle = pal.fill;
          c.beginPath();
          c.moveTo(cx + iA * scale, cy);
          for (let i = 0; i <= 50; i++) {
            const x = iA + ((iB - iA) * i) / 50;
            const y = f(x);
            if (Number.isFinite(y) && Math.abs(y) < 30) c.lineTo(cx + x * scale, cy - y * scale);
          }
          c.lineTo(cx + iB * scale, cy);
          c.closePath();
          c.fill();
          c.restore();
        }

        plot(f, pal.c0, 2.8);
        plot(g, pal.c1, 2.0, [6, 4]);
        if (lab.showDeriv) {
          plot((x) => (f(x + 1e-4) - f(x - 1e-4)) / 2e-4, pal.c2, 1.8, [4, 4]);
        }

        const y0 = f(lab.x0);
        const k = (f(lab.x0 + 1e-4) - f(lab.x0 - 1e-4)) / 2e-4;
        if (Number.isFinite(y0) && Number.isFinite(k)) {
          plot((x) => y0 + k * (x - lab.x0), pal.tangent, 2.0);
          drawDot(c, cx + lab.x0 * scale, cy - y0 * scale, 6.5, "#fff", pal.tangent, `P(${fmt(lab.x0, 2)}, ${fmt(y0, 2)})`, 10, -12, pal);
        }
        const area = simpson((x) => (Number.isFinite(f(x)) && Math.abs(f(x)) < 30 ? f(x) : 0), Math.min(0, lab.x0), Math.max(0, lab.x0));
        const gap = f(lab.x0) - g(lab.x0);
        updateReadout(
          `<div><strong>切点斜率：</strong>$k = f'(${fmt(lab.x0, 2)}) = ${fmt(k, 3)}$</div>` +
          (Number.isFinite(gap) ? `<div><strong>放缩差值：</strong>$f(x_0) - g(x_0) = ${fmt(gap, 3)}$</div>` : "") +
          `<div><strong>定积分：</strong>$\\int = ${fmt(area, 3)}$</div>` +
          `<div class="ml-note">${p.note}</div>`
        );
      } else if (mod === "hidden_circle") {
        const d = lab.apolHalf, k = lab.apolK;
        const perp = Math.abs(k - 1) < 0.03;
        const center = perp ? 0 : (d * (k * k + 1)) / (k * k - 1);
        const radius = perp ? 4 : Math.abs((2 * d * k) / (k * k - 1));
        const scale = Math.min(
          (width * 0.44) / Math.max(d + 1.5, perp ? 6.2 : Math.abs(center) + radius + 1.5),
          (height * 0.44) / Math.max(4.5, perp ? 5 : radius + 1.4)
        );
        const cx = width / 2, cy = height / 2;
        drawGrid2D(c, width, height, cx, cy, scale, pal);

        const px = perp ? 0 : center + radius * Math.cos(lab.apolTheta);
        const py = perp ? Math.sin(lab.apolTheta) * 2.8 : radius * Math.sin(lab.apolTheta);
        const pa = Math.hypot(px + d, py), pb = Math.hypot(px - d, py);

        if (perp) {
          c.save(); c.strokeStyle = pal.c0; c.lineWidth = 2.6;
          c.beginPath(); c.moveTo(cx, 16); c.lineTo(cx, height - 16); c.stroke(); c.restore();
        } else {
          const ox = cx + center * scale, oy = cy;
          c.save(); c.strokeStyle = pal.c0; c.lineWidth = 2.6; c.fillStyle = pal.fill;
          c.beginPath(); c.arc(ox, oy, radius * scale, 0, Math.PI * 2); c.fill(); c.stroke(); c.restore();
          const mx = (d * (k - 1)) / (k + 1), nx = (d * (k + 1)) / (k - 1);
          drawDot(c, ox, oy, 4.5, pal.c0, pal.bg, `O(${fmt(center, 1)},0)`, 6, 15, pal);
          drawDot(c, cx + mx * scale, cy, 4, pal.c1, pal.bg, "M", -6, -12, pal);
          drawDot(c, cx + nx * scale, cy, 4, pal.c1, pal.bg, "N", 7, -12, pal);
        }
        // Segments PA, PB
        c.save(); c.strokeStyle = pal.c2; c.lineWidth = 2;
        c.beginPath(); c.moveTo(cx - d * scale, cy); c.lineTo(cx + px * scale, cy - py * scale);
        c.lineTo(cx + d * scale, cy); c.stroke(); c.restore();

        drawDot(c, cx - d * scale, cy, 4.5, pal.tangent, pal.bg, `A(-${fmt(d, 1)},0)`, -8, 16, pal);
        drawDot(c, cx + d * scale, cy, 4.5, pal.tangent, pal.bg, `B(${fmt(d, 1)},0)`, 8, 16, pal);
        drawDot(c, cx + px * scale, cy - py * scale, 6.5, "#fff", pal.c2, `P(${fmt(px, 1)},${fmt(py, 1)})`, 9, -11, pal);

        updateReadout(
          `<div><strong>实时验证：</strong>$\\frac{|PA|}{|PB|} = \\frac{${fmt(pa)}}{${fmt(pb)}} = ${fmt(pa / Math.max(1e-6, pb), 3)}$</div>` +
          (perp ? `<div><strong>退化情形：</strong>$k = 1$ 时轨迹为 AB 垂直平分线 $x = 0$</div>` :
            `<div><strong>圆心：</strong>$O(${fmt(center, 2)}, 0)$</div><div><strong>半径：</strong>$R = ${fmt(radius, 2)}$</div>`)
        );
      } else if (mod === "conic") {
        const a = lab.conicA, b = lab.conicB;
        const maxR = lab.conicKind === "parabola" ? Math.max(7, a * 4.5) : Math.max(a, b) * 2.7;
        const scale = Math.min(width, height) / maxR;
        const cx = lab.conicKind === "parabola" ? width * 0.28 : width / 2, cy = height / 2;
        drawGrid2D(c, width, height, cx, cy, scale, pal);

        c.save(); c.strokeStyle = pal.c0; c.lineWidth = 2.6;
        if (lab.conicKind === "ellipse") {
          const cF = Math.sqrt(Math.max(0.01, a * a - b * b));
          c.beginPath(); c.ellipse(cx, cy, a * scale, b * scale, 0, 0, Math.PI * 2); c.stroke();
          const px = a * Math.cos(lab.conicT), py = b * Math.sin(lab.conicT);
          const d1 = Math.hypot(px + cF, py), d2 = Math.hypot(px - cF, py);
          c.strokeStyle = pal.c2; c.lineWidth = 1.9;
          c.beginPath(); c.moveTo(cx - cF * scale, cy); c.lineTo(cx + px * scale, cy - py * scale); c.lineTo(cx + cF * scale, cy); c.stroke();
          c.restore();
          drawDot(c, cx - cF * scale, cy, 4.5, pal.tangent, pal.bg, "F₁", -8, 14, pal);
          drawDot(c, cx + cF * scale, cy, 4.5, pal.tangent, pal.bg, "F₂", 8, 14, pal);
          drawDot(c, cx + px * scale, cy - py * scale, 6.5, "#fff", pal.c2, "P", 9, -10, pal);
          updateReadout(`<div><strong>定义验证：</strong>$|PF_1|+|PF_2| = ${fmt(d1 + d2, 2)} = 2a$</div><div><strong>离心率：</strong>$e = c/a = ${fmt(cF / a, 3)}$</div>`);
        } else if (lab.conicKind === "hyperbola") {
          const cF = Math.sqrt(a * a + b * b);
          // Asymptotes
          c.setLineDash([5, 5]); c.strokeStyle = pal.hidden; c.lineWidth = 1.3;
          const m = b / a;
          c.beginPath(); c.moveTo(0, cy + (cx / scale) * m * scale); c.lineTo(width, cy - ((width - cx) / scale) * m * scale);
          c.moveTo(0, cy - (cx / scale) * m * scale); c.lineTo(width, cy + ((width - cx) / scale) * m * scale); c.stroke();
          c.setLineDash([]); c.strokeStyle = pal.c0; c.lineWidth = 2.6;
          for (const sgn of [-1, 1]) {
            c.beginPath();
            for (let i = -30; i <= 30; i++) {
              const t = i * 0.06;
              const x = sgn * a * Math.cosh(t), y = b * Math.sinh(t);
              if (i === -30) c.moveTo(cx + x * scale, cy - y * scale);
              else c.lineTo(cx + x * scale, cy - y * scale);
            }
            c.stroke();
          }
          const tP = Math.max(-1.4, Math.min(1.4, lab.conicT * 0.6));
          const px = a * Math.cosh(tP), py = b * Math.sinh(tP);
          const d1 = Math.hypot(px + cF, py), d2 = Math.hypot(px - cF, py);
          c.strokeStyle = pal.c2; c.lineWidth = 1.9;
          c.beginPath(); c.moveTo(cx - cF * scale, cy); c.lineTo(cx + px * scale, cy - py * scale); c.lineTo(cx + cF * scale, cy); c.stroke();
          c.restore();
          drawDot(c, cx - cF * scale, cy, 4.5, pal.tangent, pal.bg, "F₁", -8, 14, pal);
          drawDot(c, cx + cF * scale, cy, 4.5, pal.tangent, pal.bg, "F₂", 8, 14, pal);
          drawDot(c, cx + px * scale, cy - py * scale, 6.5, "#fff", pal.c2, "P", 9, -10, pal);
          updateReadout(`<div><strong>定义验证：</strong>$||PF_1|-|PF_2|| = ${fmt(Math.abs(d1 - d2), 2)} = 2a$</div><div><strong>离心率：</strong>$e = ${fmt(cF / a, 3)}$</div>`);
        } else {
          // Directrix
          c.setLineDash([5, 5]); c.strokeStyle = pal.c1; c.lineWidth = 1.6;
          c.beginPath(); c.moveTo(cx - (a / 2) * scale, 12); c.lineTo(cx - (a / 2) * scale, height - 12); c.stroke();
          c.setLineDash([]); c.strokeStyle = pal.c0; c.lineWidth = 2.6;
          c.beginPath();
          for (let i = -40; i <= 40; i++) {
            const y = i * 0.14;
            const x = (y * y) / (2 * a);
            if (i === -40) c.moveTo(cx + x * scale, cy - y * scale);
            else c.lineTo(cx + x * scale, cy - y * scale);
          }
          c.stroke();
          const py = lab.conicT, px = (py * py) / (2 * a);
          const pf = Math.hypot(px - a / 2, py), ph = px + a / 2;
          c.strokeStyle = pal.c2; c.lineWidth = 1.9;
          c.beginPath(); c.moveTo(cx + (a / 2) * scale, cy); c.lineTo(cx + px * scale, cy - py * scale); c.lineTo(cx - (a / 2) * scale, cy - py * scale); c.stroke();
          c.restore();
          drawDot(c, cx + (a / 2) * scale, cy, 4.5, pal.tangent, pal.bg, "F", 7, 14, pal);
          drawDot(c, cx + px * scale, cy - py * scale, 6.5, "#fff", pal.c2, "P", 9, -10, pal);
          updateReadout(`<div><strong>定义验证：</strong>$|PF| = ${fmt(pf, 2)}$, $|PH| = ${fmt(ph, 2)}$</div><div><strong>准线：</strong>$x = -${fmt(a / 2, 2)}$</div>`);
        }
      } else if (mod === "solid3d") {
        const solid = buildSolid(lab.solidKind);
        const cx = width / 2, cy = height / 2 + 10;
        const scale = Math.min(width, height) * 0.21;
        const cyaw = Math.cos(lab.yaw), syaw = Math.sin(lab.yaw);
        const cp = Math.cos(lab.pitch), sp = Math.sin(lab.pitch);
        const proj = ([x, y, z]) => {
          const x1 = x * cyaw - y * syaw;
          const y1 = x * syaw + y * cyaw;
          const z2 = z * cp - y1 * sp;
          const y2 = z * sp + y1 * cp;
          const depth = 4.6 / (4.6 - y2 * 0.7);
          return { x: cx + x1 * scale * depth, y: cy - z2 * scale * depth, d: y2 };
        };

        // Circumsphere wireframe
        const sphereR = solid.sphereR || Math.hypot(solid.baseR, solid.sphereZ - solid.baseCenter[2]);
        const pO = proj([0, 0, solid.sphereZ]);
        if (lab.showSphere) {
          c.save();
          c.strokeStyle = "rgba(90, 169, 236, 0.25)";
          c.fillStyle = "rgba(90, 169, 236, 0.05)";
          c.lineWidth = 1.2;
          c.beginPath(); c.arc(pO.x, pO.y, sphereR * scale, 0, Math.PI * 2); c.fill(); c.stroke();
          c.setLineDash([4, 4]);
          c.beginPath();
          for (let i = 0; i <= 48; i++) {
            const ang = (i * Math.PI * 2) / 48;
            const pt = proj([sphereR * Math.cos(ang), sphereR * Math.sin(ang), solid.sphereZ]);
            if (i === 0) c.moveTo(pt.x, pt.y); else c.lineTo(pt.x, pt.y);
          }
          c.stroke();
          c.restore();
        }

        // Dynamic slice polygon
        const poly = sliceSolid(solid, [0.58, 0.52, 0.63], lab.slicePos);
        if (poly.length >= 3) {
          c.save();
          c.fillStyle = pal.fillWarm;
          c.strokeStyle = pal.c2;
          c.lineWidth = 2.2;
          c.beginPath();
          poly.forEach((pt, idx) => {
            const q = proj(pt);
            if (idx === 0) c.moveTo(q.x, q.y); else c.lineTo(q.x, q.y);
          });
          c.closePath(); c.fill(); c.stroke();
          c.restore();
        }

        // Solid edges
        const pVerts = solid.verts.map(proj);
        for (const [i, j] of solid.edges) {
          const a = pVerts[i], b = pVerts[j];
          const hidden = (a.d + b.d) * 0.5 < -0.2;
          c.save();
          c.strokeStyle = hidden ? pal.hidden : pal.edge;
          c.lineWidth = hidden ? 1.4 : 2.1;
          if (hidden) c.setLineDash([5, 4]);
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
          c.restore();
        }

        if (lab.showSphere) {
          const pO1 = proj(solid.baseCenter);
          const pA = pVerts[0];
          c.save();
          c.strokeStyle = pal.c1; c.lineWidth = 2;
          c.beginPath(); c.moveTo(pO1.x, pO1.y); c.lineTo(pA.x, pA.y); c.stroke();
          c.strokeStyle = pal.tangent; c.lineWidth = 2.2;
          c.beginPath(); c.moveTo(pO1.x, pO1.y); c.lineTo(pO.x, pO.y); c.stroke();
          c.setLineDash([4, 3]);
          c.beginPath(); c.moveTo(pO.x, pO.y); c.lineTo(pA.x, pA.y); c.stroke();
          c.restore();
          drawDot(c, pO1.x, pO1.y, 4, pal.c1, pal.bg, "O₁", 7, 10, pal);
          drawDot(c, pO.x, pO.y, 5.5, "#ffd166", pal.tangent, "O(球心)", 8, -8, pal);
        }

        solid.labels.forEach((l, i) => {
          const pt = pVerts[i];
          const dx = (pt.x - cx) * 0.14;
          const dy = (pt.y - cy) * 0.14;
          c.font = "700 12.5px Georgia, serif";
          c.fillStyle = pal.text;
          c.textAlign = "center"; c.textBaseline = "middle";
          c.fillText(l, pt.x + dx + (dx >= 0 ? 7 : -7), pt.y + dy + (dy >= 0 ? 6 : -6));
        });

        updateReadout(
          `<div><strong>当前几何体：</strong>${solid.label}</div>` +
          `<div><strong>截面边数：</strong>${poly.length >= 3 ? `${poly.length} 边形` : "未截中"}</div>` +
          `<div><strong>外接球半径：</strong>$R = ${fmt(sphereR, 2)}$</div>`
        );
      } else {
        const cx = width / 2, cy = height * 0.82;
        const sx = width / 9.2, sy = height * 0.65 / (0.42 / Math.max(0.5, lab.sigma * 0.62));
        const pdf = (x) => Math.exp(-0.5 * ((x - lab.mu) / lab.sigma) ** 2) / (lab.sigma * Math.sqrt(2 * Math.PI));

        // Grid & baseline
        c.save();
        c.strokeStyle = pal.grid; c.lineWidth = 1;
        for (let gx = -4; gx <= 4; gx++) {
          const px = cx + gx * sx;
          c.beginPath(); c.moveTo(px, 24); c.lineTo(px, cy); c.stroke();
        }
        c.strokeStyle = pal.axis; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(20, cy); c.lineTo(width - 20, cy); c.stroke();
        c.fillStyle = pal.muted; c.font = "600 11px sans-serif"; c.textAlign = "center";
        for (let gx = -4; gx <= 4; gx++) c.fillText(String(gx), cx + gx * sx, cy + 16);
        c.restore();

        const lo = Math.min(lab.x1, lab.x2), hi = Math.max(lab.x1, lab.x2);
        c.save();
        c.fillStyle = pal.fill;
        c.beginPath();
        c.moveTo(cx + lo * sx, cy);
        for (let i = 0; i <= 60; i++) {
          const x = lo + ((hi - lo) * i) / 60;
          c.lineTo(cx + x * sx, cy - pdf(x) * sy);
        }
        c.lineTo(cx + hi * sx, cy); c.closePath(); c.fill();

        c.strokeStyle = pal.c0; c.lineWidth = 2.8;
        c.beginPath();
        for (let px = 20; px <= width - 20; px += 2) {
          const x = (px - cx) / sx;
          const py = cy - pdf(x) * sy;
          if (px === 20) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.stroke();

        // Mean axis
        c.setLineDash([5, 4]); c.strokeStyle = pal.c1; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(cx + lab.mu * sx, cy); c.lineTo(cx + lab.mu * sx, cy - pdf(lab.mu) * sy); c.stroke();
        c.restore();

        drawDot(c, cx + lab.x1 * sx, cy, 6.5, "#fff", pal.tangent, `x₁=${fmt(lab.x1, 1)}`, -6, 22, pal);
        drawDot(c, cx + lab.x2 * sx, cy, 6.5, "#fff", pal.c2, `x₂=${fmt(lab.x2, 1)}`, 6, 22, pal);

        const prob = simpson(pdf, lo, hi, 80);
        updateReadout(
          `<div><strong>区间概率：</strong>$P(${fmt(lo, 2)} \\le X \\le ${fmt(hi, 2)}) \\approx ${(prob * 100).toFixed(2)}\\%$</div>` +
          `<div><strong>参考：</strong>$1\\sigma \\approx 68.27\\%$, $2\\sigma \\approx 95.45\\%$</div>`
        );
      }
    }

    buildControls();
    draw();

    // Pointer interactions
    canvas.addEventListener("pointerdown", (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      if (mod === "solid3d") dragging = { kind: "solid", sx: px, sy: py, yaw: lab.yaw, pitch: lab.pitch };
      else if (mod === "function") { dragging = { kind: "fn_x0" }; lab.playing = false; }
      else if (mod === "hidden_circle") dragging = { kind: "apol_p" };
      else if (mod === "normal") {
        const cx = rect.width / 2, sx = rect.width / 9.2;
        const x = (px - cx) / sx;
        dragging = { kind: Math.abs(x - lab.x1) <= Math.abs(x - lab.x2) ? "norm_x1" : "norm_x2" };
      } else if (mod === "conic") dragging = { kind: "conic_t" };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (dragging.kind === "solid") {
        lab.yaw = dragging.yaw + (px - dragging.sx) * 0.01;
        lab.pitch = Math.max(-1.2, Math.min(1.2, dragging.pitch + (py - dragging.sy) * 0.01));
      } else if (dragging.kind === "fn_x0") {
        const scale = Math.min(rect.width, rect.height) / 8.2 * lab.zoom;
        lab.x0 = Math.max(-2.6, Math.min(2.6, (px - rect.width / 2) / scale));
        const el = document.getElementById("ml-x0"), v = document.getElementById("ml-x0-v");
        if (el) el.value = lab.x0; if (v) v.textContent = fmt(lab.x0);
      } else if (dragging.kind === "apol_p") {
        const d = lab.apolHalf, k = lab.apolK;
        const perp = Math.abs(k - 1) < 0.03;
        const center = perp ? 0 : (d * (k * k + 1)) / (k * k - 1);
        const radius = perp ? 4 : Math.abs((2 * d * k) / (k * k - 1));
        const scale = Math.min(
          (rect.width * 0.44) / Math.max(d + 1.5, perp ? 6.2 : Math.abs(center) + radius + 1.5),
          (rect.height * 0.44) / Math.max(4.5, perp ? 5 : radius + 1.4)
        );
        const ox = rect.width / 2 + center * scale, oy = rect.height / 2;
        lab.apolTheta = perp
          ? Math.asin(Math.max(-1, Math.min(1, (oy - py) / (scale * 2.8))))
          : Math.atan2(oy - py, px - ox);
        const el = document.getElementById("ml-th"), v = document.getElementById("ml-th-v");
        if (el) el.value = lab.apolTheta; if (v) v.textContent = `${Math.round(((lab.apolTheta + Math.PI * 2) % (Math.PI * 2)) * 180 / Math.PI)}°`;
      } else if (dragging.kind === "norm_x1" || dragging.kind === "norm_x2") {
        const val = Math.max(-4, Math.min(4, (px - rect.width / 2) / (rect.width / 9.2)));
        if (dragging.kind === "norm_x1") {
          lab.x1 = val;
          const el = document.getElementById("ml-x1"), v = document.getElementById("ml-x1-v");
          if (el) el.value = val; if (v) v.textContent = fmt(val, 2);
        } else {
          lab.x2 = val;
          const el = document.getElementById("ml-x2"), v = document.getElementById("ml-x2-v");
          if (el) el.value = val; if (v) v.textContent = fmt(val, 2);
        }
      } else if (dragging.kind === "conic_t") {
        lab.conicT = Math.max(-2.6, Math.min(2.6, ((px - rect.width / 2) / rect.width) * 5.2));
        const el = document.getElementById("ml-ct"), v = document.getElementById("ml-ct-v");
        if (el) el.value = lab.conicT; if (v) v.textContent = fmt(lab.conicT, 2);
      }
      draw();
    });
    canvas.addEventListener("pointerup", () => { dragging = null; });

    const onWheel = (e) => {
      if (mod !== "function") return;
      e.preventDefault();
      lab.zoom = Math.max(0.55, Math.min(2.2, lab.zoom * (e.deltaY < 0 ? 1.1 : 0.91)));
      draw();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });

    // Optional animation loop for function auto-demo
    const tick = (now) => {
      if (mod === "function" && lab.playing) {
        lab.x0 = 1.8 * Math.sin(now / 1100);
        const el = document.getElementById("ml-x0"), v = document.getElementById("ml-x0-v");
        if (el) el.value = lab.x0; if (v) v.textContent = fmt(lab.x0);
        draw();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    // Top bar actions
    document.querySelectorAll("[data-ml-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.mathLabModule = btn.dataset.mlTab;
        render({ animate: false });
      })
    );
    document.getElementById("ml-reset")?.addEventListener("click", () => {
      lab.zoom = 1; lab.yaw = 0.72; lab.pitch = 0.42; lab.slicePos = 0.15; lab.apolK = 2.0; lab.apolHalf = 2.0; lab.mu = 0; lab.sigma = 1; lab.x1 = -1; lab.x2 = 1;
      buildControls(); draw(); showToast("已重置画板视角与参数");
    });
    document.getElementById("ml-export")?.addEventListener("click", () => {
      const a = document.createElement("a");
      a.download = `math-lab-${mod}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
      showToast("✓ 已导出高清 PNG 图片！");
    });
    document.getElementById("ml-copy")?.addEventListener("click", () => {
      if (canvas.toBlob && navigator.clipboard?.write && window.ClipboardItem) {
        canvas.toBlob(async (blob) => {
          try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            showToast("📋 高清插图已复制到剪贴板，可直接粘贴到 Word / PPT！");
          } catch {
            showToast("当前浏览器限制剪贴板写入，可点右侧「导出高清 PNG」保存～");
          }
        });
      } else {
        showToast("可点右侧「导出高清 PNG」保存插图～");
      }
    });

    registerCleanup(() => {
      if (rafId) window.cancelAnimationFrame(rafId);
      canvas.removeEventListener("wheel", onWheel);
    });
  }

  // ---------- MODULE C: TOPIC HANDOUT FACTORY ----------
  const TOPIC_PRESETS = [
    {
      id: "deriv", domain: "函数与导数", kp: "函数与导数",
      title: "导数压轴：切线放缩与极值零点",
      subtitle: "高三二轮微专题 · 母题变式精讲（1 课时）",
      guide: "1. 核心切线放缩：eˣ ≥ x + 1（x=0 取等）；ln x ≤ x - 1（x=1 取等）。\n2. 极值与零点判断：先求定义域，再因式分解导函数看变号零点。",
      pitfall: "易错提醒：切点处斜率等于导数值，但过某点的切线未必该点就是切点！",
    },
    {
      id: "trig", domain: "三角与向量", kp: "三角函数",
      title: "三角恒等变换与平面向量",
      subtitle: "高频基础必拿分微专题 · 配角技巧",
      guide: "1. 配角思想：观察目标角与已知角的倍数、差值关系（如 2α = 2θ - π）。\n2. 垂直向量秒杀：a ⊥ b ⇔ a·b = 0。",
      pitfall: "易错提醒：诱导公式口诀「奇变偶不变，符号看象限」，务必先判断象限正负！",
    },
    {
      id: "solid", domain: "立体几何", kp: "立体几何",
      title: "立体几何：证明平行与空间向量建系",
      subtitle: "解答题规范保分微专题",
      guide: "1. 线面平行三件套：面内找线、面外声明、两线平行。\n2. 建系步骤：写清垂直关系 → 列出坐标 → 求法向量 → 代入夹角公式。",
      pitfall: "易错提醒：线面角正弦值 sinθ = |cos⟨n, v⟩|，切勿漏写绝对值！",
    },
    {
      id: "conic", domain: "圆锥曲线", kp: "圆锥曲线",
      title: "圆锥曲线：焦点三角形与离心率",
      subtitle: "选填压轴突破 · 几何定义优先",
      guide: "1. 椭圆定义：|PF₁| + |PF₂| = 2a；双曲线定义：||PF₁| - |PF₂|| = 2a。\n2. 遇垂直焦点三角形，优先联立勾股定理与定义求 e。",
      pitfall: "易错提醒：双曲线需留意动点落在左支还是右支，避免漏掉负号。",
    },
    {
      id: "seq", domain: "数列与代数", kp: "数列",
      title: "数列通项构造与错位相减求和",
      subtitle: "高三高频大题 · 稳拿满分模板",
      guide: "1. 等差下标和性质：m + n = p + q ⇒ aₘ + aₙ = aₚ + a_q。\n2. 构造等比与错位相减：公比同乘错位对齐，首尾单独核算。",
      pitfall: "易错提醒：错位相减最后一项别忘变号，结果建议用 n=1、n=2 代回验算！",
    },
    {
      id: "prob", domain: "概率与统计", kp: "概率与统计",
      title: "概率统计：正态分布与对称区间",
      subtitle: "新高考重头戏 · 读图与 3σ 原则",
      guide: "1. 正态曲线关于 x = μ 对称，P(X > μ) = 0.5。\n2. 熟记 1σ≈0.6827、2σ≈0.9545、3σ≈0.9973。",
      pitfall: "易错提醒：N(110, 10²) 中标准差 σ = 10，而非方差 100！",
    },
  ];

  function buildTopicItems(questions, preset) {
    const matched = questions.filter((q) => q.knowledge === preset.kp || (preset.id === "trig" && q.knowledge === "平面向量"));
    const items = [];
    matched.forEach((q, idx) => {
      items.push({ badge: `例 ${idx + 1}`, isVar: false, q });
      if (q.variation) {
        items.push({
          badge: `变式 ${idx + 1}-1`,
          isVar: true,
          q: { ...q, stem: q.variation.stem, options: q.variation.options, answer: q.variation.answer, analysis: q.variation.analysis },
        });
      }
    });
    return items;
  }

  function renderFactory(ctx) {
    const { state, esc, renderRich } = ctx;
    const preset = TOPIC_PRESETS.find((t) => t.id === state.factoryTopicId) || TOPIC_PRESETS[0];
    const items = buildTopicItems(state.questions, preset);
    const slides = [
      { kind: "cover", kicker: `高考微专题 · ${preset.domain}`, title: preset.title, body: preset.subtitle },
      { kind: "guide", kicker: "专题导学框架", title: "核心知识与易错提醒", body: `${preset.guide}\n\n⚠ ${preset.pitfall}` },
      ...items.map((it) => ({ kind: "q", kicker: `${it.badge} · ${it.q.type} · ${it.q.difficulty}`, title: it.q.stem, options: it.q.options, answer: it.q.answer, analysis: it.q.analysis })),
    ];
    const sIdx = Math.max(0, Math.min(slides.length - 1, state.factorySlideIdx || 0));
    const curSlide = slides[sIdx];
    const mode = state.factoryPreviewTab || "teacher";

    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">🪄 微专题讲义工厂 · 母题 × 变式</div>
          <h1 class="page-title">高考微专题讲义工厂</h1>
          <div class="page-sub">挑一个高频专题，自动配对题库里的母题与变式，实时预览「学生学案 / 教师讲义 / 课堂 PPT」并支持一键导出与投屏</div>
        </div>
        <div class="header-actions">
          <button class="btn btn-soft" id="tf-present">🖥 一键课堂投屏</button>
          <button class="btn btn-primary" id="tf-export-html">⬇ 导出可打印讲义 (.html)</button>
        </div>
      </div>

      <div class="tf-topic-grid">
        ${TOPIC_PRESETS.map((t) => {
          const n = state.questions.filter((q) => q.knowledge === t.kp || (t.id === "trig" && q.knowledge === "平面向量")).length;
          return `
            <button type="button" class="tf-topic-card ${t.id === preset.id ? "active" : ""}" data-tf-topic="${t.id}">
              <div class="tf-topic-top">
                <span class="tf-domain">${esc(t.domain)}</span>
                <span class="tf-match">${n} 道母题</span>
              </div>
              <div class="tf-topic-title">${esc(t.title)}</div>
              <div class="tf-topic-sub">${esc(t.subtitle)}</div>
            </button>
          `;
        }).join("")}
      </div>

      <div class="tf-workspace">
        <aside class="tf-editor">
          <div>
            <label>微专题标题</label>
            <input id="tf-title-inp" value="${esc(preset.title)}" />
          </div>
          <div>
            <label>核心知识与二级结论</label>
            <textarea id="tf-guide-inp" rows="4">${esc(preset.guide)}</textarea>
          </div>
          <div>
            <label>易错提醒（同步写入教师讲义与 PPT）</label>
            <textarea id="tf-pit-inp" rows="3">${esc(preset.pitfall)}</textarea>
          </div>
          <div class="sm-stat-grid">
            <div class="sm-stat"><strong>${items.filter((x) => !x.isVar).length}</strong><span>自动精选母题</span></div>
            <div class="sm-stat"><strong>${items.filter((x) => x.isVar).length}</strong><span>配套 AI 变式</span></div>
          </div>
        </aside>

        <section class="tf-preview-card">
          <div class="tf-preview-bar">
            <div class="tab-pills">
              <button class="pill-tab ${mode === "student" ? "active" : ""}" data-tf-mode="student">📄 学生学案</button>
              <button class="pill-tab ${mode === "teacher" ? "active" : ""}" data-tf-mode="teacher">📝 教师讲义</button>
              <button class="pill-tab ${mode === "ppt" ? "active" : ""}" data-tf-mode="ppt">🎞 课堂 PPT</button>
            </div>
            ${mode === "ppt" ? `
              <button class="btn btn-sm" id="tf-ppt-theme">${state.factoryPptDark ? "☀ 晴空淡蓝配色" : "🌙 护眼黑板配色"}</button>
            ` : ""}
          </div>

          ${mode === "ppt" ? `
            <div class="tf-slide ${state.factoryPptDark ? "ppt-dark" : ""}">
              <div class="tf-slide-kicker">${esc(curSlide.kicker)}</div>
              <div class="tf-slide-body">
                ${curSlide.kind === "cover"
                  ? `<h2 style="font-size:26px;margin:20px 0 8px;">${esc(curSlide.title)}</h2><p style="opacity:.82;">${esc(curSlide.body)}</p>`
                  : curSlide.kind === "guide"
                  ? `<h3 style="font-size:20px;margin:0 0 12px;">${esc(curSlide.title)}</h3><div style="white-space:pre-line;">${esc(curSlide.body)}</div>`
                  : `<div>${renderRich(curSlide.title)}</div>${curSlide.options?.length ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;margin-top:12px;font-size:14px;">${curSlide.options.map((o, i) => `<div><strong>${String.fromCharCode(65 + i)}.</strong> ${renderRich(o)}</div>`).join("")}</div>` : ""}<div style="margin-top:14px;padding:10px 12px;border-radius:10px;background:rgba(75,155,224,0.12);font-size:13.5px;"><strong>参考答案：</strong>${renderRich(curSlide.answer)}</div>`
                }
              </div>
              <div class="tf-slide-foot">
                <span>柒墨 · 微专题课堂演示</span>
                <span>第 ${sIdx + 1} / ${slides.length} 页</span>
              </div>
            </div>
            <div class="tf-slide-nav">
              <button class="btn btn-sm" id="tf-slide-prev">← 上一页</button>
              <span style="font-size:12px;color:var(--text-3);">共 ${slides.length} 页幻灯片（含封面与导学框架）</span>
              <button class="btn btn-sm" id="tf-slide-next">下一页 →</button>
            </div>
          ` : `
            <div class="tf-sheet">
              <h2 class="tf-sheet-title">${esc(preset.title)}</h2>
              <div class="tf-sheet-sub">${esc(preset.subtitle)} · ${mode === "student" ? "学生作答学案" : "教师精讲讲义"}</div>
              <div class="tf-guide-box"><strong>📌 核心知识与二级结论</strong><br/><span style="white-space:pre-line;">${esc(preset.guide)}</span></div>
              ${mode === "teacher" ? `<div class="tf-pitfall-box"><strong>⚠ ${esc(preset.pitfall)}</strong></div>` : ""}
              ${items.map((it) => `
                <div class="tf-q-block">
                  <div><span class="tf-q-badge ${it.isVar ? "var" : ""}">${esc(it.badge)}</span>${renderRich(it.q.stem)}</div>
                  ${it.q.options?.length ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:6px;padding-left:16px;font-size:13px;">${it.q.options.map((o, i) => `<div><strong>${String.fromCharCode(65 + i)}.</strong> ${renderRich(o)}</div>`).join("")}</div>` : ""}
                  ${mode === "teacher"
                    ? `<div class="tf-q-ans"><strong>【答案】</strong>${renderRich(it.q.answer)}<br/><strong>【解析】</strong>${renderRich(it.q.analysis)}</div>`
                    : `<div class="tf-blank-space">作答区（完整本地版导出 Word 自动预留充足空白）</div>`
                  }
                </div>
              `).join("")}
            </div>
          `}
        </section>
      </div>
    `;
  }

  function mountFactory(ctx) {
    const { state, esc, render, showToast, openPresentationForQuestions } = ctx;
    const preset = TOPIC_PRESETS.find((t) => t.id === state.factoryTopicId) || TOPIC_PRESETS[0];
    const items = buildTopicItems(state.questions, preset);
    const totalSlides = 2 + items.length;

    document.querySelectorAll("[data-tf-topic]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.factoryTopicId = btn.dataset.tfTopic;
        state.factorySlideIdx = 0;
        render({ animate: false });
      })
    );
    document.querySelectorAll("[data-tf-mode]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.factoryPreviewTab = btn.dataset.tfMode;
        render({ animate: false });
      })
    );
    document.getElementById("tf-ppt-theme")?.addEventListener("click", () => {
      state.factoryPptDark = !state.factoryPptDark;
      render({ animate: false });
    });
    document.getElementById("tf-slide-prev")?.addEventListener("click", () => {
      state.factorySlideIdx = ((state.factorySlideIdx || 0) - 1 + totalSlides) % totalSlides;
      render({ animate: false });
    });
    document.getElementById("tf-slide-next")?.addEventListener("click", () => {
      state.factorySlideIdx = ((state.factorySlideIdx || 0) + 1) % totalSlides;
      render({ animate: false });
    });
    document.getElementById("tf-title-inp")?.addEventListener("change", (e) => {
      preset.title = e.target.value.trim() || preset.title;
      render({ animate: false });
    });
    document.getElementById("tf-guide-inp")?.addEventListener("change", (e) => {
      preset.guide = e.target.value;
      render({ animate: false });
    });
    document.getElementById("tf-pit-inp")?.addEventListener("change", (e) => {
      preset.pitfall = e.target.value;
      render({ animate: false });
    });
    document.getElementById("tf-present")?.addEventListener("click", () => {
      if (!items.length) { showToast("当前专题暂无匹配题目"); return; }
      openPresentationForQuestions(items.map((it) => ({ ...it.q, number: it.badge })));
    });
    document.getElementById("tf-export-html")?.addEventListener("click", () => {
      const sheet = document.querySelector(".tf-sheet")?.outerHTML || `<p>${esc(preset.title)}</p>`;
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(preset.title)}</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css"><style>body{font-family:-apple-system,PingFang SC,sans-serif;max-width:820px;margin:28px auto;padding:0 18px;color:#1a2d42}</style></head><body>${sheet}</body></html>`;
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${preset.title}.html`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("✓ 已导出可打印讲义 HTML 文件！");
    });
    registerCleanup(null);
  }

  // ---------- MODULE D: BACKUP TIME MACHINE ----------
  async function computeSha256(text) {
    try {
      if (window.crypto?.subtle) {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
      }
    } catch {}
    // Simple deterministic fallback hash for non-HTTPS contexts
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv-${(h >>> 0).toString(16).padStart(8, "0")}`;
  }

  function renderBackups(ctx) {
    const { state, esc } = ctx;
    const snaps = state.backups || [];
    const last = snaps[0];
    return `
      <div class="page-header">
        <div>
          <div class="demo-kicker">🛡 数据安全守护 · SHA-256 热快照</div>
          <h1 class="page-title">一键备份时光机</h1>
          <div class="page-sub">当前为浏览器会话内演示版：可真实创建带 SHA-256 校验的快照、体验回滚与导出 JSON；完整本地版直连 SQLite + macOS iCloud 云盘双轨存档</div>
        </div>
      </div>

      <div class="bk-stats">
        <div class="bk-stat-card">
          <div class="bk-stat-num">${state.questions.length} 题 · ${state.paperSets.length} 卷</div>
          <div class="bk-stat-desc">当前演示题库规模</div>
        </div>
        <div class="bk-stat-card">
          <div class="bk-stat-num">${snaps.length} 份</div>
          <div class="bk-stat-desc">时光轴历史快照</div>
        </div>
        <div class="bk-stat-card ok">
          <div class="bk-stat-num">iCloud 就绪</div>
          <div class="bk-stat-desc">本地版支持自动同步多设备</div>
        </div>
        <div class="bk-stat-card ${last ? "ok" : "warn"}">
          <div class="bk-stat-num">${last ? "已保护" : "待备份"}</div>
          <div class="bk-stat-desc">${last ? `最近：${esc(last.createdAt)}` : "建议先创建一份快照"}</div>
        </div>
      </div>

      <div class="bk-create-card">
        <div style="font-weight:700;font-size:13.5px;">创建新快照（自动写入真实 SHA-256 摘要）</div>
        <div class="bk-create-row">
          <input id="bk-note-inp" placeholder="备注（可选）：例如「高三函数专题整理完成」" />
          <button type="button" class="btn btn-primary" id="bk-create-local">💾 一键本地备份</button>
          <button type="button" class="btn btn-soft" id="bk-create-icloud">☁ 备份到 iCloud（演示）</button>
        </div>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <strong style="font-size:14px;">时光轴快照列表</strong>
          <span style="font-size:12px;color:var(--text-3);">每次还原前自动生成「还原前保护点」</span>
        </div>
        <div class="bk-timeline">
          ${snaps.map((s) => `
            <div class="bk-item">
              <div class="bk-item-main">
                <div class="bk-item-title">
                  <span>${esc(s.note)}</span>
                  <span class="bk-badge ${s.target === "icloud" ? "icloud" : s.target === "guard" ? "guard" : ""}">${s.target === "icloud" ? "iCloud" : s.target === "guard" ? "还原前保护点" : "本地快照"}</span>
                  ${s.verified ? `<span class="bk-badge verified">✓ 校验通过</span>` : ""}
                </div>
                <div class="bk-item-meta">${esc(s.createdAt)} · ${s.questions.length} 题 · 选题篮 ${s.basket.length} 题 · SHA-256: ${esc(s.hash.slice(0, 14))}…</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm" data-bk-verify="${s.id}">✓ 校验</button>
                <button type="button" class="btn btn-sm btn-soft" data-bk-restore="${s.id}">↺ 还原至此</button>
                <button type="button" class="btn btn-sm" data-bk-export="${s.id}">⬇ JSON</button>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  function mountBackups(ctx) {
    const { state, render, showToast } = ctx;
    async function makeSnapshot(target, noteText) {
      const payload = {
        questions: structuredClone(state.questions),
        paperSets: structuredClone(state.paperSets),
        basket: Array.from(state.basket),
      };
      const hash = await computeSha256(JSON.stringify(payload));
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
      const snap = {
        id: `snap-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        note: noteText || (target === "icloud" ? "iCloud 云盘手动快照" : target === "guard" ? "还原前自动保护点" : "本地工作台快照"),
        target,
        createdAt: `今天 ${timeStr}`,
        hash,
        verified: false,
        ...payload,
      };
      state.backups.unshift(snap);
      return snap;
    }

    document.getElementById("bk-create-local")?.addEventListener("click", async () => {
      const note = document.getElementById("bk-note-inp")?.value.trim();
      await makeSnapshot("local", note);
      showToast("✓ 已生成本地快照并记录 SHA-256 摘要！");
      render({ animate: false });
    });
    document.getElementById("bk-create-icloud")?.addEventListener("click", async () => {
      const note = document.getElementById("bk-note-inp")?.value.trim();
      await makeSnapshot("icloud", note);
      showToast("☁ 已创建 iCloud 云盘同步快照（演示）！");
      render({ animate: false });
    });
    document.querySelectorAll("[data-bk-verify]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const snap = state.backups.find((x) => x.id === btn.dataset.bkVerify);
        if (!snap) return;
        const recomputed = await computeSha256(JSON.stringify({ questions: snap.questions, paperSets: snap.paperSets, basket: snap.basket }));
        snap.verified = recomputed === snap.hash;
        showToast(snap.verified ? "✓ SHA-256 完整性校验通过，快照未损坏！" : "⚠ 校验不一致");
        render({ animate: false });
      })
    );
    document.querySelectorAll("[data-bk-restore]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const snap = state.backups.find((x) => x.id === btn.dataset.bkRestore);
        if (!snap) return;
        await makeSnapshot("guard", `还原到「${snap.note}」前的保护点`);
        state.questions = structuredClone(snap.questions);
        state.paperSets = structuredClone(snap.paperSets);
        state.basket = new Set(snap.basket);
        showToast(`↺ 已还原至「${snap.note}」，并自动保留了还原前保护点！`);
        render({ animate: false });
      })
    );
    document.querySelectorAll("[data-bk-export]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const snap = state.backups.find((x) => x.id === btn.dataset.bkExport);
        if (!snap) return;
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `jianti-backup-${snap.id}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast("⬇ 已导出快照 JSON 文件！");
      })
    );
    registerCleanup(null);
  }

  // ---------- MODULE E: ⌘K COMMAND PALETTE ----------
  function initCommandPalette(ctx) {
    const backdrop = document.getElementById("cmd-backdrop");
    const input = document.getElementById("cmd-input");
    const listEl = document.getElementById("cmd-list");
    if (!backdrop || !input || !listEl) return;

    const commands = [
      { group: "页面跳转", icon: "🏠", label: "工作台", sub: "按套导入", action: () => { ctx.state.view = "workbench"; ctx.render(); } },
      { group: "页面跳转", icon: "📚", label: "我的题库", sub: "筛选与变式", action: () => { ctx.state.view = "bank"; ctx.render(); } },
      { group: "页面跳转", icon: "📸", label: "AI 手写解题批改与步骤诊断", sub: "逐行步骤分 + 配题", action: () => { ctx.state.view = "grading"; ctx.render(); } },
      { group: "页面跳转", icon: "📖", label: "翻书式新课目录讲义（初高中 40 节）", sub: "五册+六篇全目录", action: () => { ctx.state.view = "lessons"; ctx.render(); } },
      { group: "页面跳转", icon: "✒️", label: "AI 原创命题工坊", sub: "盲解 + Python 验算", action: () => { ctx.state.view = "studio"; ctx.render(); } },
      { group: "页面跳转", icon: "✨", label: "知识星图", sub: "星域联动", action: () => { ctx.state.view = "starmap"; ctx.render(); } },
      { group: "页面跳转", icon: "🪄", label: "微专题讲义工厂", sub: "学案/讲义/PPT", action: () => { ctx.state.view = "factory"; ctx.render(); } },
      { group: "页面跳转", icon: "🧭", label: "动态数学画板 2.0", sub: "5 大模型", action: () => { ctx.state.view = "mathlab"; ctx.render(); } },
      { group: "页面跳转", icon: "📝", label: "智能组卷 & 8+3+3+5 命题大师", sub: "A4 + 难度曲线", action: () => { ctx.state.view = "builder"; ctx.render(); } },
      { group: "页面跳转", icon: "🗂", label: "试卷库", sub: "归档管理", action: () => { ctx.state.view = "papers"; ctx.render(); } },
      { group: "页面跳转", icon: "🛡", label: "一键备份时光机", sub: "SHA-256 快照", action: () => { ctx.state.view = "backups"; ctx.render(); } },
      { group: "双风格切换", icon: "✨", label: "切换为「炫彩风格」", sub: "UI 2.0 Vivid", action: () => ctx.setVisualStyle?.("vivid") },
      { group: "双风格切换", icon: "—", label: "切换为「简约风格」", sub: "UI 2.0 Minimal", action: () => ctx.setVisualStyle?.("minimal") },
      { group: "画板直达", icon: "⭕", label: "打开「隐圆 / 阿氏圆」", sub: "画板 2.0", action: () => { ctx.state.mathLabModule = "hidden_circle"; ctx.state.view = "mathlab"; ctx.render(); } },
      { group: "画板直达", icon: "🧊", label: "打开「3D 外接球与截面」", sub: "画板 2.0", action: () => { ctx.state.mathLabModule = "solid3d"; ctx.state.view = "mathlab"; ctx.render(); } },
      { group: "画板直达", icon: "📊", label: "打开「正态分布」", sub: "画板 2.0", action: () => { ctx.state.mathLabModule = "normal"; ctx.state.view = "mathlab"; ctx.render(); } },
      { group: "外观切换", icon: "☀", label: "切换为清透淡蓝主题", sub: "Light", action: () => ctx.setTheme("light") },
      { group: "外观切换", icon: "📖", label: "切换为护眼主题", sub: "Eyecare", action: () => ctx.setTheme("eyecare") },
      { group: "外观切换", icon: "🌙", label: "切换为深色夜间主题", sub: "Dark", action: () => ctx.setTheme("dark") },
    ];

    let selIdx = 0;
    let filtered = commands;

    function paint() {
      const q = input.value.trim().toLowerCase();
      filtered = q ? commands.filter((c) => `${c.group} ${c.label} ${c.sub}`.toLowerCase().includes(q)) : commands;
      selIdx = Math.max(0, Math.min(Math.max(0, filtered.length - 1), selIdx));
      if (!filtered.length) {
        listEl.innerHTML = `<div class="cmd-empty">没有找到匹配「${ctx.esc(q)}」的操作</div>`;
        return;
      }
      let lastGroup = "";
      listEl.innerHTML = filtered.map((c, idx) => {
        const hdr = c.group !== lastGroup ? `<div class="cmd-group-label">${ctx.esc(c.group)}</div>` : "";
        lastGroup = c.group;
        return `${hdr}<button type="button" class="cmd-item ${idx === selIdx ? "selected" : ""}" data-cmd-idx="${idx}">
          <span class="cmd-item-left"><span>${c.icon}</span><span>${ctx.esc(c.label)}</span></span>
          <span class="cmd-item-sub">${ctx.esc(c.sub)}</span>
        </button>`;
      }).join("");
      listEl.querySelectorAll("[data-cmd-idx]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const item = filtered[Number(btn.dataset.cmdIdx)];
          close();
          item?.action();
        })
      );
    }

    function open() {
      backdrop.classList.add("open");
      input.value = "";
      selIdx = 0;
      paint();
      setTimeout(() => input.focus(), 10);
    }
    function close() { backdrop.classList.remove("open"); }

    document.getElementById("btn-open-cmd")?.addEventListener("click", open);
    document.getElementById("cmd-close")?.addEventListener("click", close);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    input.addEventListener("input", () => { selIdx = 0; paint(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); selIdx = Math.min(filtered.length - 1, selIdx + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); selIdx = Math.max(0, selIdx - 1); paint(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const item = filtered[selIdx];
        close();
        item?.action();
      } else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (backdrop.classList.contains("open")) close();
        else open();
      }
    });
  }

  // ---------- MODULE F: PRESENTER LASER POINTER ----------
  function initPresenterLaser() {
    const canvas = document.getElementById("present-laser-canvas");
    const overlay = document.getElementById("present-overlay");
    const btn = document.getElementById("btn-present-laser");
    if (!canvas || !overlay || !btn) return;
    let active = false;
    let trail = [];
    let rafId = 0;
    let pointer = null;

    function loop() {
      const { ctx: c, width, height } = syncCanvasDpr(canvas);
      c.clearRect(0, 0, width, height);
      const now = performance.now();
      trail = trail.filter((pt) => now - pt.t < 750);
      if (trail.length > 1) {
        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1], p1 = trail[i];
          const life = 1 - (now - p1.t) / 750;
          c.save();
          c.strokeStyle = `rgba(255, 66, 92, ${(life * 0.85).toFixed(3)})`;
          c.lineWidth = 2 + life * 4.5;
          c.lineCap = "round";
          c.shadowColor = "rgba(255, 46, 78, 0.8)";
          c.shadowBlur = 10;
          c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.stroke();
          c.restore();
        }
      }
      if (active && pointer) {
        c.save();
        c.fillStyle = "#ff2e4d";
        c.shadowColor = "#ff2e4d";
        c.shadowBlur = 14;
        c.beginPath(); c.arc(pointer.x, pointer.y, 5.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#ffffff";
        c.beginPath(); c.arc(pointer.x, pointer.y, 2.2, 0, Math.PI * 2); c.fill();
        c.restore();
      }
      if (active || trail.length > 0) rafId = window.requestAnimationFrame(loop);
      else rafId = 0;
    }

    function ensureLoop() { if (!rafId) rafId = window.requestAnimationFrame(loop); }

    btn.addEventListener("click", () => {
      active = !active;
      overlay.classList.toggle("laser-active", active);
      btn.classList.toggle("btn-primary", active);
      btn.textContent = active ? "🔴 激光笔开" : "🔴 激光笔";
      if (!active) { pointer = null; }
      ensureLoop();
    });
    overlay.addEventListener("pointermove", (e) => {
      if (!active) return;
      pointer = { x: e.clientX, y: e.clientY };
      trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      ensureLoop();
    });
    document.getElementById("btn-present-close")?.addEventListener("click", () => {
      active = false; pointer = null; trail = [];
      overlay.classList.remove("laser-active");
      btn.classList.remove("btn-primary");
      btn.textContent = "🔴 激光笔";
    });
  }

  function inferMathLabFromQuestion(q) {
    if (!q) return "function";
    if (q.knowledge === "立体几何") return "solid3d";
    if (q.knowledge === "圆锥曲线") return "conic";
    if (q.knowledge === "概率与统计") return "normal";
    if (q.knowledge === "平面向量") return "hidden_circle";
    return "function";
  }

  window.DemoFeatures = {
    cleanupActiveView,
    renderStarMap,
    mountStarMap,
    renderMathLab,
    mountMathLab,
    renderFactory,
    mountFactory,
    renderBackups,
    mountBackups,
    initCommandPalette,
    initPresenterLaser,
    inferMathLabFromQuestion,
    computeSha256,
  };
})();
