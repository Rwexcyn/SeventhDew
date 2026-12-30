"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { MotionMode } from "../lib/motion-fx";
import type { VisualStyle } from "../lib/visual-style";

type Appearance = "light" | "paper" | "dark";

type Palette = {
  orbs: [number, number, number][];
  symbol: [number, number, number];
  symbolAlpha: [number, number];
  poly: [number, number, number];
  polyAlpha: number;
  line: [number, number, number];
  connectLines: boolean;
  shootingStar: boolean;
  ripple: [number, number, number];
  burst: string[];
  easter: string[];
  orbAlphaScale: number;
  trail: [number, number, number];
};

const PALETTES: Record<Appearance, Palette> = {
  light: {
    orbs: [
      [80, 168, 244],
      [130, 198, 252],
      [182, 224, 255],
    ],
    symbol: [75, 155, 224],
    symbolAlpha: [0.06, 0.12],
    poly: [75, 155, 224],
    polyAlpha: 0.13,
    line: [91, 174, 242],
    connectLines: false,
    shootingStar: false,
    ripple: [75, 155, 224],
    burst: ["#4b9be0", "#7ec4ff", "#16a078", "#f6cf6f"],
    easter: ["#4b9be0", "#89ccff", "#e6f5ff", "#f7d377"],
    orbAlphaScale: 1.05,
    trail: [91, 174, 242],
  },
  paper: {
    orbs: [
      [194, 158, 108],
      [126, 176, 154],
      [218, 194, 150],
    ],
    symbol: [132, 106, 70],
    symbolAlpha: [0.06, 0.11],
    poly: [148, 118, 78],
    polyAlpha: 0.11,
    line: [148, 118, 78],
    connectLines: false,
    shootingStar: false,
    ripple: [142, 116, 78],
    burst: ["#c89b54", "#4fa483", "#5aa9ec", "#f2cb68"],
    easter: ["#d6a45b", "#6fb79c", "#fff3d6", "#f7d377"],
    orbAlphaScale: 0.9,
    trail: [168, 134, 88],
  },
  dark: {
    orbs: [
      [96, 179, 247],
      [142, 203, 255],
      [196, 228, 255],
    ],
    symbol: [120, 190, 250],
    symbolAlpha: [0.09, 0.16],
    poly: [116, 188, 248],
    polyAlpha: 0.16,
    line: [120, 188, 248],
    connectLines: true,
    shootingStar: true,
    ripple: [132, 204, 255],
    burst: ["#63b7ff", "#9cd4ff", "#44d4a6", "#ffd97d"],
    easter: ["#6bc1ff", "#a4d8ff", "#e8f6ff", "#ffe08a"],
    orbAlphaScale: 1.35,
    trail: [128, 202, 255],
  },
};

const MATH_GLYPHS = ["∫", "∑", "π", "Δ", "∞", "θ", "√", "∂", "φ", "λ"];
const EASTER_GLYPHS = ["∫", "π", "∞", "Δ", "θ", "✦"];

type Vec3 = [number, number, number];
type Edge = [number, number];

const OCTAHEDRON_VERTS: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const OCTAHEDRON_EDGES: Edge[] = [
  [0, 2], [0, 3], [0, 4], [0, 5],
  [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 4], [4, 3], [3, 5], [5, 2],
];

const TETRAHEDRON_VERTS: Vec3[] = [
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
].map(([x, y, z]) => {
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len] as Vec3;
});
const TETRAHEDRON_EDGES: Edge[] = [
  [0, 1], [0, 2], [0, 3],
  [1, 2], [2, 3], [3, 1],
];

type AmbientOrb = {
  x: number;
  y: number;
  baseVx: number;
  baseVy: number;
  vx: number;
  vy: number;
  r: number;
  colorIdx: number;
  alpha: number;
  phase: number;
  swayAmp: number;
  swayFreq: number;
};

type AmbientGlyph = {
  char: string;
  x: number;
  y: number;
  size: number;
  font: string;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  alphaT: number;
  phase: number;
};

type Polyhedron = {
  kind: "octa" | "tetra";
  fx: number;
  fy: number;
  size: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  bobPhase: number;
};

type ShootingStar = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
};

type Ripple = {
  x: number;
  y: number;
  r: number;
  maxR: number;
  start: number;
  duration: number;
  alpha: number;
  lineWidth: number;
  iridescent?: boolean;
};

type Droplet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  sparkle: boolean;
  angle: number;
};

type EasterParticle = {
  angle: number;
  layer: 0 | 1;
  tx: number;
  ty: number;
  x: number;
  y: number;
  spiralDir: number;
  spiralRadius: number;
  size: number;
  color: string;
  phase: number;
  sparkle: boolean;
  driftX: number;
  driftY: number;
};

