"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Compass,
  Move,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  TrendingUp,
  X,
} from "lucide-react";
import {
  buildSolid3D,
  conicPointAndMetrics,
  evaluateParamExpr,
  numericalDerivative,
  simpsonIntegral,
  sliceSolidByPlane,
  type ConicKind,
  type MathLabModule,
  type SolidKind,
  type Vec3,
} from "../lib/math-lab";
import { MathText } from "./MathText";

type Appearance = "light" | "paper" | "dark";

type ThemePalette = {
  bg: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  curves: [string, string, string];
  derivative: string;
  tangent: string;
  accent: string;
  fillSoft: string;
  sliceFill: string;
  sliceStroke: string;
  sphere: string;
  solidEdge: string;
  hiddenEdge: string;
  auxEdge: string;
};

const THEMES: Record<Appearance, ThemePalette> = {
  light: {
    bg: "#fcfdff",
    grid: "rgba(75, 155, 224, 0.11)",
    axis: "#34597d",
    text: "#18334e",
    muted: "#6b88a4",
    curves: ["#2878c4", "#15a078", "#d97724"],
    derivative: "#d64d68",
    tangent: "#e67e22",
    accent: "#4b9be0",
    fillSoft: "rgba(75, 155, 224, 0.18)",
    sliceFill: "rgba(75, 155, 224, 0.28)",
    sliceStroke: "#2476c4",
    sphere: "rgba(75, 155, 224, 0.34)",
    solidEdge: "#183c5e",
    hiddenEdge: "rgba(62, 108, 150, 0.45)",
    auxEdge: "#d97724",
  },
  paper: {
    bg: "#fdfaf3",
    grid: "rgba(150, 122, 82, 0.12)",
    axis: "#5d4b34",
    text: "#2f271d",
    muted: "#7e6e58",
    curves: ["#2f6fa5", "#2b8a6b", "#b85d2b"],
    derivative: "#c04b5e",
    tangent: "#c9751d",
    accent: "#3f82b5",
    fillSoft: "rgba(63, 130, 181, 0.16)",
    sliceFill: "rgba(63, 130, 181, 0.26)",
    sliceStroke: "#2d6a99",
    sphere: "rgba(140, 110, 72, 0.35)",
    solidEdge: "#3a2e1f",
    hiddenEdge: "rgba(110, 90, 64, 0.44)",
    auxEdge: "#c9751d",
  },
  dark: {
    bg: "#0d1520",
    grid: "rgba(116, 184, 242, 0.11)",
    axis: "#8db4d8",
    text: "#e6f1fc",
    muted: "#7d9bb8",
    curves: ["#5cb4ff", "#44d4a6", "#ffaa5a"],
    derivative: "#ff728a",
    tangent: "#ffba55",
    accent: "#6bc1ff",
    fillSoft: "rgba(92, 180, 255, 0.22)",
    sliceFill: "rgba(92, 180, 255, 0.3)",
    sliceStroke: "#79c8ff",
    sphere: "rgba(126, 200, 255, 0.32)",
    solidEdge: "#d7ebff",
    hiddenEdge: "rgba(140, 180, 218, 0.38)",
    auxEdge: "#ffbe5e",
  },
};

const FN_PRESETS: Array<{ id: string; label: string; exprs: [string, string, string]; a: number; b: number; c: number; x0: number }> = [
  { id: "trig", label: "三角变换", exprs: ["a*sin(b*x + c)", "", ""], a: 1.5, b: 1, c: 0, x0: 0.6 },
  { id: "exp_ln", label: "指对同构", exprs: ["exp(x)", "ln(x)", "x"], a: 1, b: 1, c: 0, x0: 0 },
  { id: "cubic", label: "三次极值", exprs: ["a*x^3 + b*x + c", "", ""], a: 0.4, b: -2, c: 0.5, x0: 1.2 },
  { id: "tick", label: "对勾函数", exprs: ["x + a/x", "x", ""], a: 1.5, b: 1, c: 0, x0: 1.5 },
];

const SOLID_LIST: Array<{ id: SolidKind; label: string }> = [
  { id: "cube", label: "正方体" },
  { id: "pyramid", label: "正四棱锥" },
  { id: "prism", label: "直三棱柱" },
  { id: "tetrahedron", label: "正四面体" },
  { id: "cone", label: "圆锥" },
];

function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  const clean = Math.abs(n) < 1e-6 ? 0 : n;
  return clean.toFixed(digits);
}

