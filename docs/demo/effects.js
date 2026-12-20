(() => {
  const STORAGE_KEY = "seventhdew_effects";
  const MATH_SYMBOLS = ["∫", "∑", "π", "Δ", "∞", "θ", "√", "∂", "∈", "∀", "λ", "φ"];

  const PALETTES = {
    light: {
      orbs: [
        [91, 174, 242],
        [139, 201, 250],
        [185, 225, 255],
      ],
      symbol: [75, 155, 224],
      symbolAlphaMin: 0.08,
      symbolAlphaMax: 0.14,
      ripple: [75, 155, 224],
      line: [91, 174, 242],
      connectLines: false,
      burst: ["#4b9be0", "#7ec4ff", "#16a078", "#f4c96b"],
      easter: ["#4b9be0", "#7cc6ff", "#b8e4ff", "#f6d27a"],
      orbAlphaScale: 1,
    },
    eyecare: {
      orbs: [
        [79, 164, 131],
        [126, 196, 167],
        [168, 217, 196],
      ],
      symbol: [63, 142, 196],
      symbolAlphaMin: 0.08,
      symbolAlphaMax: 0.13,
      ripple: [79, 164, 131],
      line: [79, 164, 131],
      connectLines: false,
      burst: ["#3f8ec4", "#4fa483", "#88d0b5", "#f0c869"],
      easter: ["#4fa483", "#7ec4a7", "#5aa9ec", "#f4d17c"],
      orbAlphaScale: 0.95,
    },
    dark: {
      orbs: [
        [96, 179, 247],
        [142, 203, 255],
        [196, 228, 255],
      ],
      symbol: [116, 184, 242],
      symbolAlphaMin: 0.1,
      symbolAlphaMax: 0.18,
      ripple: [120, 194, 255],
      line: [116, 184, 242],
      connectLines: true,
      burst: ["#5aa9ec", "#8ecbff", "#38c99a", "#f8d57e"],
      easter: ["#6bc1ff", "#9cd4ff", "#d4ecff", "#ffe08a"],
      orbAlphaScale: 1.25,
    },
  };

  function rgba(rgb, a) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`;
  }

  function readInitialEnabled() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "0" || saved === "false") return false;
      if (saved === "1" || saved === "true") return true;
    } catch {}
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return false;
    }
    return true;
  }

  const state = {
    theme: "light",
    enabled: readInitialEnabled(),
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    rafId: 0,
    lastTime: 0,
    paused: false,
    pointer: { x: -9999, y: -9999, active: false },
    orbs: [],
    symbols: [],
    ripples: [],
    droplets: [],
    easterParticles: [],
    easterStart: 0,
  };

  const canvas = document.getElementById("dew-canvas");
  const ctx = canvas ? canvas.getContext("2d") : null;

  function applyEnabledClass() {
    document.documentElement.classList.toggle("effects-off", !state.enabled);
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(state.width * state.dpr);
    canvas.height = Math.round(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function createOrb(randomY = true) {
    const radius = 3.5 + Math.random() * 10.5;
    return {
      x: Math.random() * state.width,
      y: randomY ? Math.random() * state.height : state.height + radius + 8,
      baseVx: (Math.random() - 0.5) * 0.22,
      baseVy: -(0.18 + Math.random() * 0.34),
      vx: 0,
      vy: 0,
      r: radius,
      colorIdx: Math.floor(Math.random() * 3),
      alpha: 0.14 + Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
      swayAmp: 0.18 + Math.random() * 0.28,
      swayFreq: 0.6 + Math.random() * 0.9,
    };
  }

  function createSymbol(randomY = true) {
    return {
      char: MATH_SYMBOLS[Math.floor(Math.random() * MATH_SYMBOLS.length)],
      x: Math.random() * state.width,
      y: randomY ? Math.random() * state.height : state.height + 28,
      size: 14 + Math.random() * 14,
      vy: -(0.1 + Math.random() * 0.18),
      vx: (Math.random() - 0.5) * 0.12,
      angle: (Math.random() - 0.5) * 0.7,
      spin: (Math.random() - 0.5) * 0.004,
      alphaFactor: Math.random(),
      phase: Math.random() * Math.PI * 2,
    };
  }

  function seedAmbient() {
    const isWide = state.width >= 960;
    const orbCount = isWide ? 22 : 16;
    const symCount = isWide ? 12 : 8;
    state.orbs = Array.from({ length: orbCount }, () => createOrb(true));
    state.symbols = Array.from({ length: symCount }, () => createSymbol(true));
  }

  function getPalette() {
    return PALETTES[state.theme] || PALETTES.light;
  }

  function triggerRipple(x, y) {
    if (!state.enabled || !ctx) return;
    const now = performance.now();
    state.ripples.push(
      { x, y, r: 4, maxR: 54, start: now, duration: 640, alpha: 0.42, lineWidth: 1.8 },
      { x, y, r: 2, maxR: 84, start: now + 90, duration: 760, alpha: 0.24, lineWidth: 1.2 }
    );
    const palette = getPalette();
    for (let i = 0; i < 5; i++) {
      const ang = (Math.PI * 2 * i) / 5 + (Math.random() - 0.5) * 0.6;
      const speed = 1.1 + Math.random() * 1.9;
      state.droplets.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 0.7,
        gravity: 0.06,
        drag: 0.96,
        size: 1.8 + Math.random() * 2.2,
        color: palette.burst[i % palette.burst.length],
        life: 0,
        maxLife: 420 + Math.random() * 260,
        sparkle: false,
      });
    }
    ensureLoop();
  }

  function triggerBurst(x, y, count = 26) {
    if (!state.enabled || !ctx) return;
    const palette = getPalette();
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 1.8 + Math.random() * 4.4;
      const sparkle = i % 3 === 0;
      state.droplets.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 1.6,
        gravity: sparkle ? 0.04 : 0.085,
        drag: 0.965,
        size: sparkle ? 4 + Math.random() * 4.2 : 2.2 + Math.random() * 3.1,
        color: palette.burst[i % palette.burst.length],
        life: 0,
        maxLife: 650 + Math.random() * 420,
        sparkle,
        angle: Math.random() * Math.PI,
      });
    }
    state.ripples.push({
      x,
      y,
      r: 6,
      maxR: 96,
      start: performance.now(),
      duration: 680,
      alpha: 0.38,
      lineWidth: 1.6,
    });
    ensureLoop();
  }

  function triggerSeventhDew(originX, originY) {
    if (!state.enabled || !ctx) return;
    const cx = state.width * 0.5;
    const cy = state.height * 0.48;
    const scale = Math.min(state.width, state.height) * 0.0175;
    const ox = typeof originX === "number" ? originX : cx;
    const oy = typeof originY === "number" ? originY : cy;
    const palette = getPalette();
    const count = 90;
    const now = performance.now();

    state.easterStart = now;
    state.easterParticles = [];
    for (let i = 0; i < count; i++) {
      const t = (Math.PI * 2 * i) / count;
      const tx = cx + 16 * Math.pow(Math.sin(t), 3) * scale;
      const ty = cy - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * scale;
      const scatterAngle = Math.random() * Math.PI * 2;
      const scatterDist = 18 + Math.random() * 72;
      state.easterParticles.push({
        sx: ox + Math.cos(scatterAngle) * scatterDist,
        sy: oy + Math.sin(scatterAngle) * scatterDist,
        x: ox,
        y: oy,
        tx,
        ty,
        driftX: (Math.random() - 0.5) * 1.4,
        driftY: -(0.9 + Math.random() * 1.8),
        size: 2.4 + Math.random() * 3.1,
        color: palette.easter[i % palette.easter.length],
        phase: Math.random() * Math.PI * 2,
        sparkle: i % 5 === 0,
        dissolveStart: 2700 + Math.random() * 320,
        maxLife: 4100 + Math.random() * 500,
      });
    }
    triggerRipple(cx, cy);
    ensureLoop();
  }

  function drawFourPointStar(x, y, size, color, alpha, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    const inner = size * 0.28;
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? size : inner;
      const a = (Math.PI / 4) * i;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawOrb(orb, palette, tSec) {
    const rgb = palette.orbs[orb.colorIdx] || palette.orbs[0];
    const alpha = Math.min(0.45, orb.alpha * palette.orbAlphaScale);
    const grad = ctx.createRadialGradient(
      orb.x - orb.r * 0.28,
      orb.y - orb.r * 0.28,
      orb.r * 0.08,
      orb.x,
      orb.y,
      orb.r
    );
    grad.addColorStop(0, `rgba(255, 255, 255, ${(alpha * 1.15).toFixed(3)})`);
    grad.addColorStop(0.42, rgba(rgb, alpha * 0.78));
    grad.addColorStop(1, rgba(rgb, 0));

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle specular crescent for larger morning dewdrops
    if (orb.r > 6.5) {
      const glint = 0.2 + 0.12 * Math.sin(tSec * 1.4 + orb.phase);
      ctx.fillStyle = `rgba(255, 255, 255, ${glint.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(orb.x - orb.r * 0.3, orb.y - orb.r * 0.3, orb.r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderFrame(now) {
    if (!ctx || !state.enabled || state.paused) {
      state.rafId = 0;
      return;
    }
    if (window.innerWidth !== state.width || window.innerHeight !== state.height) {
      resizeCanvas();
    }
    const dt = state.lastTime ? Math.min(48, now - state.lastTime) : 16.7;
    const dtFactor = dt / 16.67;
    state.lastTime = now;
    const tSec = now * 0.001;
    const palette = getPalette();

    ctx.clearRect(0, 0, state.width, state.height);

    // 1. Update & draw ambient dew orbs
    for (let i = 0; i < state.orbs.length; i++) {
      const orb = state.orbs[i];
      const sway = Math.sin(tSec * orb.swayFreq + orb.phase) * orb.swayAmp;

      if (state.pointer.active) {
        const dx = orb.x - state.pointer.x;
        const dy = orb.y - state.pointer.y;
        const distSq = dx * dx + dy * dy;
        if (distSq > 1 && distSq < 130 * 130) {
          const dist = Math.sqrt(distSq);
          const force = (1 - dist / 130) * 0.26 * dtFactor;
          orb.vx += (dx / dist) * force;
          orb.vy += (dy / dist) * force;
        }
      }

      orb.vx *= Math.pow(0.94, dtFactor);
      orb.vy *= Math.pow(0.94, dtFactor);
      orb.x += (orb.baseVx + sway + orb.vx) * dtFactor;
      orb.y += (orb.baseVy + orb.vy) * dtFactor;

      if (orb.y < -orb.r - 12) {
        orb.y = state.height + orb.r + 10;
        orb.x = Math.random() * state.width;
      }
      if (orb.x < -orb.r - 16) orb.x = state.width + orb.r + 12;
      if (orb.x > state.width + orb.r + 16) orb.x = -orb.r - 12;

      drawOrb(orb, palette, tSec);
    }

    // Dark theme starlight constellation lines
    if (palette.connectLines) {
      const maxDist = 110;
      const maxDistSq = maxDist * maxDist;
      ctx.lineWidth = 0.75;
      for (let i = 0; i < state.orbs.length; i++) {
        const a = state.orbs[i];
        for (let j = i + 1; j < state.orbs.length; j++) {
          const b = state.orbs[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDistSq) {
            const alpha = (1 - Math.sqrt(d2) / maxDist) * 0.14;
            ctx.strokeStyle = rgba(palette.line, alpha);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        if (state.pointer.active) {
          const dx = a.x - state.pointer.x;
          const dy = a.y - state.pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 130 * 130) {
            const alpha = (1 - Math.sqrt(d2) / 130) * 0.22;
            ctx.strokeStyle = rgba(palette.line, alpha);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(state.pointer.x, state.pointer.y);
            ctx.stroke();
          }
        }
      }
    }

    // 2. Floating math symbols
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < state.symbols.length; i++) {
      const sym = state.symbols[i];
      sym.y += sym.vy * dtFactor;
      sym.x += (sym.vx + Math.sin(tSec * 0.45 + sym.phase) * 0.14) * dtFactor;
      sym.angle += sym.spin * dtFactor;
      if (sym.y < -30) {
        sym.y = state.height + 24;
        sym.x = Math.random() * state.width;
      }
      const alpha =
        palette.symbolAlphaMin +
        sym.alphaFactor * (palette.symbolAlphaMax - palette.symbolAlphaMin);
      ctx.save();
      ctx.translate(sym.x, sym.y);
      ctx.rotate(sym.angle);
      ctx.font = `600 ${sym.size.toFixed(1)}px "Cambria Math", "Times New Roman", serif`;
      ctx.fillStyle = rgba(palette.symbol, alpha);
      ctx.fillText(sym.char, 0, 0);
      ctx.restore();
    }

    // 3. Click water ripples
    for (let i = state.ripples.length - 1; i >= 0; i--) {
      const rp = state.ripples[i];
      const elapsed = now - rp.start;
      if (elapsed < 0) continue;
      if (elapsed >= rp.duration) {
        state.ripples.splice(i, 1);
        continue;
      }
      const p = elapsed / rp.duration;
      const ease = 1 - Math.pow(1 - p, 3);
      const r = rp.r + (rp.maxR - rp.r) * ease;
      const a = rp.alpha * (1 - p);
      ctx.strokeStyle = rgba(palette.ripple, a);
      ctx.lineWidth = rp.lineWidth * (1 - p * 0.45);
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Micro-droplets & sparkles
    for (let i = state.droplets.length - 1; i >= 0; i--) {
      const d = state.droplets[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        state.droplets.splice(i, 1);
        continue;
      }
      d.vx *= Math.pow(d.drag, dtFactor);
      d.vy = d.vy * Math.pow(d.drag, dtFactor) + d.gravity * dtFactor;
      d.x += d.vx * dtFactor;
      d.y += d.vy * dtFactor;
      const a = Math.max(0, 1 - d.life / d.maxLife);
      if (d.sparkle) {
        drawFourPointStar(d.x, d.y, d.size, d.color, a, d.angle + d.life * 0.004);
      } else {
        ctx.save();
        ctx.globalAlpha = a * 0.9;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. SeventhDew signature particle curve Easter egg
    if (state.easterParticles.length > 0) {
      const elapsed = now - state.easterStart;
      for (let i = state.easterParticles.length - 1; i >= 0; i--) {
        const pt = state.easterParticles[i];
        if (elapsed >= pt.maxLife) {
          state.easterParticles.splice(i, 1);
          continue;
        }
        let alpha = 1;
        if (elapsed < 900) {
          const p = elapsed / 900;
          const ease = 1 - Math.pow(1 - p, 3);
          pt.x = pt.sx + (pt.tx - pt.sx) * ease;
          pt.y = pt.sy + (pt.ty - pt.sy) * ease;
          alpha = Math.min(1, p * 1.6);
        } else if (elapsed < pt.dissolveStart) {
          const shimmer = Math.sin(tSec * 5 + pt.phase);
          pt.x = pt.tx + shimmer * 1.8;
          pt.y = pt.ty + Math.cos(tSec * 4.2 + pt.phase) * 1.8;
          alpha = 0.78 + 0.22 * Math.sin(tSec * 6.5 + pt.phase);
        } else {
          const dp = (elapsed - pt.dissolveStart) / (pt.maxLife - pt.dissolveStart);
          pt.x += pt.driftX * dtFactor;
          pt.y += pt.driftY * dtFactor;
          alpha = Math.max(0, 1 - dp);
        }

        if (pt.sparkle) {
          drawFourPointStar(pt.x, pt.y, pt.size * 1.7, pt.color, alpha, tSec + pt.phase);
        } else {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.shadowBlur = 10;
          ctx.shadowColor = pt.color;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    state.rafId = requestAnimationFrame(renderFrame);
  }

  function ensureLoop() {
    if (!ctx || !state.enabled || state.paused || state.rafId) return;
    state.lastTime = 0;
    state.rafId = requestAnimationFrame(renderFrame);
  }

  function stopLoop() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    if (ctx) ctx.clearRect(0, 0, state.width, state.height);
  }

  function setTheme(theme) {
    state.theme = PALETTES[theme] ? theme : "light";
  }

  function setEnabled(next) {
    state.enabled = Boolean(next);
    try {
      localStorage.setItem(STORAGE_KEY, state.enabled ? "1" : "0");
    } catch {}
    applyEnabledClass();
    if (state.enabled) {
      resizeCanvas();
      if (state.orbs.length === 0) seedAmbient();
      ensureLoop();
    } else {
      state.ripples.length = 0;
      state.droplets.length = 0;
      state.easterParticles.length = 0;
      stopLoop();
    }
  }

  function isEnabled() {
    return state.enabled;
  }

  function popBadge(el) {
    if (!el) return;
    el.classList.remove("badge-pop");
    void el.offsetWidth;
    el.classList.add("badge-pop");
    setTimeout(() => el.classList.remove("badge-pop"), 420);
  }

  function flyToTarget(fromSource, toEl) {
    if (!toEl) return;
    if (!state.enabled) {
      return;
    }
    const fromRect =
      fromSource && typeof fromSource.getBoundingClientRect === "function"
        ? fromSource.getBoundingClientRect()
        : fromSource;
    const toRect = toEl.getBoundingClientRect();
    if (!fromRect || !toRect || (!fromRect.width && !fromRect.height)) {
      popBadge(toEl);
      return;
    }

    const sx = fromRect.left + fromRect.width / 2;
    const sy = fromRect.top + fromRect.height / 2;
    const ex = toRect.left + toRect.width / 2;
    const ey = toRect.top + toRect.height / 2;
    const cx = (sx + ex) / 2;
    const cy = Math.min(sy, ey) - Math.max(60, Math.abs(ex - sx) * 0.25);

    const dot = document.createElement("div");
    dot.className = "dew-fly-dot";
    dot.style.left = `${sx}px`;
    dot.style.top = `${sy}px`;
    document.body.appendChild(dot);

    const duration = 460;
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - p, 2.2);
      const inv = 1 - ease;
      const x = inv * inv * sx + 2 * inv * ease * cx + ease * ease * ex;
      const y = inv * inv * sy + 2 * inv * ease * cy + ease * ease * ey;
      const scale = 1 - p * 0.35;
      dot.style.transform = `translate(${(x - sx).toFixed(1)}px, ${(y - sy).toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
      dot.style.opacity = String((1 - p * 0.15).toFixed(2));
      if (p < 1) {
        requestAnimationFrame(step);
      } else {
        dot.remove();
        popBadge(toEl);
        const openBtn = document.getElementById("btn-open-basket");
        if (openBtn) popBadge(openBtn);
        triggerRipple(ex, ey);
      }
    }
    requestAnimationFrame(step);
  }

  function animateNumbers(rootEl) {
    if (!rootEl) return;
    const els = rootEl.querySelectorAll(".kpi-num[data-target]");
    els.forEach((el) => {
      const target = Number(el.dataset.target);
      if (!Number.isFinite(target)) return;
      if (!state.enabled || target === 0) {
        el.textContent = String(target);
        return;
      }
      const duration = 420;
      const start = performance.now();
      el.textContent = "0";
      function tick(now) {
        const p = Math.min(1, (now - start) / duration);
        const ease = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(target * ease));
        if (p < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  function attachCardSpotlights(rootEl) {
    if (!rootEl || rootEl.dataset.spotlightBound === "1") return;
    rootEl.dataset.spotlightBound = "1";
    let activeCard = null;
    rootEl.addEventListener("pointermove", (e) => {
      if (!state.enabled) return;
      const card = e.target.closest(".q-card, .kpi-card");
      if (!card) {
        if (activeCard) {
          activeCard.style.setProperty("--mx", "-999px");
          activeCard.style.setProperty("--my", "-999px");
          activeCard = null;
        }
        return;
      }
      if (activeCard && activeCard !== card) {
        activeCard.style.setProperty("--mx", "-999px");
        activeCard.style.setProperty("--my", "-999px");
      }
      activeCard = card;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
      card.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
    });
    rootEl.addEventListener("pointerleave", () => {
      if (activeCard) {
        activeCard.style.setProperty("--mx", "-999px");
        activeCard.style.setProperty("--my", "-999px");
        activeCard = null;
      }
    });
  }

  // Global listeners
  window.addEventListener("resize", () => {
    resizeCanvas();
  });

  window.addEventListener(
    "pointermove",
    (e) => {
      state.pointer.x = e.clientX;
      state.pointer.y = e.clientY;
      state.pointer.active = true;
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerleave",
    () => {
      state.pointer.active = false;
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (!state.enabled) return;
      triggerRipple(e.clientX, e.clientY);
    },
    { passive: true }
  );

  document.addEventListener("visibilitychange", () => {
    state.paused = document.hidden;
    if (state.paused) {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
    } else {
      ensureLoop();
    }
  });

  // Init
  applyEnabledClass();
  resizeCanvas();
  seedAmbient();
  ensureLoop();

  window.SeventhDewEffects = {
    setTheme,
    setEnabled,
    isEnabled,
    triggerRipple,
    triggerBurst,
    triggerSeventhDew,
    flyToTarget,
    animateNumbers,
    attachCardSpotlights,
  };
})();