function rgba(rgb: [number, number, number], a: number) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = color;
  ctx.beginPath();
  const inner = size * 0.26;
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

function projectPointInto(
  v: Vec3,
  rx: number,
  ry: number,
  rz: number,
  cx: number,
  cy: number,
  scale: number,
  out: [number, number],
) {
  const [x0, y0, z0] = v;
  const cy1 = Math.cos(ry), sy1 = Math.sin(ry);
  const x1 = x0 * cy1 + z0 * sy1;
  const z1 = -x0 * sy1 + z0 * cy1;
  const cx1 = Math.cos(rx), sx1 = Math.sin(rx);
  const y2 = y0 * cx1 - z1 * sx1;
  const z2 = y0 * sx1 + z1 * cx1;
  const cz1 = Math.cos(rz), sz1 = Math.sin(rz);
  const x3 = x1 * cz1 - y2 * sz1;
  const y3 = x1 * sz1 + y2 * cz1;
  const persp = 3.2 / (3.2 - z2 * 0.55);
  out[0] = cx + x3 * scale * persp;
  out[1] = cy + y3 * scale * persp;
}

function popTargetBadge(el: Element | null) {
  if (!el) return;
  el.classList.remove("dew-badge-pop");
  void (el as HTMLElement).offsetWidth;
  el.classList.add("dew-badge-pop");
  window.setTimeout(() => el.classList.remove("dew-badge-pop"), 440);
}

const subscribeNoop = () => () => {};