function project3D(
  v: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  scale: number
): { x: number; y: number; z: number } {
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = v[0] * cyaw - v[1] * syaw;
  const y1 = v[0] * syaw + v[1] * cyaw;
  const z1 = v[2];
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const depth = 5.4 / (5.4 - y2 * 0.72);
  return { x: cx + x1 * scale * depth, y: cy - z2 * scale * depth, z: y2 };
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  width = 2.4,
  headLen = 10
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - headLen * Math.cos(ang - 0.36), y1 - headLen * Math.sin(ang - 0.36));
  ctx.lineTo(x1 - headLen * Math.cos(ang + 0.36), y1 - headLen * Math.sin(ang + 0.36));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function MathLabBoard({
  compact = false,
  forcedTheme,
  initialModule = "function",
  initialSubPreset,
  onClose,
}: {
  compact?: boolean;
  forcedTheme?: "light" | "dark";
  initialModule?: MathLabModule;
  initialSubPreset?: string;
  onClose?: () => void;
}) {
  const [module, setModule] = useState<MathLabModule>(initialModule);
  const [appearance, setAppearance] = useState<Appearance>(forcedTheme ?? "light");

  // Module 1: Function & Tangent
  const [fnExprs, setFnExprs] = useState<[string, string, string]>(() => {
    const preset = FN_PRESETS.find((p) => p.id === initialSubPreset) ?? FN_PRESETS[0];
    return [...preset.exprs] as [string, string, string];
  });
  const [paramA, setParamA] = useState(() => FN_PRESETS.find((p) => p.id === initialSubPreset)?.a ?? 1.5);
  const [paramB, setParamB] = useState(() => FN_PRESETS.find((p) => p.id === initialSubPreset)?.b ?? 1);
  const [paramC, setParamC] = useState(() => FN_PRESETS.find((p) => p.id === initialSubPreset)?.c ?? 0);
  const [tangentX0, setTangentX0] = useState(() => FN_PRESETS.find((p) => p.id === initialSubPreset)?.x0 ?? 0.6);
  const [showDeriv, setShowDeriv] = useState(true);
  const [showIntegral, setShowIntegral] = useState(false);
  const [intX1, setIntX1] = useState(-1);
  const [intX2, setIntX2] = useState(2);
  const [animParam, setAnimParam] = useState<"a" | "b" | "c" | null>(null);
  const [viewCenter, setViewCenter] = useState({ x: 0, y: 0 });
  const [viewScale, setViewScale] = useState(54);

  // Module 2: Conic Sections
  const [conicKind, setConicKind] = useState<ConicKind>(() =>
    initialSubPreset === "hyperbola" || initialSubPreset === "parabola" || initialSubPreset === "ellipse"
      ? initialSubPreset
      : "ellipse"
  );
  const [conicA, setConicA] = useState(3.2);
  const [conicB, setConicB] = useState(2.1);
  const [conicP, setConicP] = useState(2.0);
  const [conicTheta, setConicTheta] = useState(0.95);
  const [conicPlaying, setConicPlaying] = useState(false);

  // Module 3: 3D Solid Geometry
  const [solidKind, setSolidKind] = useState<SolidKind>(() =>
    SOLID_LIST.some((s) => s.id === initialSubPreset) ? (initialSubPreset as SolidKind) : "cube"
  );
  const [yaw, setYaw] = useState(0.68);
  const [pitch, setPitch] = useState(0.46);
  const [solidSpin, setSolidSpin] = useState(true);
  const [showSlice, setShowSlice] = useState(true);
  const [sliceOffset, setSliceOffset] = useState(0);
  const [sliceTilt, setSliceTilt] = useState(0.78);
  const [showAxes3D, setShowAxes3D] = useState(true);
  const [showSphere, setShowSphere] = useState(false);

  // Module 4: Trig Unit Circle & Vectors
  const [tvMode, setTvMode] = useState<"unit_circle" | "vector">(
    initialSubPreset === "vector" ? "vector" : "unit_circle"
  );
  const [unitAngle, setUnitAngle] = useState(0.85);
  const [unitPlaying, setUnitPlaying] = useState(false);
  const [vecA, setVecA] = useState<[number, number]>([3, 2]);
  const [vecB, setVecB] = useState<[number, number]>([1.5, 3]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<null | {
    kind: "pan" | "tangent" | "conic_p" | "solid" | "unit" | "vecA" | "vecB";
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>(null);

  // Sync theme with forcedTheme or document dataset.appearance
  useEffect(() => {
    if (forcedTheme) {
      setAppearance(forcedTheme);
      return;
    }
    const read = () => {
      const a = document.documentElement.dataset.appearance;
      setAppearance(a === "dark" || a === "paper" ? a : "light");
    };
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] });
    return () => obs.disconnect();
  }, [forcedTheme]);

  // Smooth ping-pong & rotation animation loops (auto-pause when hidden)
  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    const active =
      (module === "function" && animParam !== null) ||
      (module === "conic" && conicPlaying) ||
      (module === "solid3d" && solidSpin) ||
      (module === "trig_vector" && tvMode === "unit_circle" && unitPlaying);
    if (!active) return;

    const phaseStart = performance.now();
    const step = (now: number) => {
      if (document.hidden) {
        last = now;
        rafId = window.requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - phaseStart) / 1000;

      if (module === "function" && animParam) {
        if (animParam === "a") setParamA(Number((1.8 * Math.sin(t * 1.4)).toFixed(2)));
        if (animParam === "b") setParamB(Number((1.6 + 1.2 * Math.sin(t * 1.2)).toFixed(2)));
        if (animParam === "c") setParamC(Number((3.14 * Math.sin(t * 1.0)).toFixed(2)));
      } else if (module === "conic" && conicPlaying) {
        setConicTheta((prev) => (prev + dt * 0.9) % (Math.PI * 2));
      } else if (module === "solid3d" && solidSpin) {
        setYaw((prev) => prev + dt * 0.42);
      } else if (module === "trig_vector" && tvMode === "unit_circle" && unitPlaying) {
        setUnitAngle((prev) => (prev + dt * 0.85) % (Math.PI * 2));
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [module, animParam, conicPlaying, solidSpin, tvMode, unitPlaying]);

  const solid = useMemo(() => buildSolid3D(solidKind), [solidKind]);
  const sliceNormal: Vec3 = useMemo(() => {
    const s = Math.sin(sliceTilt);
    const c = Math.cos(sliceTilt);
    return [s * 0.7071, s * 0.7071, c];
  }, [sliceTilt]);
  const slicePoly = useMemo(
    () => (showSlice ? sliceSolidByPlane(solid, sliceNormal, sliceOffset) : []),
    [showSlice, solid, sliceNormal, sliceOffset]
  );

  const conicMetrics = useMemo(
    () => conicPointAndMetrics(conicKind, conicA, conicB, conicP, conicTheta),
    [conicKind, conicA, conicB, conicP, conicTheta]
  );

  const primaryFn = useMemo(() => {
    const expr = fnExprs[0];
    const params = { a: paramA, b: paramB, c: paramC };
    return (x: number) => evaluateParamExpr(expr, x, params);
  }, [fnExprs, paramA, paramB, paramC]);

  const tangentInfo = useMemo(() => {
    const y0 = primaryFn(tangentX0);
    const k = numericalDerivative(primaryFn, tangentX0);
    return { y0, k };
  }, [primaryFn, tangentX0]);

  const integralVal = useMemo(
    () => (showIntegral ? simpsonIntegral(primaryFn, intX1, intX2, 100) : Number.NaN),
    [showIntegral, primaryFn, intX1, intX2]
  );

  const vecMetrics = useMemo(() => {
    const dot = vecA[0] * vecB[0] + vecA[1] * vecB[1];
    const la = Math.hypot(vecA[0], vecA[1]);
    const lb = Math.hypot(vecB[0], vecB[1]);
    const cosT = la > 1e-6 && lb > 1e-6 ? Math.max(-1, Math.min(1, dot / (la * lb))) : 0;
    const deg = (Math.acos(cosT) * 180) / Math.PI;
    return { dot, la, lb, deg };
  }, [vecA, vecB]);

  // Main high-DPI Canvas renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const draw = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(100, rect.width);
      const height = Math.max(100, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const pal = THEMES[appearance];
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, width, height);

      const drawGrid2D = (cx: number, cy: number, scale: number) => {
        const minX = Math.floor(-cx / scale) - 1;
        const maxX = Math.ceil((width - cx) / scale) + 1;
        const minY = Math.floor(-(height - cy) / scale) - 1;
        const maxY = Math.ceil(cy / scale) + 1;

        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = minX; gx <= maxX; gx++) {
          const px = cx + gx * scale;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, height);
        }
        for (let gy = minY; gy <= maxY; gy++) {
          const py = cy - gy * scale;
          ctx.moveTo(0, py);
          ctx.lineTo(width, py);
        }
        ctx.stroke();

        // Axes
        drawArrow(ctx, 10, cy, width - 10, cy, pal.axis, 1.5, 8);
        drawArrow(ctx, cx, height - 10, cx, 10, pal.axis, 1.5, 8);

        ctx.fillStyle = pal.muted;
        ctx.font = `600 11px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const step = scale < 34 ? 2 : 1;
        for (let gx = minX; gx <= maxX; gx += step) {
          if (gx === 0) continue;
          const px = cx + gx * scale;
          if (px < 18 || px > width - 22) continue;
          ctx.fillText(String(gx), px, Math.min(height - 16, Math.max(4, cy + 5)));
        }
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let gy = minY; gy <= maxY; gy += step) {
          if (gy === 0) continue;
          const py = cy - gy * scale;
          if (py < 18 || py > height - 18) continue;
          ctx.fillText(String(gy), Math.min(width - 6, Math.max(24, cx - 6)), py);
        }
        ctx.fillStyle = pal.text;
        ctx.font = `italic 600 12px Georgia, serif`;
        ctx.textAlign = "right";
        ctx.fillText("x", width - 14, Math.min(height - 18, Math.max(18, cy + 16)));
        ctx.fillText("y", Math.min(width - 10, Math.max(22, cx + 16)), 18);
      };

      if (module === "function") {
        const cx = width / 2 - viewCenter.x * viewScale;
        const cy = height / 2 + viewCenter.y * viewScale;
        drawGrid2D(cx, cy, viewScale);

        const params = { a: paramA, b: paramB, c: paramC };
        const samples = Math.min(640, Math.max(260, Math.round(width * 0.9)));

        // Integral shaded region for f1
        if (showIntegral) {
          const xLo = Math.min(intX1, intX2);
          const xHi = Math.max(intX1, intX2);
          if (xHi > xLo) {
            ctx.save();
            ctx.fillStyle = pal.fillSoft;
            ctx.beginPath();
            const nInt = 100;
            ctx.moveTo(cx + xLo * viewScale, cy);
            for (let i = 0; i <= nInt; i++) {
              const x = xLo + ((xHi - xLo) * i) / nInt;
              const y = evaluateParamExpr(fnExprs[0], x, params);
              if (Number.isFinite(y) && Math.abs(y) < 100) {
                ctx.lineTo(cx + x * viewScale, cy - y * viewScale);
              }
            }
            ctx.lineTo(cx + xHi * viewScale, cy);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        // Derivative curve f1'(x)
        if (showDeriv && fnExprs[0].trim()) {
          ctx.save();
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 1.75;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          let penDown = false;
          let prevY = 0;
          for (let i = 0; i <= samples; i++) {
            const px = (width * i) / samples;
            const x = (px - cx) / viewScale;
            const d = numericalDerivative((xv) => evaluateParamExpr(fnExprs[0], xv, params), x);
            if (!Number.isFinite(d) || Math.abs(d) > 40) {
              penDown = false;
              continue;
            }
            const py = cy - d * viewScale;
            if (!penDown || Math.abs(py - prevY) > height * 0.85) {
              ctx.moveTo(px, py);
              penDown = true;
            } else {
              ctx.lineTo(px, py);
            }
            prevY = py;
          }
          ctx.stroke();
          ctx.restore();
        }

        // Curves f1, f2, f3
        fnExprs.forEach((expr, idx) => {
          if (!expr.trim()) return;
          ctx.save();
          ctx.strokeStyle = pal.curves[idx];
          ctx.lineWidth = idx === 0 ? 2.6 : 2.0;
          ctx.beginPath();
          let penDown = false;
          let prevY = 0;
          for (let i = 0; i <= samples; i++) {
            const px = (width * i) / samples;
            const x = (px - cx) / viewScale;
            const y = evaluateParamExpr(expr, x, params);
            if (!Number.isFinite(y) || Math.abs(y) > 80) {
              penDown = false;
              continue;
            }
            const py = cy - y * viewScale;
            if (!penDown || Math.abs(py - prevY) > height * 0.85) {
              ctx.moveTo(px, py);
              penDown = true;
            } else {
              ctx.lineTo(px, py);
            }
            prevY = py;
          }
          ctx.stroke();
          ctx.restore();
        });

        // Draggable tangent point P & tangent line
        if (Number.isFinite(tangentInfo.y0) && Number.isFinite(tangentInfo.k)) {
          const px0 = cx + tangentX0 * viewScale;
          const py0 = cy - tangentInfo.y0 * viewScale;
          const xLeft = -cx / viewScale;
          const xRight = (width - cx) / viewScale;
          const yLeft = tangentInfo.y0 + tangentInfo.k * (xLeft - tangentX0);
          const yRight = tangentInfo.y0 + tangentInfo.k * (xRight - tangentX0);

          ctx.save();
          ctx.strokeStyle = pal.tangent;
          ctx.lineWidth = 1.9;
          ctx.beginPath();
          ctx.moveTo(cx + xLeft * viewScale, cy - yLeft * viewScale);
          ctx.lineTo(cx + xRight * viewScale, cy - yRight * viewScale);
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = pal.tangent;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(px0, py0, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = pal.text;
          ctx.font = `700 12px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = "left";
          ctx.fillText(`P(${fmt(tangentX0, 2)}, ${fmt(tangentInfo.y0, 2)})`, px0 + 11, py0 - 11);
          ctx.restore();
        }
      } else if (module === "conic") {
        const cx = width / 2;
        const cy = height / 2;
        const scale = Math.min(width, height) / (conicKind === "parabola" ? Math.max(9.5, conicP * 5.2) : Math.max(conicA, conicB, 3.5) * 3.1);
        drawGrid2D(cx, cy, scale);

        // Conic curve
        ctx.save();
        ctx.strokeStyle = pal.curves[0];
        ctx.lineWidth = 2.6;
        if (conicKind === "ellipse") {
          ctx.beginPath();
          for (let i = 0; i <= 180; i++) {
            const t = (Math.PI * 2 * i) / 180;
            const px = cx + conicA * Math.cos(t) * scale;
            const py = cy - conicB * Math.sin(t) * scale;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        } else if (conicKind === "hyperbola") {
          // Asymptotes
          ctx.save();
          ctx.strokeStyle = pal.muted;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 5]);
          const slope = conicB / Math.max(0.5, conicA);
          const span = width / scale;
          ctx.beginPath();
          ctx.moveTo(cx - span * scale, cy + span * slope * scale);
          ctx.lineTo(cx + span * scale, cy - span * slope * scale);
          ctx.moveTo(cx - span * scale, cy - span * slope * scale);
          ctx.lineTo(cx + span * scale, cy + span * slope * scale);
          ctx.stroke();
          ctx.restore();

          for (const sign of [1, -1]) {
            ctx.beginPath();
            for (let i = 0; i <= 120; i++) {
              const u = -2.2 + (4.4 * i) / 120;
              const px = cx + sign * conicA * Math.cosh(u) * scale;
              const py = cy - conicB * Math.sinh(u) * scale;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
        } else {
          // Directrix
          if (conicMetrics.directrixX !== null) {
            ctx.save();
            ctx.strokeStyle = pal.derivative;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 4]);
            const dx = cx + conicMetrics.directrixX * scale;
            ctx.beginPath();
            ctx.moveTo(dx, 14);
            ctx.lineTo(dx, height - 14);
            ctx.stroke();
            ctx.restore();
          }
          ctx.beginPath();
          const yLim = Math.max(5.5, conicP * 3.0);
          for (let i = 0; i <= 140; i++) {
            const y = -yLim + (2 * yLim * i) / 140;
            const x = (y * y) / (2 * conicP);
            const px = cx + x * scale;
            const py = cy - y * scale;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();

        const [mx, my] = conicMetrics.point;
        const pPx = cx + mx * scale;
        const pPy = cy - my * scale;
        const f1Px = cx + conicMetrics.f1[0] * scale;
        const f1Py = cy - conicMetrics.f1[1] * scale;

        // Focal segments
        ctx.save();
        ctx.strokeStyle = pal.tangent;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(pPx, pPy);
        ctx.lineTo(f1Px, f1Py);
        if (conicMetrics.f2) {
          const f2Px = cx + conicMetrics.f2[0] * scale;
          const f2Py = cy - conicMetrics.f2[1] * scale;
          ctx.moveTo(pPx, pPy);
          ctx.lineTo(f2Px, f2Py);
        }
        if (conicMetrics.footH) {
          const hPx = cx + conicMetrics.footH[0] * scale;
          const hPy = cy - conicMetrics.footH[1] * scale;
          ctx.moveTo(pPx, pPy);
          ctx.lineTo(hPx, hPy);
        }
        ctx.stroke();
        ctx.restore();

        // Highlight focal triangle subtly
        if (conicMetrics.f2) {
          const f2Px = cx + conicMetrics.f2[0] * scale;
          const f2Py = cy - conicMetrics.f2[1] * scale;
          ctx.fillStyle = pal.fillSoft;
          ctx.beginPath();
          ctx.moveTo(pPx, pPy);
          ctx.lineTo(f1Px, f1Py);
          ctx.lineTo(f2Px, f2Py);
          ctx.closePath();
          ctx.fill();
        }

        // Draw foci & draggable point P
        const drawDot = (x: number, y: number, r: number, fill: string, stroke: string, label: string, dx = 9, dy = -9) => {
          ctx.fillStyle = fill;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pal.text;
          ctx.font = `700 12px Georgia, serif`;
          ctx.textAlign = "left";
          ctx.fillText(label, x + dx, y + dy);
        };

        drawDot(f1Px, f1Py, 4.5, pal.derivative, pal.bg, conicKind === "parabola" ? "F" : "F₁", -12, 18);
        if (conicMetrics.f2) {
          drawDot(cx + conicMetrics.f2[0] * scale, cy - conicMetrics.f2[1] * scale, 4.5, pal.derivative, pal.bg, "F₂", 6, 18);
        }
        if (conicMetrics.footH) {
          drawDot(cx + conicMetrics.footH[0] * scale, cy - conicMetrics.footH[1] * scale, 4.5, pal.curves[1], pal.bg, "H", -18, -8);
        }
        drawDot(pPx, pPy, 7, "#ffffff", pal.tangent, `P(${fmt(mx, 1)}, ${fmt(my, 1)})`, 10, -10);
      } else if (module === "solid3d") {
        const cx = width / 2;
        const cy = height / 2 + 4;
        const scale = Math.min(width, height) * 0.185;

        // Wireframe circumsphere
        if (showSphere) {
          const centerProj = project3D(solid.sphereCenter, yaw, pitch, cx, cy, scale);
          const sr = solid.sphereRadius * scale;
          ctx.save();
          ctx.strokeStyle = pal.sphere;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(centerProj.x, centerProj.y, sr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([4, 4]);
          for (const lat of [-0.45, 0, 0.45]) {
            ctx.beginPath();
            for (let i = 0; i <= 64; i++) {
              const t = (Math.PI * 2 * i) / 64;
              const p = project3D(
                [
                  solid.sphereCenter[0] + solid.sphereRadius * Math.cos(lat) * Math.cos(t),
                  solid.sphereCenter[1] + solid.sphereRadius * Math.cos(lat) * Math.sin(t),
                  solid.sphereCenter[2] + solid.sphereRadius * Math.sin(lat),
                ],
                yaw,
                pitch,
                cx,
                cy,
                scale
              );
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

        // Spatial axes O-xyz
        if (showAxes3D) {
          const o = project3D([0, 0, 0], yaw, pitch, cx, cy, scale);
          const ax = project3D([2.2, 0, 0], yaw, pitch, cx, cy, scale);
          const ay = project3D([0, 2.2, 0], yaw, pitch, cx, cy, scale);
          const az = project3D([0, 0, 2.2], yaw, pitch, cx, cy, scale);
          drawArrow(ctx, o.x, o.y, ax.x, ax.y, "#e05252", 1.5, 7);
          drawArrow(ctx, o.x, o.y, ay.x, ay.y, "#22a062", 1.5, 7);
          drawArrow(ctx, o.x, o.y, az.x, az.y, "#4b9be0", 1.5, 7);
          ctx.font = `italic 700 12px Georgia, serif`;
          ctx.textAlign = "center";
          ctx.fillStyle = "#e05252"; ctx.fillText("x", ax.x + 8, ax.y + 4);
          ctx.fillStyle = "#22a062"; ctx.fillText("y", ay.x + 8, ay.y + 4);
          ctx.fillStyle = "#4b9be0"; ctx.fillText("z", az.x, az.y - 10);
        }

        const proj = solid.vertices.map((v) => project3D(v, yaw, pitch, cx, cy, scale));

        // Back-face culling for crisp solid/dashed edge classification
        const edgeVisible = new Map<string, boolean>();
        const keyOf = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
        for (const face of solid.faces) {
          if (face.length < 3) continue;
          const p0 = proj[face[0]], p1 = proj[face[1]], p2 = proj[face[2]];
          const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
          const isFront = cross < 0;
          for (let i = 0; i < face.length; i++) {
            const k = keyOf(face[i], face[(i + 1) % face.length]);
            edgeVisible.set(k, Boolean(edgeVisible.get(k)) || isFront);
          }
        }

        // Translucent solid faces tint
        for (const face of solid.faces) {
          if (face.length < 3) continue;
          const p0 = proj[face[0]], p1 = proj[face[1]], p2 = proj[face[2]];
          const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
          if (cross < 0) {
            ctx.fillStyle = appearance === "dark" ? "rgba(100, 175, 245, 0.05)" : "rgba(75, 155, 224, 0.045)";
            ctx.beginPath();
            face.forEach((vi, i) => {
              if (i === 0) ctx.moveTo(proj[vi].x, proj[vi].y);
              else ctx.lineTo(proj[vi].x, proj[vi].y);
            });
            ctx.closePath();
            ctx.fill();
          }
        }

        // Draw dynamic cross-section plane polygon
        if (slicePoly.length >= 3) {
          const sProj = slicePoly.map((v) => project3D(v, yaw, pitch, cx, cy, scale));
          ctx.save();
          ctx.fillStyle = pal.sliceFill;
          ctx.strokeStyle = pal.sliceStroke;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          sProj.forEach((p, i) => {
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          sProj.forEach((p) => {
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });
          ctx.restore();
        }

        // Draw solid edges (solid front / dashed back)
        for (const [ia, ib] of solid.edges) {
          const pa = proj[ia], pb = proj[ib];
          const vis = edgeVisible.get(keyOf(ia, ib)) !== false;
          ctx.save();
          ctx.strokeStyle = vis ? pal.solidEdge : pal.hiddenEdge;
          ctx.lineWidth = vis ? 2.1 : 1.3;
          if (!vis) ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
          ctx.restore();
        }

        // Auxiliary edges (heights/diagonals)
        if (solid.auxiliaryEdges) {
          ctx.save();
          ctx.strokeStyle = pal.auxEdge;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 4]);
          for (const [ia, ib] of solid.auxiliaryEdges) {
            ctx.beginPath();
            ctx.moveTo(proj[ia].x, proj[ia].y);
            ctx.lineTo(proj[ib].x, proj[ib].y);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Vertex labels
        ctx.font = `700 13px Georgia, serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        solid.labels.forEach((label, idx) => {
          if (!label) return;
          const p = proj[idx];
          const dx = (p.x - cx) * 0.14;
          const dy = (p.y - cy) * 0.14;
          ctx.fillStyle = pal.solidEdge;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal.text;
          ctx.fillText(label, p.x + dx + (dx >= 0 ? 7 : -7), p.y + dy + (dy >= 0 ? 7 : -7));
        });
      } else {
        // Module 4: Trig Unit Circle OR 2D Vectors
        if (tvMode === "unit_circle") {
          const r = Math.min(width * 0.19, height * 0.34);
          const ccx = width * 0.27;
          const ccy = height * 0.5;
          const waveStartX = ccx + r + Math.max(36, width * 0.05);
          const waveWidth = Math.max(120, width - waveStartX - 24);

          // Unit circle axes
          drawArrow(ctx, ccx - r * 1.32, ccy, ccx + r * 1.32, ccy, pal.axis, 1.3, 7);
          drawArrow(ctx, ccx, ccy + r * 1.32, ccx, ccy - r * 1.32, pal.axis, 1.3, 7);
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ccx, ccy, r, 0, Math.PI * 2);
          ctx.stroke();

          const px = ccx + r * Math.cos(unitAngle);
          const py = ccy - r * Math.sin(unitAngle);

          // Angle sector
          ctx.fillStyle = pal.fillSoft;
          ctx.beginPath();
          ctx.moveTo(ccx, ccy);
          ctx.arc(ccx, ccy, r * 0.32, -unitAngle, 0, false);
          ctx.closePath();
          ctx.fill();

          // cos (blue) & sin (red) & tan (green)
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(ccx, ccy);
          ctx.lineTo(px, ccy);
          ctx.stroke();

          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(px, ccy);
          ctx.lineTo(px, py);
          ctx.stroke();

          // radius
          ctx.strokeStyle = pal.text;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ccx, ccy);
          ctx.lineTo(px, py);
          ctx.stroke();

          // tangent line x=1
          if (Math.abs(Math.cos(unitAngle)) > 0.15) {
            const tanVal = Math.tan(unitAngle);
            const clampedTan = Math.max(-2.2, Math.min(2.2, tanVal));
            ctx.strokeStyle = pal.curves[1];
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(ccx + r, ccy);
            ctx.lineTo(ccx + r, ccy - clampedTan * r);
            ctx.stroke();
          }

          // Wave axes
          drawArrow(ctx, waveStartX - 10, ccy, waveStartX + waveWidth + 10, ccy, pal.axis, 1.3, 7);
          drawArrow(ctx, waveStartX, ccy + r * 1.32, waveStartX, ccy - r * 1.32, pal.axis, 1.3, 7);

          // sin wave
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          for (let i = 0; i <= 160; i++) {
            const th = (Math.PI * 2 * i) / 160;
            const wx = waveStartX + (th / (Math.PI * 2)) * waveWidth;
            const wy = ccy - Math.sin(th) * r;
            if (i === 0) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          }
          ctx.stroke();

          // cos wave (subtle)
          ctx.save();
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          for (let i = 0; i <= 160; i++) {
            const th = (Math.PI * 2 * i) / 160;
            const wx = waveStartX + (th / (Math.PI * 2)) * waveWidth;
            const wy = ccy - Math.cos(th) * r;
            if (i === 0) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          }
          ctx.stroke();
          ctx.restore();

          // Linking connector
          const normAng = ((unitAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const curWX = waveStartX + (normAng / (Math.PI * 2)) * waveWidth;
          const curWY = ccy - Math.sin(normAng) * r;
          ctx.save();
          ctx.strokeStyle = pal.tangent;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(curWX, curWY);
          ctx.stroke();
          ctx.restore();

          // Dots
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.arc(px, py, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(curWX, curWY, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          // 2D Vectors
          const cx = width / 2;
          const cy = height / 2;
          const scale = Math.min(width, height) / 13;
          drawGrid2D(cx, cy, scale);

          const ax = cx + vecA[0] * scale, ay = cy - vecA[1] * scale;
          const bx = cx + vecB[0] * scale, by = cy - vecB[1] * scale;
          const sx = cx + (vecA[0] + vecB[0]) * scale;
          const sy = cy - (vecA[1] + vecB[1]) * scale;

          // Parallelogram for a + b
          ctx.save();
          ctx.fillStyle = pal.fillSoft;
          ctx.beginPath();
          ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.lineTo(sx, sy); ctx.lineTo(bx, by);
          ctx.closePath();
          ctx.fill();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = pal.muted;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.restore();

          // Projection of a onto b
          const lb2 = vecB[0] * vecB[0] + vecB[1] * vecB[1];
          if (lb2 > 1e-4) {
            const k = (vecA[0] * vecB[0] + vecA[1] * vecB[1]) / lb2;
            const hx = cx + k * vecB[0] * scale;
            const hy = cy - k * vecB[1] * scale;
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = pal.derivative;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = pal.derivative;
            ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill();
          }

          drawArrow(ctx, cx, cy, sx, sy, pal.curves[1], 2.2, 9);
          drawArrow(ctx, cx, cy, ax, ay, pal.curves[0], 3, 11);
          drawArrow(ctx, cx, cy, bx, by, pal.tangent, 3, 11);

          // Draggable handles
          for (const [hx, hy, col, name] of [
            [ax, ay, pal.curves[0], "a"],
            [bx, by, pal.tangent, "b"],
          ] as Array<[number, number, string, string]>) {
            ctx.fillStyle = "#ffffff";
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.6;
            ctx.beginPath(); ctx.arc(hx, hy, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = pal.text;
            ctx.font = `italic 700 13px Georgia, serif`;
            ctx.textAlign = "left";
            ctx.fillText(name, hx + 10, hy - 10);
          }
          ctx.fillStyle = pal.curves[1];
          ctx.font = `700 12px Georgia, serif`;
          ctx.fillText("a+b", sx + 8, sy - 8);
        }
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [
    appearance,
    module,
    fnExprs,
    paramA,
    paramB,
    paramC,
    tangentX0,
    tangentInfo,
    showDeriv,
    showIntegral,
    intX1,
    intX2,
    viewCenter,
    viewScale,
    conicKind,
    conicA,
    conicB,
    conicP,
    conicMetrics,
    solid,
    yaw,
    pitch,
    slicePoly,
    showAxes3D,
    showSphere,
    tvMode,
    unitAngle,
    vecA,
    vecB,
  ]);

  // Direct pointer interactions on Canvas
  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (module === "function") {
      const cx = rect.width / 2 - viewCenter.x * viewScale;
      const cy = rect.height / 2 + viewCenter.y * viewScale;
      const pPx = cx + tangentX0 * viewScale;
      const pPy = cy - tangentInfo.y0 * viewScale;
      if (Number.isFinite(pPy) && Math.hypot(px - pPx, py - pPy) < 22) {
        dragRef.current = { kind: "tangent", startX: px, startY: py, originX: cx, originY: cy };
      } else {
        dragRef.current = { kind: "pan", startX: px, startY: py, originX: viewCenter.x, originY: viewCenter.y };
      }
    } else if (module === "conic") {
      dragRef.current = { kind: "conic_p", startX: px, startY: py, originX: rect.width / 2, originY: rect.height / 2 };
      setConicPlaying(false);
    } else if (module === "solid3d") {
      setSolidSpin(false);
      dragRef.current = { kind: "solid", startX: px, startY: py, originX: yaw, originY: pitch };
    } else if (tvMode === "unit_circle") {
      setUnitPlaying(false);
      dragRef.current = { kind: "unit", startX: px, startY: py, originX: rect.width * 0.27, originY: rect.height * 0.5 };
    } else {
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const scale = Math.min(rect.width, rect.height) / 13;
      const dA = Math.hypot(px - (cx + vecA[0] * scale), py - (cy - vecA[1] * scale));
      const dB = Math.hypot(px - (cx + vecB[0] * scale), py - (cy - vecB[1] * scale));
      dragRef.current = { kind: dA <= dB ? "vecA" : "vecB", startX: px, startY: py, originX: cx, originY: cy };
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current;
    const stage = stageRef.current;
    if (!d || !stage) return;
    const rect = stage.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (d.kind === "tangent") {
      const x = (px - d.originX) / viewScale;
      setTangentX0(Number(Math.max(-6, Math.min(6, x)).toFixed(2)));
    } else if (d.kind === "pan") {
      setViewCenter({
        x: d.originX - (px - d.startX) / viewScale,
        y: d.originY + (py - d.startY) / viewScale,
      });
    } else if (d.kind === "conic_p") {
      const ang = Math.atan2(-(py - d.originY), px - d.originX);
      setConicTheta(ang);
    } else if (d.kind === "solid") {
      setYaw(d.originX + (px - d.startX) * 0.012);
      setPitch(Math.max(-1.45, Math.min(1.45, d.originY + (py - d.startY) * 0.01)));
    } else if (d.kind === "unit") {
      setUnitAngle(Math.atan2(-(py - d.originY), px - d.originX));
    } else if (d.kind === "vecA" || d.kind === "vecB") {
      const scale = Math.min(rect.width, rect.height) / 13;
      const vx = Number(((px - d.originX) / scale).toFixed(1));
      const vy = Number((-(py - d.originY) / scale).toFixed(1));
      if (d.kind === "vecA") setVecA([vx, vy]);
      else setVecB([vx, vy]);
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  function handleWheel(e: React.WheelEvent<HTMLCanvasElement>) {
    if (module !== "function") return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setViewScale((s) => Math.max(22, Math.min(160, s * factor)));
  }

  const resetView = () => {
    if (module === "function") {
      setViewCenter({ x: 0, y: 0 });
      setViewScale(54);
    } else if (module === "solid3d") {
      setYaw(0.68);
      setPitch(0.46);
    }
  };

  const applyPreset = (id: string) => {
    const p = FN_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setAnimParam(null);
    setFnExprs([...p.exprs] as [string, string, string]);
    setParamA(p.a);
    setParamB(p.b);
    setParamC(p.c);
    setTangentX0(p.x0);
    setViewCenter({ x: 0, y: 0 });
  };

  const rootClass = `math-lab-root${compact ? " is-compact" : ""}${forcedTheme ? ` theme-${forcedTheme}` : ""}`;

  return (
    <section className={rootClass} aria-label="动态数学画板">
      <header className="math-lab-header">
        <div className="math-lab-title">
          <Compass size={compact ? 17 : 21} />
          {compact ? <h2>动态数学画板</h2> : <h1>动态数学画板</h1>}
          <span className="math-lab-badge">交互演示</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <nav className="math-lab-tabs" aria-label="画板模块">
            <button type="button" className={`math-lab-tab${module === "function" ? " active" : ""}`} onClick={() => setModule("function")}>
              <TrendingUp size={13} /> 函数与切线
            </button>
            <button type="button" className={`math-lab-tab${module === "conic" ? " active" : ""}`} onClick={() => setModule("conic")}>
              <Orbit size={13} /> 圆锥曲线
            </button>
            <button type="button" className={`math-lab-tab${module === "solid3d" ? " active" : ""}`} onClick={() => setModule("solid3d")}>
              <Box size={13} /> 3D 立体几何
            </button>
            <button type="button" className={`math-lab-tab${module === "trig_vector" ? " active" : ""}`} onClick={() => setModule("trig_vector")}>
              <Move size={13} /> 三角与向量
            </button>
          </nav>
          {onClose && (
            <button type="button" className="ml-icon-btn" onClick={onClose} aria-label="收起画板" title="收起画板 (M)">
              <X size={14} />
            </button>
          )}
        </div>
      </header>

      <div className="math-lab-body">
        <aside className="math-lab-controls">
          {module === "function" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">经典高中数学预设</div>
                <div className="ml-chip-row">
                  {FN_PRESETS.map((p) => (
                    <button key={p.id} type="button" className="ml-chip" onClick={() => applyPreset(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ml-section">
                <div className="ml-section-title">函数表达式（支持参数 a, b, c）</div>
                {([0, 1, 2] as const).map((i) => (
                  <div className="ml-fn-row" key={i}>
                    <span className="ml-fn-dot" style={{ background: THEMES[appearance].curves[i] }} />
                    <span className="ml-fn-label">f{i + 1}(x)</span>
                    <input
                      className="ml-fn-input"
                      value={fnExprs[i]}
                      placeholder={i === 0 ? "如 a*sin(b*x+c)" : "留空隐藏"}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFnExprs((prev) => {
                          const next: [string, string, string] = [...prev];
                          next[i] = val;
                          return next;
                        });
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="ml-section">
                <div className="ml-section-title">参数滑块（点右侧播放自动变换）</div>
                {([
                  { key: "a" as const, val: paramA, set: setParamA, min: -4, max: 4 },
                  { key: "b" as const, val: paramB, set: setParamB, min: -4, max: 4 },
                  { key: "c" as const, val: paramC, set: setParamC, min: -4, max: 4 },
                ]).map((p) => (
                  <div className="ml-slider-row" key={p.key}>
                    <strong>{p.key}</strong>
                    <input type="range" min={p.min} max={p.max} step={0.05} value={p.val} onChange={(e) => p.set(Number(e.target.value))} />
                    <span className="ml-slider-val">{fmt(p.val, 2)}</span>
                    <button
                      type="button"
                      className={`ml-icon-btn${animParam === p.key ? " active" : ""}`}
                      onClick={() => setAnimParam((cur) => (cur === p.key ? null : p.key))}
                      title={animParam === p.key ? "暂停动画" : `播放参数 ${p.key}`}
                    >
                      {animParam === p.key ? <Pause size={12} /> : <Play size={12} />}
                    </button>
                  </div>
                ))}
                <div className="ml-slider-row no-play">
                  <strong>x₀</strong>
                  <input type="range" min={-5} max={5} step={0.05} value={tangentX0} onChange={(e) => setTangentX0(Number(e.target.value))} />
                  <span className="ml-slider-val">{fmt(tangentX0, 2)}</span>
                </div>
              </div>

              <div className="ml-section">
                <label className="ml-check">
                  <input type="checkbox" checked={showDeriv} onChange={(e) => setShowDeriv(e.target.checked)} />
                  显示导函数虚线 f′(x)
                </label>
                <label className="ml-check">
                  <input type="checkbox" checked={showIntegral} onChange={(e) => setShowIntegral(e.target.checked)} />
                  定积分阴影 [{fmt(intX1, 1)}, {fmt(intX2, 1)}]
                </label>
                {showIntegral && (
                  <>
                    <div className="ml-slider-row no-play">
                      <span>x₁</span>
                      <input type="range" min={-4} max={4} step={0.1} value={intX1} onChange={(e) => setIntX1(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(intX1, 1)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <span>x₂</span>
                      <input type="range" min={-4} max={4} step={0.1} value={intX2} onChange={(e) => setIntX2(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(intX2, 1)}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="ml-readout-card">
                <div><strong>切点：</strong><MathText text={`$P(${fmt(tangentX0)}, ${fmt(tangentInfo.y0)})$`} /></div>
                <div><strong>导数斜率：</strong><MathText text={`$k = f'(x_0) = ${fmt(tangentInfo.k)}$`} /></div>
                {showIntegral && (
                  <div><strong>定积分：</strong><MathText text={`$\\int_{${fmt(Math.min(intX1, intX2), 1)}}^{${fmt(Math.max(intX1, intX2), 1)}} f_1(x)\\,dx = ${fmt(integralVal, 3)}$`} /></div>
                )}
              </div>
            </>
          )}

          {module === "conic" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">曲线类型</div>
                <div className="ml-chip-row">
                  <button type="button" className={`ml-chip${conicKind === "ellipse" ? " active" : ""}`} onClick={() => setConicKind("ellipse")}>椭圆</button>
                  <button type="button" className={`ml-chip${conicKind === "hyperbola" ? " active" : ""}`} onClick={() => setConicKind("hyperbola")}>双曲线</button>
                  <button type="button" className={`ml-chip${conicKind === "parabola" ? " active" : ""}`} onClick={() => setConicKind("parabola")}>抛物线</button>
                </div>
              </div>

              <div className="ml-section">
                <div className="ml-section-title">参数与动点控制</div>
                {conicKind !== "parabola" ? (
                  <>
                    <div className="ml-slider-row no-play">
                      <strong>a</strong>
                      <input type="range" min={0.8} max={5} step={0.1} value={conicA} onChange={(e) => setConicA(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(conicA, 1)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>b</strong>
                      <input type="range" min={0.8} max={4.5} step={0.1} value={conicB} onChange={(e) => setConicB(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(conicB, 1)}</span>
                    </div>
                  </>
                ) : (
                  <div className="ml-slider-row no-play">
                    <strong>p</strong>
                    <input type="range" min={0.6} max={4} step={0.1} value={conicP} onChange={(e) => setConicP(Number(e.target.value))} />
                    <span className="ml-slider-val">{fmt(conicP, 1)}</span>
                  </div>
                )}
                <div className="ml-slider-row">
                  <strong>t</strong>
                  <input type="range" min={0} max={6.28} step={0.02} value={((conicTheta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)} onChange={(e) => setConicTheta(Number(e.target.value))} />
                  <span className="ml-slider-val">{fmt(conicTheta, 2)}</span>
                  <button type="button" className={`ml-icon-btn${conicPlaying ? " active" : ""}`} onClick={() => setConicPlaying((v) => !v)} title="动点巡航">
                    {conicPlaying ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                </div>
              </div>

              <div className="ml-readout-card">
                <div><strong>离心率：</strong><MathText text={`$e = ${fmt(conicMetrics.e, 3)}$`} /></div>
                {conicKind === "ellipse" && conicMetrics.pf2 !== null && (
                  <>
                    <div><strong>焦半径之和：</strong><MathText text={`$|PF_1|+|PF_2| = ${fmt(conicMetrics.pf1)} + ${fmt(conicMetrics.pf2)} = ${fmt(conicMetrics.pf1 + conicMetrics.pf2)}$`} /></div>
                    <div><strong>焦点三角形面积：</strong><MathText text={`$S = ${fmt(conicMetrics.focalTriangleArea ?? 0)}$`} /></div>
                  </>
                )}
                {conicKind === "hyperbola" && conicMetrics.pf2 !== null && (
                  <>
                    <div><strong>焦半径之差：</strong><MathText text={`$||PF_1|-|PF_2|| = ${fmt(Math.abs(conicMetrics.pf1 - conicMetrics.pf2))} = 2a$`} /></div>
                    <div><strong>渐近线：</strong><MathText text={`$y = \\pm ${fmt(conicB / conicA)}x$`} /></div>
                  </>
                )}
                {conicKind === "parabola" && (
                  <>
                    <div><strong>焦准距：</strong><MathText text={`$|PF| = ${fmt(conicMetrics.pf1)} = |PH|$`} /></div>
                    <div><strong>准线：</strong><MathText text={`$x = ${fmt(conicMetrics.directrixX ?? 0)}$`} /></div>
                  </>
                )}
              </div>
            </>
          )}

          {module === "solid3d" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">经典立体模型</div>
                <div className="ml-chip-row">
                  {SOLID_LIST.map((s) => (
                    <button key={s.id} type="button" className={`ml-chip${solidKind === s.id ? " active" : ""}`} onClick={() => setSolidKind(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ml-section">
                <div className="ml-section-title">辅助演示</div>
                <label className="ml-check">
                  <input type="checkbox" checked={showSlice} onChange={(e) => setShowSlice(e.target.checked)} />
                  动态平面截面（拖 d 可从三角形切出正六边形！）
                </label>
                {showSlice && (
                  <>
                    <div className="ml-slider-row no-play">
                      <span>d</span>
                      <input type="range" min={-2.1} max={2.1} step={0.03} value={sliceOffset} onChange={(e) => setSliceOffset(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(sliceOffset, 2)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <span>倾角</span>
                      <input type="range" min={0} max={1.57} step={0.02} value={sliceTilt} onChange={(e) => setSliceTilt(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt((sliceTilt * 180) / Math.PI, 0)}°</span>
                    </div>
                  </>
                )}
                <label className="ml-check">
                  <input type="checkbox" checked={showAxes3D} onChange={(e) => setShowAxes3D(e.target.checked)} />
                  显示空间坐标系 O-xyz
                </label>
                <label className="ml-check">
                  <input type="checkbox" checked={showSphere} onChange={(e) => setShowSphere(e.target.checked)} />
                  显示外接球网格
                </label>
              </div>

              <div className="ml-readout-card">
                <div><strong>当前模型：</strong>{SOLID_LIST.find((s) => s.id === solidKind)?.label}</div>
                <div><strong>截面形状：</strong>{showSlice ? (slicePoly.length >= 3 ? `${slicePoly.length} 边形` : "未切到") : "已隐藏"}</div>
                <div><strong>外接球半径：</strong><MathText text={`$R \\approx ${fmt(solid.sphereRadius, 2)}$`} /></div>
              </div>
            </>
          )}

          {module === "trig_vector" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">模式切换</div>
                <div className="ml-chip-row">
                  <button type="button" className={`ml-chip${tvMode === "unit_circle" ? " active" : ""}`} onClick={() => setTvMode("unit_circle")}>单位圆联动</button>
                  <button type="button" className={`ml-chip${tvMode === "vector" ? " active" : ""}`} onClick={() => setTvMode("vector")}>平面向量</button>
                </div>
              </div>

              {tvMode === "unit_circle" ? (
                <>
                  <div className="ml-section">
                    <div className="ml-slider-row">
                      <strong>θ</strong>
                      <input type="range" min={0} max={6.28} step={0.02} value={((unitAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)} onChange={(e) => setUnitAngle(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt((unitAngle * 180) / Math.PI, 0)}°</span>
                      <button type="button" className={`ml-icon-btn${unitPlaying ? " active" : ""}`} onClick={() => setUnitPlaying((v) => !v)} title="自动旋转">
                        {unitPlaying ? <Pause size={12} /> : <Play size={12} />}
                      </button>
                    </div>
                  </div>
                  <div className="ml-readout-card">
                    <div><MathText text={`$\\sin\\theta = ${fmt(Math.sin(unitAngle), 3)}$`} /></div>
                    <div><MathText text={`$\\cos\\theta = ${fmt(Math.cos(unitAngle), 3)}$`} /></div>
                    <div><MathText text={`$\\tan\\theta = ${Math.abs(Math.cos(unitAngle)) < 0.03 ? "\\text{不存在}" : fmt(Math.tan(unitAngle), 3)}$`} /></div>
                  </div>
                </>
              ) : (
                <div className="ml-readout-card">
                  <div><MathText text={`$\\vec{a} = (${fmt(vecA[0], 1)}, ${fmt(vecA[1], 1)}),\\ |\\vec{a}| = ${fmt(vecMetrics.la)}$`} /></div>
                  <div><MathText text={`$\\vec{b} = (${fmt(vecB[0], 1)}, ${fmt(vecB[1], 1)}),\\ |\\vec{b}| = ${fmt(vecMetrics.lb)}$`} /></div>
                  <div><strong>数量积：</strong><MathText text={`$\\vec{a}\\cdot\\vec{b} = ${fmt(vecMetrics.dot)}$`} /></div>
                  <div><strong>夹角：</strong><MathText text={`$\\theta = ${fmt(vecMetrics.deg, 1)}^\\circ$`} /></div>
                </div>
              )}
            </>
          )}
        </aside>

        <div className="math-lab-stage" ref={stageRef}>
          <div className="math-lab-stage-hud">
            {module === "solid3d" && (
              <button type="button" className={`ml-hud-btn${solidSpin ? " active" : ""}`} onClick={() => setSolidSpin((v) => !v)}>
                {solidSpin ? <Pause size={12} /> : <Play size={12} />} {solidSpin ? "暂停旋转" : "自动缓转"}
              </button>
            )}
            {(module === "function" || module === "solid3d") && (
              <button type="button" className="ml-hud-btn" onClick={resetView}>
                <RotateCcw size={12} /> 重置视角
              </button>
            )}
          </div>
          <canvas
            ref={canvasRef}
            className="math-lab-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
          />
          <div className="math-lab-hint">
            {module === "function" && "拖白圈切点 P 实时看切线 · 滚轮/捏合缩放 · 拖空白平移"}
            {module === "conic" && "直接拖动曲线上的点 P 验证圆锥曲线定义"}
            {module === "solid3d" && "按住画面 360° 自由拖拽旋转立体图形"}
            {module === "trig_vector" && (tvMode === "unit_circle" ? "拖动单位圆点联动右侧正余弦波" : "拖动向量 a、b 箭头实时观察平行四边形法则与投影")}
          </div>
        </div>
      </div>
    </section>
  );
}