export function SeventhDewCanvas({
  appearance,
  motionMode,
  visualStyle = "vivid",
}: {
  appearance: Appearance;
  motionMode: MotionMode;
  visualStyle?: VisualStyle;
}) {
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const ambientRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<HTMLCanvasElement | null>(null);
  const appearanceRef = useRef<Appearance>(appearance);
  const motionRef = useRef<MotionMode>(motionMode);
  const visualStyleRef = useRef<VisualStyle>(visualStyle);

  useEffect(() => {
    appearanceRef.current = appearance;
  }, [appearance]);

  useEffect(() => {
    motionRef.current = motionMode;
  }, [motionMode]);

  useEffect(() => {
    visualStyleRef.current = visualStyle;
  }, [visualStyle]);

  // 1. Ambient Canvas (dew orbs + 3D wireframe polyhedra + math glyphs + dark constellations & shooting stars)
  useEffect(() => {
    if (!mounted || motionMode !== "full" || visualStyle !== "vivid") return;
    const canvas = ambientRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let rafId = 0;
    let lastTime = 0;
    let resizeTimer = 0;
    let paused = document.hidden;
    let presenterOpen =
      document.documentElement.dataset.presenter === "open" ||
      Boolean(document.querySelector(".presenter-overlay"));
    let nextStarAt = performance.now() + 5500 + Math.random() * 5500;
    let shootingStar: ShootingStar | null = null;
    const pointer = { x: -9999, y: -9999, active: false };
    let cachedSpriteTheme = "";
    let orbSprites: HTMLCanvasElement[] = [];
    // Pre-allocated projected vertex buffer (max 6 verts for octahedron) to avoid per-frame allocations
    const projectedVerts: Array<[number, number]> = Array.from({ length: 6 }, () => [0, 0]);
    const AMBIENT_FRAME_INTERVAL_MS = 32; // ~30fps: indistinguishable for slow background drift, 50-75% less GPU/CPU on 60-120Hz displays

    const ensureOrbSprites = (themeKey: string, pal: typeof PALETTES.light) => {
      if (cachedSpriteTheme === themeKey && orbSprites.length === pal.orbs.length) return orbSprites;
      cachedSpriteTheme = themeKey;
      const size = 64;
      const half = size / 2;
      const r = 28;
      orbSprites = pal.orbs.map((rgb) => {
        const off = document.createElement("canvas");
        off.width = size;
        off.height = size;
        const octx = off.getContext("2d");
        if (!octx) return off;
        const grad = octx.createRadialGradient(
          half - r * 0.28,
          half - r * 0.28,
          r * 0.08,
          half,
          half,
          r,
        );
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.46, rgba(rgb, 0.72));
        grad.addColorStop(1, rgba(rgb, 0));
        octx.fillStyle = grad;
        octx.beginPath();
        octx.arc(half, half, r, 0, Math.PI * 2);
        octx.fill();
        octx.strokeStyle = rgba(rgb, 0.34);
        octx.lineWidth = 1.4;
        octx.beginPath();
        octx.arc(half, half, r * 0.84, Math.PI * 0.12, Math.PI * 0.78);
        octx.stroke();
        octx.fillStyle = "rgba(255,255,255,0.6)";
        octx.beginPath();
        octx.arc(half - r * 0.28, half - r * 0.28, r * 0.19, 0, Math.PI * 2);
        octx.fill();
        return off;
      });
      return orbSprites;
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const onResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        resize();
      }, 100);
    };
    resize();

    const orbs: AmbientOrb[] = Array.from({ length: 20 }, () => {
      const r = 4 + Math.random() * 11;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        baseVx: (Math.random() - 0.5) * 0.2,
        baseVy: -(0.16 + Math.random() * 0.3),
        vx: 0,
        vy: 0,
        r,
        colorIdx: Math.floor(Math.random() * 3),
        alpha: 0.14 + Math.random() * 0.19,
        phase: Math.random() * Math.PI * 2,
        swayAmp: 0.16 + Math.random() * 0.26,
        swayFreq: 0.55 + Math.random() * 0.8,
      };
    });

    const glyphs: AmbientGlyph[] = Array.from({ length: 10 }, () => {
      const size = 14 + Math.random() * 14;
      return {
        char: MATH_GLYPHS[Math.floor(Math.random() * MATH_GLYPHS.length)],
        x: Math.random() * width,
        y: Math.random() * height,
        size,
        font: `600 ${size.toFixed(1)}px "Cambria Math", "Times New Roman", serif`,
        vx: (Math.random() - 0.5) * 0.11,
        vy: -(0.09 + Math.random() * 0.15),
        angle: (Math.random() - 0.5) * 0.65,
        spin: (Math.random() - 0.5) * 0.0038,
        alphaT: Math.random(),
        phase: Math.random() * Math.PI * 2,
      };
    });

    const polyhedra: Polyhedron[] = [
      { kind: "octa", fx: 0.9, fy: 0.16, size: 42, rx: 0.4, ry: 0.2, rz: 0.1, sx: 0.0032, sy: 0.0052, sz: 0.0014, bobPhase: 0.3 },
      { kind: "tetra", fx: 0.86, fy: 0.84, size: 38, rx: 0.9, ry: 0.6, rz: 0.3, sx: 0.0028, sy: -0.0046, sz: 0.0018, bobPhase: 1.9 },
      { kind: "tetra", fx: 0.24, fy: 0.14, size: 32, rx: 0.2, ry: 1.2, rz: 0.5, sx: -0.0034, sy: 0.0042, sz: 0.0012, bobPhase: 3.1 },
      { kind: "octa", fx: 0.28, fy: 0.88, size: 34, rx: 1.1, ry: 0.3, rz: 0.7, sx: 0.0024, sy: 0.0048, sz: -0.0015, bobPhase: 4.5 },
    ];

    const tick = (now: number) => {
      if (paused || presenterOpen) {
        if (presenterOpen) ctx.clearRect(0, 0, width, height);
        rafId = 0;
        return;
      }
      if (lastTime && now - lastTime < AMBIENT_FRAME_INTERVAL_MS) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = lastTime ? Math.min(64, now - lastTime) : 33.3;
      const dtFactor = dt / 16.67;
      lastTime = now;

      const tSec = now * 0.001;
      const themeKey = appearanceRef.current;
      const pal = PALETTES[themeKey] ?? PALETTES.light;
      const sprites = ensureOrbSprites(themeKey, pal);
      ctx.clearRect(0, 0, width, height);

      // A. Slowly rotating 3D wireframe polyhedra
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.poly, pal.polyAlpha);
      for (const poly of polyhedra) {
        poly.rx += poly.sx * dtFactor;
        poly.ry += poly.sy * dtFactor;
        poly.rz += poly.sz * dtFactor;
        const cx = poly.fx * width;
        const cy = poly.fy * height + Math.sin(tSec * 0.65 + poly.bobPhase) * 9;
        const verts = poly.kind === "octa" ? OCTAHEDRON_VERTS : TETRAHEDRON_VERTS;
        const edges = poly.kind === "octa" ? OCTAHEDRON_EDGES : TETRAHEDRON_EDGES;
        for (let i = 0; i < verts.length; i++) {
          projectPointInto(verts[i], poly.rx, poly.ry, poly.rz, cx, cy, poly.size, projectedVerts[i]);
        }
        ctx.beginPath();
        for (const [a, b] of edges) {
          ctx.moveTo(projectedVerts[a][0], projectedVerts[a][1]);
          ctx.lineTo(projectedVerts[b][0], projectedVerts[b][1]);
        }
        ctx.stroke();
      }

      // B. Refractive glass dew orbs
      for (const orb of orbs) {
        const sway = Math.sin(tSec * orb.swayFreq + orb.phase) * orb.swayAmp;
        if (pointer.active) {
          const dx = orb.x - pointer.x;
          const dy = orb.y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1 && d2 < 140 * 140) {
            const dist = Math.sqrt(d2);
            const force = (1 - dist / 140) * 0.25 * dtFactor;
            orb.vx += (dx / dist) * force;
            orb.vy += (dy / dist) * force;
          }
        }
        orb.vx *= Math.pow(0.94, dtFactor);
        orb.vy *= Math.pow(0.94, dtFactor);
        orb.x += (orb.baseVx + sway + orb.vx) * dtFactor;
        orb.y += (orb.baseVy + orb.vy) * dtFactor;
        if (orb.y < -orb.r - 12) {
          orb.y = height + orb.r + 10;
          orb.x = Math.random() * width;
        }
        if (orb.x < -orb.r - 16) orb.x = width + orb.r + 12;
        if (orb.x > width + orb.r + 16) orb.x = -orb.r - 12;

        const sprite = sprites[orb.colorIdx] ?? sprites[0];
        const alpha = Math.min(0.46, orb.alpha * pal.orbAlphaScale) * (0.92 + 0.08 * Math.sin(tSec * 1.6 + orb.phase));
        const drawR = orb.r * (32 / 28);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, orb.x - drawR, orb.y - drawR, drawR * 2, drawR * 2);
        ctx.restore();
      }

      // C. Dark mode constellations & gentle shooting star
      if (pal.connectLines) {
        const maxD = 120;
        const maxD2 = maxD * maxD;
        ctx.lineWidth = 0.75;
        for (let i = 0; i < orbs.length; i++) {
          const a = orbs[i];
          for (let j = i + 1; j < orbs.length; j++) {
            const b = orbs[j];
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < maxD2) {
              ctx.strokeStyle = rgba(pal.line, (1 - Math.sqrt(d2) / maxD) * 0.15);
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
          if (pointer.active) {
            const dx = a.x - pointer.x;
            const dy = a.y - pointer.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < 140 * 140) {
              ctx.strokeStyle = rgba(pal.line, (1 - Math.sqrt(d2) / 140) * 0.22);
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(pointer.x, pointer.y);
              ctx.stroke();
            }
          }
        }
      }

      if (pal.shootingStar) {
        if (!shootingStar && now >= nextStarAt) {
          shootingStar = {
            x: width * (0.18 + Math.random() * 0.55),
            y: height * (0.04 + Math.random() * 0.24),
            vx: 6.2 + Math.random() * 2.4,
            vy: 3.1 + Math.random() * 1.4,
            len: 95 + Math.random() * 45,
            life: 0,
            maxLife: 880,
          };
          nextStarAt = now + 9000 + Math.random() * 5000;
        }
        if (shootingStar) {
          shootingStar.life += dt;
          shootingStar.x += shootingStar.vx * dtFactor;
          shootingStar.y += shootingStar.vy * dtFactor;
          const p = shootingStar.life / shootingStar.maxLife;
          if (p >= 1) {
            shootingStar = null;
          } else {
            const fade = Math.sin(p * Math.PI);
            const norm = Math.hypot(shootingStar.vx, shootingStar.vy) || 1;
            const tx = shootingStar.x - (shootingStar.vx / norm) * shootingStar.len;
            const ty = shootingStar.y - (shootingStar.vy / norm) * shootingStar.len;
            const sg = ctx.createLinearGradient(tx, ty, shootingStar.x, shootingStar.y);
            sg.addColorStop(0, "rgba(160, 218, 255, 0)");
            sg.addColorStop(1, `rgba(220, 242, 255, ${(fade * 0.65).toFixed(3)})`);
            ctx.strokeStyle = sg;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(shootingStar.x, shootingStar.y);
            ctx.stroke();
          }
        }
      }

      // D. Floating math glyphs
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const g of glyphs) {
        g.y += g.vy * dtFactor;
        g.x += (g.vx + Math.sin(tSec * 0.45 + g.phase) * 0.13) * dtFactor;
        g.angle += g.spin * dtFactor;
        if (g.y < -30) {
          g.y = height + 24;
          g.x = Math.random() * width;
        }
        const a = pal.symbolAlpha[0] + g.alphaT * (pal.symbolAlpha[1] - pal.symbolAlpha[0]);
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.angle);
        ctx.font = g.font;
        ctx.fillStyle = rgba(pal.symbol, a);
        ctx.fillText(g.char, 0, 0);
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };
    const ensureRunning = () => {
      if (!paused && !presenterOpen && !rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };
    const onVisibility = () => {
      paused = document.hidden;
      ensureRunning();
    };
    const syncPresenter = (nextOpen: boolean) => {
      if (nextOpen !== presenterOpen) {
        presenterOpen = nextOpen;
        if (presenterOpen) {
          ctx.clearRect(0, 0, width, height);
        } else {
          ensureRunning();
        }
      }
    };
    const onPresenterEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean }>).detail;
      syncPresenter(Boolean(detail?.open));
    };
    const rootObserver = new MutationObserver(() => {
      syncPresenter(document.documentElement.dataset.presenter === "open");
    });
    rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-presenter"] });

    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    window.addEventListener("qimo:presenter-change", onPresenterEvent);
    document.addEventListener("visibilitychange", onVisibility);

    ensureRunning();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      rootObserver.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("qimo:presenter-change", onPresenterEvent);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [mounted, motionMode, visualStyle]);

  // 2. On-demand Interactive Overlay FX Canvas (ripples, pointer trail, celebration, 4-phase SeventhDew Easter egg, fly-to-basket)
  useEffect(() => {
    if (!mounted) return;
    const canvas = fxRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = 0;
    let lastTime = 0;
    let lastTrailAt = 0;
    let fxResizeTimer = 0;

    const ripples: Ripple[] = [];
    const droplets: Droplet[] = [];
    let easterParticles: EasterParticle[] = [];
    let easterStart = 0;
    let easterCenter = { x: width * 0.5, y: height * 0.48 };
    let easterShockwaveFired = false;
    let easterRevealSignature = false;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const onFxResize = () => {
      if (fxResizeTimer) window.clearTimeout(fxResizeTimer);
      fxResizeTimer = window.setTimeout(() => {
        fxResizeTimer = 0;
        resize();
      }, 100);
    };
    resize();

    const spawnRipple = (x: number, y: number, scale = 1, iridescent = false) => {
      const now = performance.now();
      ripples.push(
        { x, y, r: 4 * scale, maxR: 54 * scale, start: now, duration: 600, alpha: 0.42, lineWidth: 1.8, iridescent },
        { x, y, r: 2 * scale, maxR: 88 * scale, start: now + 80, duration: 740, alpha: 0.25, lineWidth: 1.2, iridescent }
      );
      ensureLoop();
    };

    const spawnBurst = (x: number, y: number, count = 32) => {
      const pal = PALETTES[appearanceRef.current] ?? PALETTES.light;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 5;
        const sparkle = i % 3 === 0;
        droplets.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed - 1.8,
          gravity: sparkle ? 0.045 : 0.085,
          drag: 0.96,
          size: sparkle ? 4.4 + Math.random() * 4.5 : 2.1 + Math.random() * 3.1,
          color: pal.burst[i % pal.burst.length],
          life: 0,
          maxLife: 680 + Math.random() * 460,
          sparkle,
          angle: Math.random() * Math.PI,
        });
      }
      spawnRipple(x, y, 1.35, true);
      ensureLoop();
    };

    const startEasterEgg = (reveal = false) => {
      const cx = width * 0.5;
      const cy = height * 0.48;
      const scale = Math.min(width, height) * 0.019;
      const pal = PALETTES[appearanceRef.current] ?? PALETTES.light;
      easterCenter = { x: cx, y: cy };
      easterStart = performance.now();
      easterShockwaveFired = false;
      easterRevealSignature = reveal;

      const next: EasterParticle[] = [];
      const total = 140;
      for (let i = 0; i < total; i++) {
        const layer: 0 | 1 = i < 92 ? 0 : 1;
        const localIdx = layer === 0 ? i : i - 92;
        const localTotal = layer === 0 ? 92 : 48;
        const t = (Math.PI * 2 * localIdx) / localTotal;
        const layerScale = layer === 0 ? scale : scale * 0.62;
        const tx = 16 * Math.pow(Math.sin(t), 3) * layerScale;
        const ty = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * layerScale;
        next.push({
          angle: i * 2.3999632, // golden angle spiral
          layer,
          tx,
          ty,
          x: cx,
          y: cy,
          spiralDir: layer === 0 ? 1 : -1,
          spiralRadius: (layer === 0 ? 160 : 95) + Math.random() * 90,
          size: layer === 0 ? 2.4 + Math.random() * 2.8 : 1.9 + Math.random() * 2.1,
          color: pal.easter[i % pal.easter.length],
          phase: Math.random() * Math.PI * 2,
          sparkle: i % 6 === 0,
          driftX: (Math.random() - 0.5) * 1.4,
          driftY: -(1.1 + Math.random() * 2.0),
        });
      }
      easterParticles = next;
      ensureLoop();
    };

    const tick = (now: number) => {
      const dt = lastTime ? Math.min(48, now - lastTime) : 16.7;
      const dtFactor = dt / 16.67;
      lastTime = now;
      const tSec = now * 0.001;
      const pal = PALETTES[appearanceRef.current] ?? PALETTES.light;

      ctx.clearRect(0, 0, width, height);

      // A. Water ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        const elapsed = now - rp.start;
        if (elapsed < 0) continue;
        if (elapsed >= rp.duration) {
          ripples.splice(i, 1);
          continue;
        }
        const p = elapsed / rp.duration;
        const ease = 1 - Math.pow(1 - p, 3);
        const r = rp.r + (rp.maxR - rp.r) * ease;
        const a = rp.alpha * (1 - p);
        if (rp.iridescent) {
          const rg = ctx.createLinearGradient(rp.x - r, rp.y - r, rp.x + r, rp.y + r);
          rg.addColorStop(0, `rgba(91, 174, 242, ${a.toFixed(3)})`);
          rg.addColorStop(0.5, `rgba(170, 232, 255, ${(a * 1.1).toFixed(3)})`);
          rg.addColorStop(1, `rgba(247, 211, 119, ${(a * 0.85).toFixed(3)})`);
          ctx.strokeStyle = rg;
        } else {
          ctx.strokeStyle = rgba(pal.ripple, a);
        }
        ctx.lineWidth = rp.lineWidth * (1 - p * 0.45);
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // B. Droplets, sparkles & cursor glint trail
      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i];
        d.life += dt;
        if (d.life >= d.maxLife) {
          droplets.splice(i, 1);
          continue;
        }
        d.vx *= Math.pow(d.drag, dtFactor);
        d.vy = d.vy * Math.pow(d.drag, dtFactor) + d.gravity * dtFactor;
        d.x += d.vx * dtFactor;
        d.y += d.vy * dtFactor;
        const a = Math.max(0, 1 - d.life / d.maxLife);
        if (d.sparkle) {
          drawFourPointStar(ctx, d.x, d.y, d.size, d.color, a, d.angle + d.life * 0.0045);
        } else {
          ctx.save();
          ctx.globalAlpha = a * 0.88;
          ctx.fillStyle = d.color;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // C. 4-phase Cinematic SeventhDew Easter Egg
      if (easterParticles.length > 0) {
        const elapsed = now - easterStart;
        const { x: cx, y: cy } = easterCenter;

        if (elapsed < 450) {
          // Phase 1: Falling radiant dewdrop with glowing comet tail
          const p = elapsed / 450;
          const easeIn = p * p;
          const startY = 32;
          const dy = startY + (cy - startY) * easeIn;
          const tailLen = 36 + p * 70;
          const tg = ctx.createLinearGradient(cx, dy - tailLen, cx, dy);
          tg.addColorStop(0, "rgba(137, 204, 255, 0)");
          tg.addColorStop(0.7, "rgba(91, 174, 242, 0.7)");
          tg.addColorStop(1, "rgba(255, 255, 255, 0.98)");
          ctx.strokeStyle = tg;
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx, dy - tailLen);
          ctx.lineTo(cx, dy);
          ctx.stroke();

          ctx.save();
          ctx.shadowBlur = 22;
          ctx.shadowColor = "#7ec8ff";
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(cx, dy, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          if (!easterShockwaveFired) {
            easterShockwaveFired = true;
            spawnRipple(cx, cy, 2.8, true);
            spawnBurst(cx, cy, 22);
          }

          const pulse = elapsed >= 1350 && elapsed < 3200
            ? 1 + 0.036 * Math.sin(((elapsed - 1350) / 1000) * Math.PI * 3.2)
            : 1;

          // Ambient soft glow halo behind the dual heart
          if (elapsed < 3800) {
            const haloAlpha = elapsed < 1350
              ? Math.min(0.22, ((elapsed - 450) / 900) * 0.22)
              : elapsed < 3200
              ? 0.22
              : Math.max(0, 0.22 * (1 - (elapsed - 3200) / 600));
            const hg = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.min(width, height) * 0.34);
            hg.addColorStop(0, `rgba(120, 198, 255, ${haloAlpha.toFixed(3)})`);
            hg.addColorStop(0.55, `rgba(247, 211, 119, ${(haloAlpha * 0.36).toFixed(3)})`);
            hg.addColorStop(1, "rgba(120, 198, 255, 0)");
            ctx.fillStyle = hg;
            ctx.beginPath();
            ctx.arc(cx, cy, Math.min(width, height) * 0.34, 0, Math.PI * 2);
            ctx.fill();
          }

          if (elapsed < 3200) {
            for (const pt of easterParticles) {
              let px = cx;
              let py = cy;
              let alpha = 1;
              if (elapsed < 1350) {
                const p = (elapsed - 450) / 900;
                const ease = 1 - Math.pow(1 - p, 3);
                const swirl = (1 - ease) * pt.spiralRadius * pt.spiralDir;
                const ang = pt.angle + (1 - ease) * 3.6 * pt.spiralDir;
                px = cx + pt.tx * ease + Math.cos(ang) * swirl * 0.45;
                py = cy + pt.ty * ease + Math.sin(ang) * swirl * 0.45;
                alpha = Math.min(1, p * 1.4);
              } else {
                const shimmer = Math.sin(tSec * 5 + pt.phase) * 1.9;
                px = cx + pt.tx * pulse + shimmer;
                py = cy + pt.ty * pulse + Math.cos(tSec * 4.3 + pt.phase) * 1.9;
                alpha = 0.78 + 0.22 * Math.sin(tSec * 7 + pt.phase);
              }
              pt.x = px;
              pt.y = py;

              if (pt.sparkle) {
                drawFourPointStar(ctx, px, py, pt.size * 1.9, pt.color, alpha, tSec * 1.2 + pt.phase);
              } else {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.shadowBlur = 12;
                ctx.shadowColor = pt.color;
                ctx.fillStyle = pt.color;
                ctx.beginPath();
                ctx.arc(px, py, pt.size, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }

            // Orbiting golden math glyphs during Phase 2 & 3
            const orbitRadius = Math.min(width, height) * 0.34;
            const orbitAlpha = elapsed < 1350
              ? Math.min(0.9, ((elapsed - 450) / 900) * 0.9)
              : elapsed < 2900
              ? 0.9
              : Math.max(0, 0.9 * (1 - (elapsed - 2900) / 300));
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            for (let k = 0; k < EASTER_GLYPHS.length; k++) {
              const ang = (Math.PI * 2 * k) / EASTER_GLYPHS.length + tSec * 0.85;
              const gx = cx + Math.cos(ang) * orbitRadius * 1.15;
              const gy = cy + Math.sin(ang) * orbitRadius * 0.72;
              ctx.save();
              ctx.globalAlpha = orbitAlpha;
              ctx.shadowBlur = 14;
              ctx.shadowColor = "#f7d377";
              ctx.fillStyle = "#f7d377";
              ctx.font = `700 20px "Cambria Math", "Times New Roman", serif`;
              ctx.fillText(EASTER_GLYPHS[k], gx, gy);
              ctx.restore();
            }

            // Hidden stardust signature: ONLY blooms on secret reveal (7th drop, 7th logo click, or typing "seventhdew")
            if (easterRevealSignature && elapsed >= 1150) {
              const sigAlpha = elapsed < 1650
                ? (elapsed - 1150) / 500
                : elapsed < 2850
                ? 1
                : Math.max(0, 1 - (elapsed - 2850) / 350);
              const sigScale = elapsed < 1650 ? 0.92 + 0.08 * ((elapsed - 1150) / 500) : 1;
              const isDark = appearanceRef.current === "dark";
              ctx.save();
              ctx.translate(cx, cy + 4);
              ctx.scale(sigScale, sigScale);
              ctx.globalAlpha = sigAlpha;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";

              ctx.shadowBlur = isDark ? 24 : 18;
              ctx.shadowColor = isDark ? "rgba(130, 204, 255, 0.95)" : "rgba(75, 155, 224, 0.65)";
              ctx.font = `italic 700 ${Math.round(Math.min(width, height) * 0.05)}px "Georgia", "Times New Roman", serif`;
              const tg = ctx.createLinearGradient(-110, -14, 110, 14);
              if (isDark) {
                tg.addColorStop(0, "#cdeaff");
                tg.addColorStop(0.5, "#ffffff");
                tg.addColorStop(1, "#ffe59c");
              } else {
                tg.addColorStop(0, "#246cb3");
                tg.addColorStop(0.5, "#4b9be0");
                tg.addColorStop(1, "#d99d2f");
              }
              ctx.fillStyle = tg;
              ctx.fillText("SeventhDew", 0, -6);

              ctx.shadowBlur = isDark ? 12 : 8;
              ctx.font = `600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
              ctx.fillStyle = isDark ? "rgba(232, 244, 255, 0.88)" : "rgba(38, 92, 148, 0.82)";
              ctx.fillText("· 第七滴露珠 ·", 0, 26);
              ctx.restore();
            }
          } else if (elapsed < 4800) {
            // Phase 4: Dissolve gently upward into rising morning dew
            const dp = (elapsed - 3200) / 1600;
            const alpha = Math.max(0, 1 - dp);
            for (const pt of easterParticles) {
              pt.x += pt.driftX * dtFactor;
              pt.y += pt.driftY * dtFactor;
              if (pt.sparkle) {
                drawFourPointStar(ctx, pt.x, pt.y, pt.size * 1.6, pt.color, alpha, tSec + pt.phase);
              } else {
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = pt.color;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, pt.size * (0.9 + dp * 0.35), 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }
          } else {
            easterParticles = [];
          }
        }
      }

      if (ripples.length === 0 && droplets.length === 0 && easterParticles.length === 0) {
        rafId = 0;
        lastTime = 0;
        ctx.clearRect(0, 0, width, height);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (rafId) return;
      lastTime = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (motionRef.current !== "full" || visualStyleRef.current !== "vivid") return;
      if (document.documentElement.dataset.presenter === "open") return;
      spawnRipple(e.clientX, e.clientY, 1, false);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (motionRef.current !== "full" || visualStyleRef.current !== "vivid") return;
      if (document.documentElement.dataset.presenter === "open") return;
      const now = performance.now();
      if (now - lastTrailAt < 45) return;
      lastTrailAt = now;
      const pal = PALETTES[appearanceRef.current] ?? PALETTES.light;
      droplets.push({
        x: e.clientX + (Math.random() - 0.5) * 6,
        y: e.clientY + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 0.35,
        vy: -(0.18 + Math.random() * 0.35),
        gravity: 0.01,
        drag: 0.96,
        size: 1.5 + Math.random() * 1.2,
        color: rgba(pal.trail, 0.55),
        life: 0,
        maxLife: 380,
        sparkle: false,
        angle: 0,
      });
      ensureLoop();
    };

    const onEaster = (e: Event) => {
      const detail = (e as CustomEvent<{ reveal?: boolean }>).detail ?? {};
      startEasterEgg(Boolean(detail.reveal));
    };

    const onCelebrate = (e: Event) => {
      if (motionRef.current === "off") return;
      const detail = (e as CustomEvent<{ x?: number; y?: number; count?: number }>).detail ?? {};
      spawnBurst(detail.x ?? width * 0.5, detail.y ?? height * 0.42, detail.count ?? 32);
    };

    const onFly = (e: Event) => {
      if (motionRef.current === "off") return;
      const detail = (e as CustomEvent<{
        fromRect: { left: number; top: number; width: number; height: number };
        primarySelector: string;
        fallbackSelector?: string;
      }>).detail;
      if (!detail?.fromRect) return;
      const targetEl =
        document.querySelector(detail.primarySelector) ??
        (detail.fallbackSelector ? document.querySelector(detail.fallbackSelector) : null);
      if (!targetEl) return;

      const toRect = targetEl.getBoundingClientRect();
      const sx = detail.fromRect.left + detail.fromRect.width / 2;
      const sy = detail.fromRect.top + detail.fromRect.height / 2;
      const ex = toRect.left + toRect.width / 2;
      const ey = toRect.top + toRect.height / 2;
      const cx = (sx + ex) / 2;
      const cy = Math.min(sy, ey) - Math.max(70, Math.abs(ex - sx) * 0.25);

      const dot = document.createElement("div");
      dot.className = "dew-fly-orb";
      dot.style.left = `${sx}px`;
      dot.style.top = `${sy}px`;
      document.body.appendChild(dot);

      const start = performance.now();
      const duration = 480;
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        const ease = 1 - Math.pow(1 - p, 2.2);
        const inv = 1 - ease;
        const x = inv * inv * sx + 2 * inv * ease * cx + ease * ease * ex;
        const y = inv * inv * sy + 2 * inv * ease * cy + ease * ease * ey;
        const scale = 1.05 - p * 0.35;
        dot.style.transform = `translate(${(x - sx).toFixed(1)}px, ${(y - sy).toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        if (p < 1) {
          window.requestAnimationFrame(step);
        } else {
          dot.remove();
          popTargetBadge(targetEl);
          spawnRipple(ex, ey, 0.9, true);
        }
      };
      window.requestAnimationFrame(step);
    };

    window.addEventListener("resize", onFxResize, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("seventhdew:easter", onEaster);
    window.addEventListener("seventhdew:celebrate", onCelebrate);
    window.addEventListener("seventhdew:fly", onFly);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (fxResizeTimer) window.clearTimeout(fxResizeTimer);
      window.removeEventListener("resize", onFxResize);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("seventhdew:easter", onEaster);
      window.removeEventListener("seventhdew:celebrate", onCelebrate);
      window.removeEventListener("seventhdew:fly", onFly);
    };
  }, [mounted]);

  if (!mounted) return null;

  return (
    <>
      {motionMode === "full" && visualStyle === "vivid" && (
        <div className="dew-aurora-layer" aria-hidden="true">
          <div className="dew-aurora-blob blob-a" />
          <div className="dew-aurora-blob blob-b" />
          <div className="dew-aurora-blob blob-c" />
        </div>
      )}
      {motionMode === "full" && visualStyle === "vivid" && (
        <canvas id="app-dew-canvas" ref={ambientRef} aria-hidden="true" />
      )}
      <canvas id="app-dew-fx-canvas" ref={fxRef} aria-hidden="true" />
    </>
  );
}
