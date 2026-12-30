"use client";

import "../app/math-lab.css";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Box,
  Check,
  CircleDot,
  Compass,
  Copy,
  Download,
  ImagePlus,
  LoaderCircle,
  Move,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import {
  apolloniusCircle,
  buildSolid3D,
  computeCircumsphereDemo,
  conicPointAndMetrics,
  evaluateParamExpr,
  fixedChordCircle,
  histogramStats,
  normalIntervalProb,
  normalPdf,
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

type FnPreset = {
  id: string;
  label: string;
  group: "classic" | "gaokao";
  exprs: [string, string, string];
  a: number;
  b: number;
  c: number;
  x0: number;
  note?: string;
};

const FN_PRESETS: FnPreset[] = [
  { id: "trig", label: "三角变换", group: "classic", exprs: ["a*sin(b*x + c)", "", ""], a: 1.5, b: 1, c: 0, x0: 0.6 },
  { id: "exp_ln", label: "指对同构", group: "gaokao", exprs: ["exp(x)", "ln(x)", "x"], a: 1, b: 1, c: 0, x0: 0, note: "e^x 与 ln x 关于 y=x 对称，公切线与跨界同构直观呈现" },
  { id: "deriv_tangent_bound", label: "切线放缩", group: "gaokao", exprs: ["exp(x)", "x + 1", "ln(x) + 1"], a: 1, b: 1, c: 0, x0: 0, note: "高考核心放缩链：e^x ≥ x + 1 ≥ ln x + 1（拖切点 P 观察差值 Δ ≥ 0）" },
  { id: "deriv_pade", label: "飘带放缩", group: "gaokao", exprs: ["ln(x)", "2*(x-1)/(x+1)", "(x-1)/sqrt(x)"], a: 1, b: 1, c: 0, x0: 1.5, note: "x > 1 时 2(x-1)/(x+1) < ln x < (x-1)/√x，对数均值放缩利器" },
  { id: "deriv_iso", label: "同构 xe^x", group: "gaokao", exprs: ["x*exp(x)", "a*x + b", "ln(x) + x"], a: 1, b: 0, c: 0, x0: -1, note: "极小值点 x=-1 处 f(-1)=-1/e，拖参数 a/b 观察直线与同构曲线交点个数" },
  { id: "deriv_six_funcs", label: "零点讨论", group: "gaokao", exprs: ["exp(x)/x", "ln(x)/x", "a"], a: 1.2, b: 1, c: 0, x0: 1, note: "经典导数家族 e^x/x 与 ln x/x，拖水平线 y=a 动态演示零点个数" },
  { id: "cubic", label: "三次极值", group: "classic", exprs: ["a*x^3 + b*x + c", "", ""], a: 0.4, b: -2, c: 0.5, x0: 1.2 },
  { id: "tick", label: "对勾函数", group: "classic", exprs: ["x + a/x", "x", ""], a: 1.5, b: 1, c: 0, x0: 1.5 },
];

const SOLID_LIST: Array<{ id: SolidKind; label: string }> = [
  { id: "cube", label: "正方体" },
  { id: "corner_pyramid", label: "墙角棱锥" },
  { id: "pyramid", label: "正四棱锥" },
  { id: "prism", label: "直三棱柱" },
  { id: "tetrahedron", label: "正四面体" },
  { id: "cone", label: "圆锥" },
];

const HIST_EDGES = [40, 50, 60, 70, 80, 90, 100];

type BankSearchItem = {
  id: string;
  number: string;
  stem: string;
  tags: string[];
  source: { documentName: string };
};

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
  questionId,
  questionLabel,
  onClose,
}: {
  compact?: boolean;
  forcedTheme?: "light" | "dark";
  initialModule?: MathLabModule;
  initialSubPreset?: string;
  questionId?: string;
  questionLabel?: string;
  onClose?: () => void;
}) {
  const [module, setModule] = useState<MathLabModule>(initialModule);
  const [docAppearance, setDocAppearance] = useState<Appearance>("light");
  const appearance: Appearance = forcedTheme ?? docAppearance;

  // Module 1: Function & Derivative Scaling / Isomorphism
  const [activePresetId, setActivePresetId] = useState(() =>
    FN_PRESETS.find((p) => p.id === initialSubPreset)?.id ?? FN_PRESETS[0].id
  );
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

  // Module 3: 3D Solid Geometry + Circumsphere Center Dynamic Demo
  const [solidKind, setSolidKind] = useState<SolidKind>(() =>
    SOLID_LIST.some((s) => s.id === initialSubPreset) ? (initialSubPreset as SolidKind) : "cube"
  );
  const [solidScale, setSolidScale] = useState(1.2);
  const [solidHeight, setSolidHeight] = useState(1.45);
  const [yaw, setYaw] = useState(0.68);
  const [pitch, setPitch] = useState(0.46);
  const [solidSpin, setSolidSpin] = useState(true);
  const [showSlice, setShowSlice] = useState(true);
  const [sliceOffset, setSliceOffset] = useState(0);
  const [sliceTilt, setSliceTilt] = useState(0.78);
  const [showAxes3D, setShowAxes3D] = useState(true);
  const [showSphere, setShowSphere] = useState(initialSubPreset === "corner_pyramid");
  const [showSphereDemo, setShowSphereDemo] = useState(initialSubPreset === "corner_pyramid");

  // Module 4: Trig Unit Circle & Vectors
  const [tvMode, setTvMode] = useState<"unit_circle" | "vector">(
    initialSubPreset === "vector" ? "vector" : "unit_circle"
  );
  const [unitAngle, setUnitAngle] = useState(0.85);
  const [unitPlaying, setUnitPlaying] = useState(false);
  const [vecA, setVecA] = useState<[number, number]>([3, 2]);
  const [vecB, setVecB] = useState<[number, number]>([1.5, 3]);

  // Module 5: Hidden Circle / Apollonius Circle (隐圆 / 阿氏圆 / 定弦定角)
  const [hcMode, setHcMode] = useState<"apollonius" | "fixed_chord">(
    initialSubPreset === "fixed_chord" ? "fixed_chord" : "apollonius"
  );
  const [apolHalfDist, setApolHalfDist] = useState(2.0);
  const [apolK, setApolK] = useState(2.0);
  const [apolTheta, setApolTheta] = useState(1.05);
  const [apolPlaying, setApolPlaying] = useState(false);
  const [chordHalf, setChordHalf] = useState(2.4);
  const [chordAngleDeg, setChordAngleDeg] = useState(60);
  const [chordT, setChordT] = useState(0.55);

  // Module 6: Normal Distribution & Frequency Histogram (正态分布与概率直方图)
  const [psMode, setPsMode] = useState<"normal" | "histogram">(
    initialSubPreset === "histogram" ? "histogram" : "normal"
  );
  const [normMu, setNormMu] = useState(0);
  const [normSigma, setNormSigma] = useState(1);
  const [normX1, setNormX1] = useState(-1);
  const [normX2, setNormX2] = useState(1);
  const [histWeights, setHistWeights] = useState<number[]>([0.08, 0.14, 0.24, 0.28, 0.17, 0.09]);
  const [histPercentile, setHistPercentile] = useState(75);

  // Export & Insert-to-Question UI state
  const [toast, setToast] = useState("");
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertRole, setInsertRole] = useState<"question" | "answer">("question");
  const [insertCaption, setInsertCaption] = useState("");
  const [insertQuery, setInsertQuery] = useState("");
  const [insertCandidates, setInsertCandidates] = useState<BankSearchItem[]>([]);
  const [insertSearching, setInsertSearching] = useState(false);
  const [insertSavingId, setInsertSavingId] = useState("");
  const [insertError, setInsertError] = useState("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<null | {
    kind: "pan" | "tangent" | "conic_p" | "solid" | "unit" | "vecA" | "vecB" | "apol_p" | "chord_p" | "norm_x1" | "norm_x2" | "hist_bar";
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    barIndex?: number;
  }>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? "" : cur));
    }, 2800);
  };

  // Sync theme with document dataset.appearance when forcedTheme is not set
  useEffect(() => {
    if (forcedTheme) return;
    const read = () => {
      const a = document.documentElement.dataset.appearance;
      setDocAppearance(a === "dark" || a === "paper" ? a : "light");
    };
    const timer = window.setTimeout(read, 0);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] });
    return () => {
      window.clearTimeout(timer);
      obs.disconnect();
    };
  }, [forcedTheme]);

  // Smooth ping-pong & rotation animation loops (auto-pause when hidden)
  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    const active =
      (module === "function" && animParam !== null) ||
      (module === "conic" && conicPlaying) ||
      (module === "solid3d" && solidSpin) ||
      (module === "trig_vector" && tvMode === "unit_circle" && unitPlaying) ||
      (module === "hidden_circle" && hcMode === "apollonius" && apolPlaying);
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
      } else if (module === "hidden_circle" && hcMode === "apollonius" && apolPlaying) {
        setApolTheta((prev) => (prev + dt * 0.95) % (Math.PI * 2));
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [module, animParam, conicPlaying, solidSpin, tvMode, unitPlaying, hcMode, apolPlaying]);

  const solid = useMemo(() => buildSolid3D(solidKind, { scale: solidScale, height: solidHeight }), [solidKind, solidScale, solidHeight]);
  const sphereDemo = useMemo(
    () => computeCircumsphereDemo(solidKind, { scale: solidScale, height: solidHeight }),
    [solidKind, solidScale, solidHeight]
  );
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

  const secondFn = useMemo(() => {
    const expr = fnExprs[1];
    if (!expr.trim()) return null;
    const params = { a: paramA, b: paramB, c: paramC };
    return (x: number) => evaluateParamExpr(expr, x, params);
  }, [fnExprs, paramA, paramB, paramC]);

  const tangentInfo = useMemo(() => {
    const y0 = primaryFn(tangentX0);
    const k = numericalDerivative(primaryFn, tangentX0);
    const y2 = secondFn ? secondFn(tangentX0) : Number.NaN;
    return { y0, k, y2, gap: Number.isFinite(y0) && Number.isFinite(y2) ? y0 - y2 : Number.NaN };
  }, [primaryFn, secondFn, tangentX0]);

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

  const apolMetrics = useMemo(
    () => apolloniusCircle(-apolHalfDist, 0, apolHalfDist, 0, apolK, apolTheta),
    [apolHalfDist, apolK, apolTheta]
  );

  const chordMetrics = useMemo(
    () => fixedChordCircle(chordHalf, chordAngleDeg, chordT),
    [chordHalf, chordAngleDeg, chordT]
  );

  const normProb = useMemo(
    () => normalIntervalProb(normX1, normX2, normMu, normSigma),
    [normX1, normX2, normMu, normSigma]
  );

  const histInfo = useMemo(
    () => histogramStats(HIST_EDGES, histWeights, histPercentile),
    [histWeights, histPercentile]
  );

  // Build crisp 2x export DataURL (with clean DPI-aware model title footer)
  const buildExportDataUrl = () => {
    const src = canvasRef.current;
    if (!src) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const padFooter = Math.round(34 * dpr);
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height + padFooter;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    const pal = THEMES[appearance];
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    ctx.moveTo(0, src.height);
    ctx.lineTo(out.width, src.height);
    ctx.stroke();
    ctx.fillStyle = pal.muted;
    ctx.font = `600 ${Math.round(13 * dpr)}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const defaultLabel =
      module === "function" ? `函数与导数：f₁(x) = ${fnExprs[0] || "—"}`
        : module === "conic" ? `圆锥曲线：${conicKind === "ellipse" ? "椭圆" : conicKind === "hyperbola" ? "双曲线" : "抛物线"} (e = ${fmt(conicMetrics.e, 2)})`
          : module === "solid3d" ? `立体几何：${SOLID_LIST.find((s) => s.id === solidKind)?.label ?? ""} (R ≈ ${fmt(solid.sphereRadius, 2)})`
            : module === "hidden_circle" ? (hcMode === "apollonius" ? `阿波罗尼斯圆：|PA|/|PB| = ${fmt(apolK, 2)}` : `定弦定角隐圆：∠APB = ${chordAngleDeg}°`)
              : module === "prob_stats" ? (psMode === "normal" ? `正态分布 N(${fmt(normMu, 1)}, ${fmt(normSigma, 1)}²) · P = ${(normProb * 100).toFixed(2)}%` : `频率分布直方图 · 均值 ${fmt(histInfo.mean, 1)} · 中位数 ${fmt(histInfo.median, 1)}`)
                : tvMode === "unit_circle" ? `单位圆与三角函数线 (θ = ${fmt((unitAngle * 180) / Math.PI, 0)}°)` : `平面向量：a·b = ${fmt(vecMetrics.dot, 2)}`;
    ctx.fillText(insertCaption.trim() || defaultLabel, Math.round(16 * dpr), src.height + padFooter / 2);
    ctx.textAlign = "right";
    ctx.fillText("柒墨 · 动态画板", out.width - Math.round(16 * dpr), src.height + padFooter / 2);
    return { dataUrl: out.toDataURL("image/png"), caption: insertCaption.trim() || defaultLabel };
  };

  const downloadHdImage = () => {
    const exported = buildExportDataUrl();
    if (!exported) return;
    const a = document.createElement("a");
    a.href = exported.dataUrl;
    a.download = `动态画板-${module}-${Date.now()}.png`;
    a.click();
    showToast("已导出高清 PNG 图（可直接插入 Word / PPT）");
  };

  const copyCanvasImage = async () => {
    const exported = buildExportDataUrl();
    if (!exported) return;
    try {
      const res = await fetch(exported.dataUrl);
      const blob = await res.blob();
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("已复制高清图到剪贴板！可在 Word / PPT / 随手录中直接 Cmd+V 粘贴");
        return;
      }
      throw new Error("clipboard-unsupported");
    } catch {
      downloadHdImage();
      showToast("当前浏览器未开放图片剪贴板权限，已自动为您下载高清 PNG");
    }
  };

  const attachToQuestion = async (targetId: string, role: "question" | "answer") => {
    const exported = buildExportDataUrl();
    if (!exported) return;
    setInsertSavingId(targetId);
    setInsertError("");
    try {
      const response = await fetch(`/api/questions/${encodeURIComponent(targetId)}/labeled-figure`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "saveReference",
          image: exported.dataUrl,
          role,
          label: exported.caption.slice(0, 48),
          generatedKind: "jsxgraph",
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || `插入失败（HTTP ${response.status}）`);
      showToast(`已成功插入到该题的${role === "answer" ? "解析图" : "题图"}！`);
      setInsertOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "插入失败";
      setInsertError(msg);
      if (!insertOpen) showToast(`插入失败：${msg}`);
    } finally {
      setInsertSavingId("");
    }
  };

  // Close Insert-to-Question modal on Escape
  useEffect(() => {
    if (!insertOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInsertOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [insertOpen]);

  // Attach non-passive wheel listener for function zoom (prevents passive preventDefault error & page scroll)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (module !== "function") return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setViewScale((s) => Math.max(22, Math.min(160, s * factor)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [module]);

  // Search questions for standalone insert modal
  useEffect(() => {
    if (!insertOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setInsertSearching(true);
      setInsertError("");
      try {
        const params = new URLSearchParams({ page: "1", pageSize: "12" });
        if (insertQuery.trim()) params.set("q", insertQuery.trim());
        const response = await fetch(`/api/questions?${params}`, { signal: controller.signal });
        const payload = await response.json().catch(() => ({})) as { questions?: BankSearchItem[] };
        if (!controller.signal.aborted && response.ok && Array.isArray(payload.questions)) {
          setInsertCandidates(payload.questions);
        }
      } catch {
        // ignore abort
      } finally {
        if (!controller.signal.aborted) setInsertSearching(false);
      }
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [insertOpen, insertQuery]);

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
        // Choose a clean adaptive grid step (1, 2, 5, 10, 20, ...) so gridlines & ticks never collide
        const targetStep = 44 / Math.max(0.5, scale);
        const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-3, targetStep))));
        const norm = targetStep / pow10;
        const step = norm <= 1.2 ? pow10 : norm <= 2.5 ? 2 * pow10 : norm <= 5.5 ? 5 * pow10 : 10 * pow10;
        const minX = Math.floor((-cx / scale) / step) * step - step;
        const maxX = Math.ceil(((width - cx) / scale) / step) * step + step;
        const minY = Math.floor((-(height - cy) / scale) / step) * step - step;
        const maxY = Math.ceil((cy / scale) / step) * step + step;

        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = minX; gx <= maxX; gx += step) {
          const px = cx + gx * scale;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, height);
        }
        for (let gy = minY; gy <= maxY; gy += step) {
          const py = cy - gy * scale;
          ctx.moveTo(0, py);
          ctx.lineTo(width, py);
        }
        ctx.stroke();

        drawArrow(ctx, 10, cy, width - 10, cy, pal.axis, 1.5, 8);
        drawArrow(ctx, cx, height - 10, cx, 10, pal.axis, 1.5, 8);

        const formatTick = (v: number) => (Math.abs(v) < 1e-6 ? "0" : Number.isInteger(v) ? String(v) : v.toFixed(1));
        ctx.fillStyle = pal.muted;
        ctx.font = `600 11px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let gx = minX; gx <= maxX; gx += step) {
          if (Math.abs(gx) < 1e-6) continue;
          const px = cx + gx * scale;
          if (px < 18 || px > width - 22) continue;
          ctx.fillText(formatTick(gx), px, Math.min(height - 16, Math.max(4, cy + 5)));
        }
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let gy = minY; gy <= maxY; gy += step) {
          if (Math.abs(gy) < 1e-6) continue;
          const py = cy - gy * scale;
          if (py < 18 || py > height - 18) continue;
          ctx.fillText(formatTick(gy), Math.min(width - 6, Math.max(24, cx - 6)), py);
        }
        ctx.fillStyle = pal.text;
        ctx.font = `italic 600 12px Georgia, serif`;
        ctx.textAlign = "right";
        ctx.fillText("x", width - 14, Math.min(height - 18, Math.max(18, cy + 16)));
        ctx.fillText("y", Math.min(width - 10, Math.max(22, cx + 16)), 18);
      };

      const drawDot = (x: number, y: number, r: number, fill: string, stroke: string, label: string, dx = 9, dy = -9) => {
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (label) {
          ctx.fillStyle = pal.text;
          ctx.font = `700 12px Georgia, serif`;
          ctx.textAlign = "left";
          ctx.fillText(label, x + dx, y + dy);
        }
      };

      if (module === "function") {
        const cx = width / 2 - viewCenter.x * viewScale;
        const cy = height / 2 + viewCenter.y * viewScale;
        drawGrid2D(cx, cy, viewScale);

        const params = { a: paramA, b: paramB, c: paramC };
        const samples = Math.min(640, Math.max(260, Math.round(width * 0.9)));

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

        // Vertical gap indicator between f1 and f2 at x0 (great for derivative scaling!)
        if (Number.isFinite(tangentInfo.y0) && Number.isFinite(tangentInfo.y2)) {
          const px0 = cx + tangentX0 * viewScale;
          const py1 = cy - tangentInfo.y0 * viewScale;
          const py2 = cy - tangentInfo.y2 * viewScale;
          ctx.save();
          ctx.strokeStyle = pal.curves[1];
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(px0, py1);
          ctx.lineTo(px0, py2);
          ctx.stroke();
          ctx.restore();
        }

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
        const scale = Math.min(width, height) * 0.175;

        if (showSphere || showSphereDemo) {
          const centerProj = project3D(solid.sphereCenter, yaw, pitch, cx, cy, scale);
          const centerDepth = 5.4 / Math.max(1.2, 5.4 - centerProj.z * 0.72);
          const sr = solid.sphereRadius * scale * centerDepth;
          ctx.save();
          ctx.strokeStyle = pal.sphere;
          ctx.lineWidth = 1.2;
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
                yaw, pitch, cx, cy, scale
              );
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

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

        // Dynamic Circumsphere Center Demo: base circumcircle + O1->O axis + Rt△OO1A + glowing center O
        if (showSphereDemo) {
          const pO1 = project3D(sphereDemo.baseCenter, yaw, pitch, cx, cy, scale);
          const pO = project3D(sphereDemo.sphereCenter, yaw, pitch, cx, cy, scale);
          const pA = project3D(sphereDemo.anchorVertex, yaw, pitch, cx, cy, scale);

          // Base circumcircle (horizontal plane at baseCenter.z)
          if (solidKind !== "tetrahedron") {
            ctx.save();
            ctx.strokeStyle = pal.curves[1];
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            for (let i = 0; i <= 56; i++) {
              const t = (Math.PI * 2 * i) / 56;
              const bp = project3D(
                [
                  sphereDemo.baseCenter[0] + sphereDemo.baseRadius * Math.cos(t),
                  sphereDemo.baseCenter[1] + sphereDemo.baseRadius * Math.sin(t),
                  sphereDemo.baseCenter[2],
                ],
                yaw, pitch, cx, cy, scale
              );
              if (i === 0) ctx.moveTo(bp.x, bp.y);
              else ctx.lineTo(bp.x, bp.y);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
          }

          // Right triangle OO1A fill
          ctx.save();
          ctx.fillStyle = sphereDemo.outsideBase ? "rgba(235, 87, 114, 0.22)" : "rgba(255, 178, 60, 0.22)";
          ctx.beginPath();
          ctx.moveTo(pO.x, pO.y);
          ctx.lineTo(pO1.x, pO1.y);
          ctx.lineTo(pA.x, pA.y);
          ctx.closePath();
          ctx.fill();

          // Base radius r (O1 -> A)
          ctx.strokeStyle = pal.curves[1];
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(pO1.x, pO1.y);
          ctx.lineTo(pA.x, pA.y);
          ctx.stroke();

          // Vertical axis O1 -> O
          ctx.strokeStyle = sphereDemo.outsideBase ? pal.derivative : pal.tangent;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(pO1.x, pO1.y);
          ctx.lineTo(pO.x, pO.y);
          ctx.stroke();

          // Radius R (O -> A and O -> apex)
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(pO.x, pO.y);
          ctx.lineTo(pA.x, pA.y);
          if (sphereDemo.apexVertex) {
            const pApex = project3D(sphereDemo.apexVertex, yaw, pitch, cx, cy, scale);
            ctx.moveTo(pO.x, pO.y);
            ctx.lineTo(pApex.x, pApex.y);
          }
          ctx.stroke();
          ctx.restore();

          drawDot(pO1.x, pO1.y, 4.5, pal.curves[1], pal.bg, "O₁(底心)", 8, 12);
          drawDot(pO.x, pO.y, 6.5, "#ffd166", sphereDemo.outsideBase ? pal.derivative : pal.tangent, "O(球心)", 10, -8);
        }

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
      } else if (module === "hidden_circle") {
        const cx = width / 2;
        const cy = height / 2 + (hcMode === "fixed_chord" ? height * 0.12 : 0);
        const scale = hcMode === "apollonius"
          ? Math.min(
              (width * 0.44) / Math.max(apolHalfDist + 1.5, Number.isFinite(apolMetrics.radius) ? Math.abs(apolMetrics.center[0]) + apolMetrics.radius + 1.5 : 6.5),
              (height * 0.44) / Math.max(4.5, Number.isFinite(apolMetrics.radius) ? apolMetrics.radius + 1.4 : 5)
            )
          : Math.min(width, height) / Math.max(8, Math.max(chordHalf * 2.2, chordMetrics.radius * 2.1 + 1.5) * 1.45);
        drawGrid2D(cx, cy, scale);

        if (hcMode === "apollonius") {
          const ax = cx + apolMetrics.a[0] * scale, ay = cy - apolMetrics.a[1] * scale;
          const bx = cx + apolMetrics.b[0] * scale, by = cy - apolMetrics.b[1] * scale;
          const px = cx + apolMetrics.pointP[0] * scale, py = cy - apolMetrics.pointP[1] * scale;

          // Draw locus: circle or perpendicular bisector
          if (apolMetrics.isPerpBisector) {
            ctx.save();
            ctx.strokeStyle = pal.curves[0];
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(cx, 12);
            ctx.lineTo(cx, height - 12);
            ctx.stroke();
            ctx.restore();
          } else {
            const ox = cx + apolMetrics.center[0] * scale;
            const oy = cy - apolMetrics.center[1] * scale;
            const rPx = apolMetrics.radius * scale;
            ctx.save();
            ctx.strokeStyle = pal.curves[0];
            ctx.lineWidth = 2.6;
            ctx.fillStyle = pal.fillSoft;
            ctx.beginPath();
            ctx.arc(ox, oy, rPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Diameter MN dashed
            const mx = cx + apolMetrics.pointM[0] * scale, my = cy - apolMetrics.pointM[1] * scale;
            const nx = cx + apolMetrics.pointN[0] * scale, ny = cy - apolMetrics.pointN[1] * scale;
            ctx.strokeStyle = pal.curves[1];
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(nx, ny);
            ctx.stroke();
            ctx.restore();

            drawDot(ox, oy, 4.2, pal.curves[0], pal.bg, `O(${fmt(apolMetrics.center[0], 1)},0)`, 6, 16);
            drawDot(mx, my, 4, pal.curves[1], pal.bg, "M(内分)", -18, -10);
            drawDot(nx, ny, 4, pal.curves[1], pal.bg, "N(外分)", 8, -10);
          }

          // PA and PB segments
          ctx.save();
          ctx.strokeStyle = pal.tangent;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(px, py); ctx.lineTo(ax, ay);
          ctx.moveTo(px, py); ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();

          drawDot(ax, ay, 5.2, pal.derivative, pal.bg, `A(-${fmt(apolHalfDist, 1)}, 0)`, -26, 18);
          drawDot(bx, by, 5.2, pal.derivative, pal.bg, `B(${fmt(apolHalfDist, 1)}, 0)`, 6, 18);
          drawDot(px, py, 7.2, "#ffffff", pal.tangent, `P(${fmt(apolMetrics.pointP[0], 1)}, ${fmt(apolMetrics.pointP[1], 1)})`, 10, -10);
        } else {
          // Fixed chord AB + inscribed angle arc
          const ax = cx + chordMetrics.a[0] * scale, ay = cy - chordMetrics.a[1] * scale;
          const bx = cx + chordMetrics.b[0] * scale, by = cy - chordMetrics.b[1] * scale;
          const ox = cx + chordMetrics.center[0] * scale, oy = cy - chordMetrics.center[1] * scale;
          const px = cx + chordMetrics.pointP[0] * scale, py = cy - chordMetrics.pointP[1] * scale;
          const rPx = chordMetrics.radius * scale;

          // Ghost full circumcircle
          ctx.save();
          ctx.strokeStyle = pal.grid;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(ox, oy, rPx, 0, Math.PI * 2);
          ctx.stroke();

          // Highlighted upper locus arc where ∠APB = θ
          ctx.setLineDash([]);
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 3;
          ctx.beginPath();
          const steps = 90;
          for (let i = 0; i <= steps; i++) {
            const phi = chordMetrics.arcStart + ((chordMetrics.arcEnd - chordMetrics.arcStart) * i) / steps;
            const ux = cx + chordMetrics.radius * Math.cos(phi) * scale;
            const uy = cy - (chordMetrics.center[1] + chordMetrics.radius * Math.sin(phi)) * scale;
            if (i === 0) ctx.moveTo(ux, uy);
            else ctx.lineTo(ux, uy);
          }
          ctx.stroke();

          // Chord AB
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
          ctx.stroke();

          // Triangle APB
          ctx.fillStyle = pal.fillSoft;
          ctx.beginPath();
          ctx.moveTo(ax, ay); ctx.lineTo(px, py); ctx.lineTo(bx, by);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = pal.tangent;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(ax, ay); ctx.lineTo(px, py); ctx.lineTo(bx, by);
          ctx.stroke();

          // Radii OA, OB
          ctx.strokeStyle = pal.muted;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(ox, oy); ctx.lineTo(ax, ay);
          ctx.moveTo(ox, oy); ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();

          drawDot(ox, oy, 4.5, pal.curves[0], pal.bg, `O(0, ${fmt(chordMetrics.center[1], 2)})`, 8, 4);
          drawDot(ax, ay, 5.2, pal.derivative, pal.bg, "A", -18, 16);
          drawDot(bx, by, 5.2, pal.derivative, pal.bg, "B", 8, 16);
          drawDot(px, py, 7.2, "#ffffff", pal.tangent, `P (∠APB = ${fmt(chordMetrics.measuredDeg, 1)}°)`, 10, -10);
        }
      } else if (module === "prob_stats") {
        const padL = 52, padR = 26, padT = 34, padB = 46;
        const plotW = Math.max(80, width - padL - padR);
        const plotH = Math.max(80, height - padT - padB);

        if (psMode === "normal") {
          const xMin = normMu - 4 * Math.max(0.5, normSigma);
          const xMax = normMu + 4 * Math.max(0.5, normSigma);
          const peakY = normalPdf(normMu, normMu, normSigma) * 1.18;
          const toX = (xv: number) => padL + ((xv - xMin) / (xMax - xMin)) * plotW;
          const toY = (yv: number) => padT + plotH - (yv / peakY) * plotH;

          // Subtle vertical sigma gridlines
          ctx.save();
          ctx.strokeStyle = pal.grid;
          ctx.lineWidth = 1;
          for (let k = -3; k <= 3; k++) {
            const gx = toX(normMu + k * normSigma);
            ctx.beginPath();
            ctx.moveTo(gx, padT);
            ctx.lineTo(gx, padT + plotH);
            ctx.stroke();
          }
          ctx.restore();

          // Axes
          drawArrow(ctx, padL - 6, padT + plotH, padL + plotW + 10, padT + plotH, pal.axis, 1.6, 8);
          drawArrow(ctx, padL, padT + plotH + 4, padL, padT - 12, pal.axis, 1.5, 8);

          // Shaded probability region [lo, hi]
          const lo = Math.max(xMin, Math.min(normX1, normX2));
          const hi = Math.min(xMax, Math.max(normX1, normX2));
          if (hi > lo) {
            ctx.save();
            ctx.fillStyle = pal.sliceFill;
            ctx.beginPath();
            ctx.moveTo(toX(lo), padT + plotH);
            const steps = 90;
            for (let i = 0; i <= steps; i++) {
              const x = lo + ((hi - lo) * i) / steps;
              ctx.lineTo(toX(x), toY(normalPdf(x, normMu, normSigma)));
            }
            ctx.lineTo(toX(hi), padT + plotH);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          // Bell curve
          ctx.save();
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          for (let i = 0; i <= 220; i++) {
            const x = xMin + ((xMax - xMin) * i) / 220;
            const px = toX(x);
            const py = toY(normalPdf(x, normMu, normSigma));
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();

          // Mean symmetry line μ
          const muPx = toX(normMu);
          ctx.save();
          ctx.strokeStyle = pal.curves[1];
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(muPx, padT);
          ctx.lineTo(muPx, padT + plotH);
          ctx.stroke();
          ctx.restore();

          // Draggable x1, x2 boundary handles
          for (const [val, label] of [
            [normX1, `x₁=${fmt(normX1, 2)}`],
            [normX2, `x₂=${fmt(normX2, 2)}`],
          ] as Array<[number, string]>) {
            const bx = toX(val);
            const by = toY(normalPdf(val, normMu, normSigma));
            ctx.save();
            ctx.strokeStyle = pal.tangent;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(bx, padT + plotH);
            ctx.lineTo(bx, by);
            ctx.stroke();
            ctx.restore();
            drawDot(bx, padT + plotH, 6.5, "#ffffff", pal.tangent, label, -18, 22);
          }

          // Sigma tick labels
          ctx.fillStyle = pal.muted;
          ctx.font = `600 11px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = "center";
          for (let k = -3; k <= 3; k++) {
            const label = k === 0 ? `μ=${fmt(normMu, 1)}` : `${k > 0 ? "+" : ""}${k}σ`;
            ctx.fillText(label, toX(normMu + k * normSigma), padT + plotH + 34);
          }

          // Live probability badge inside chart
          ctx.fillStyle = pal.text;
          ctx.font = `700 14px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(`P(${fmt(Math.min(normX1, normX2), 2)} ≤ X ≤ ${fmt(Math.max(normX1, normX2), 2)}) = ${(normProb * 100).toFixed(2)}%`, toX((lo + hi) / 2), Math.max(padT + 16, toY(normalPdf((lo + hi) / 2, normMu, normSigma)) - 14));
        } else {
          // Frequency Distribution Histogram (interactive draggable bar tops!)
          const n = histInfo.frequencies.length;
          const maxDensity = Math.max(0.035, ...histInfo.densities) * 1.25;
          const xMin = HIST_EDGES[0];
          const xMax = HIST_EDGES[n];
          const toX = (xv: number) => padL + ((xv - xMin) / (xMax - xMin)) * plotW;
          const toY = (d: number) => padT + plotH - (d / maxDensity) * plotH;

          // Horizontal gridlines
          ctx.save();
          ctx.strokeStyle = pal.grid;
          ctx.lineWidth = 1;
          for (let g = 1; g <= 4; g++) {
            const yVal = (maxDensity * g) / 5;
            const gy = toY(yVal);
            ctx.beginPath();
            ctx.moveTo(padL, gy);
            ctx.lineTo(padL + plotW, gy);
            ctx.stroke();
            ctx.fillStyle = pal.muted;
            ctx.font = `600 10.5px ui-monospace, monospace`;
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";
            ctx.fillText(yVal.toFixed(3), padL - 6, gy);
          }
          ctx.restore();

          // Bars
          for (let i = 0; i < n; i++) {
            const x0 = toX(HIST_EDGES[i]);
            const x1 = toX(HIST_EDGES[i + 1]);
            const yTop = toY(histInfo.densities[i]);
            const barH = padT + plotH - yTop;
            ctx.fillStyle = pal.sliceFill;
            ctx.strokeStyle = pal.curves[0];
            ctx.lineWidth = 2;
            ctx.fillRect(x0 + 1, yTop, Math.max(2, x1 - x0 - 2), barH);
            ctx.strokeRect(x0 + 1, yTop, Math.max(2, x1 - x0 - 2), barH);

            // Drag handle pill on top of each bar
            ctx.fillStyle = "#ffffff";
            ctx.strokeStyle = pal.curves[0];
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc((x0 + x1) / 2, yTop, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Frequency % label inside/above bar
            ctx.fillStyle = pal.text;
            ctx.font = `700 11px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.textAlign = "center";
            ctx.fillText(`${(histInfo.frequencies[i] * 100).toFixed(1)}%`, (x0 + x1) / 2, Math.max(padT + 10, yTop - 11));
          }

          // Axes
          drawArrow(ctx, padL - 4, padT + plotH, padL + plotW + 10, padT + plotH, pal.axis, 1.6, 8);
          drawArrow(ctx, padL, padT + plotH + 4, padL, padT - 12, pal.axis, 1.5, 8);

          // X edge ticks
          ctx.fillStyle = pal.muted;
          ctx.font = `600 11px ui-monospace, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          for (const edge of HIST_EDGES) {
            ctx.fillText(String(edge), toX(edge), padT + plotH + 8);
          }

          // Vertical markers for Mean, Median, and p-th Percentile
          const markers = [
            { x: histInfo.mean, label: `均值 ${fmt(histInfo.mean, 1)}`, color: pal.curves[1], dy: 4 },
            { x: histInfo.median, label: `中位数 ${fmt(histInfo.median, 1)}`, color: pal.derivative, dy: 20 },
            { x: histInfo.percentileValue, label: `P${histPercentile} ${fmt(histInfo.percentileValue, 1)}`, color: pal.tangent, dy: 36 },
          ];
          for (const m of markers) {
            const mx = toX(m.x);
            ctx.save();
            ctx.strokeStyle = m.color;
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(mx, padT);
            ctx.lineTo(mx, padT + plotH);
            ctx.stroke();
            ctx.fillStyle = m.color;
            ctx.font = `700 11px -apple-system, BlinkMacSystemFont, sans-serif`;
            ctx.textAlign = mx > width * 0.72 ? "right" : "left";
            ctx.fillText(m.label, mx + (mx > width * 0.72 ? -5 : 5), padT + m.dy);
            ctx.restore();
          }
          ctx.fillStyle = pal.muted;
          ctx.font = `600 11px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = "left";
          ctx.fillText("频率/组距", padL + 6, padT - 16);
        }
      } else {
        // Module 4: Trig Unit Circle OR 2D Vectors
        if (tvMode === "unit_circle") {
          const r = Math.min(width * 0.19, height * 0.34);
          const ccx = width * 0.27;
          const ccy = height * 0.5;
          const waveStartX = ccx + r + Math.max(36, width * 0.05);
          const waveWidth = Math.max(120, width - waveStartX - 24);

          drawArrow(ctx, ccx - r * 1.32, ccy, ccx + r * 1.32, ccy, pal.axis, 1.3, 7);
          drawArrow(ctx, ccx, ccy + r * 1.32, ccx, ccy - r * 1.32, pal.axis, 1.3, 7);
          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ccx, ccy, r, 0, Math.PI * 2);
          ctx.stroke();

          const px = ccx + r * Math.cos(unitAngle);
          const py = ccy - r * Math.sin(unitAngle);

          ctx.fillStyle = pal.fillSoft;
          ctx.beginPath();
          ctx.moveTo(ccx, ccy);
          ctx.arc(ccx, ccy, r * 0.32, -unitAngle, 0, false);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = pal.curves[0];
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(ccx, ccy); ctx.lineTo(px, ccy); ctx.stroke();

          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(px, ccy); ctx.lineTo(px, py); ctx.stroke();

          ctx.strokeStyle = pal.text;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(ccx, ccy); ctx.lineTo(px, py); ctx.stroke();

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

          drawArrow(ctx, waveStartX - 10, ccy, waveStartX + waveWidth + 10, ccy, pal.axis, 1.3, 7);
          drawArrow(ctx, waveStartX, ccy + r * 1.32, waveStartX, ccy - r * 1.32, pal.axis, 1.3, 7);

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

          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = pal.derivative;
          ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.arc(px, py, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(curWX, curWY, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          const cx = width / 2;
          const cy = height / 2;
          const scale = Math.min(width, height) / 13;
          drawGrid2D(cx, cy, scale);

          const ax = cx + vecA[0] * scale, ay = cy - vecA[1] * scale;
          const bx = cx + vecB[0] * scale, by = cy - vecB[1] * scale;
          const sx = cx + (vecA[0] + vecB[0]) * scale;
          const sy = cy - (vecA[1] + vecB[1]) * scale;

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
    appearance, module, fnExprs, paramA, paramB, paramC, tangentX0, tangentInfo,
    showDeriv, showIntegral, intX1, intX2, viewCenter, viewScale,
    conicKind, conicA, conicB, conicP, conicMetrics,
    solid, solidKind, sphereDemo, yaw, pitch, slicePoly, showAxes3D, showSphere, showSphereDemo,
    tvMode, unitAngle, vecA, vecB,
    hcMode, apolHalfDist, apolK, apolMetrics, chordHalf, chordAngleDeg, chordMetrics,
    psMode, normMu, normSigma, normX1, normX2, normProb, histInfo, histPercentile,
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
    } else if (module === "hidden_circle") {
      if (hcMode === "apollonius") {
        setApolPlaying(false);
        const scale = Math.min(
          (rect.width * 0.44) / Math.max(apolHalfDist + 1.5, Number.isFinite(apolMetrics.radius) ? Math.abs(apolMetrics.center[0]) + apolMetrics.radius + 1.5 : 6.5),
          (rect.height * 0.44) / Math.max(4.5, Number.isFinite(apolMetrics.radius) ? apolMetrics.radius + 1.4 : 5)
        );
        const ox = rect.width / 2 + apolMetrics.center[0] * scale;
        const oy = rect.height / 2 - apolMetrics.center[1] * scale;
        dragRef.current = { kind: "apol_p", startX: px, startY: py, originX: ox, originY: oy };
      } else {
        const span = Math.max(chordHalf * 2.2, chordMetrics.radius * 2.1 + 1.5);
        const scale = Math.min(rect.width, rect.height) / Math.max(8, span * 1.45);
        const cx = rect.width / 2;
        const cy = rect.height / 2 + rect.height * 0.12;
        const ox = cx + chordMetrics.center[0] * scale;
        const oy = cy - chordMetrics.center[1] * scale;
        dragRef.current = { kind: "chord_p", startX: px, startY: py, originX: ox, originY: oy };
      }
    } else if (module === "prob_stats") {
      const padL = 52, padR = 26, padT = 34, padB = 46;
      const plotW = Math.max(80, rect.width - padL - padR);
      if (psMode === "normal") {
        const xMin = normMu - 4 * Math.max(0.5, normSigma);
        const xMax = normMu + 4 * Math.max(0.5, normSigma);
        const toX = (xv: number) => padL + ((xv - xMin) / (xMax - xMin)) * plotW;
        const d1 = Math.abs(px - toX(normX1));
        const d2 = Math.abs(px - toX(normX2));
        dragRef.current = { kind: d1 <= d2 ? "norm_x1" : "norm_x2", startX: px, startY: py, originX: padL, originY: plotW };
      } else {
        const n = histWeights.length;
        const idx = Math.floor(((px - padL) / plotW) * n);
        if (idx >= 0 && idx < n) {
          dragRef.current = { kind: "hist_bar", startX: px, startY: py, originX: padT, originY: Math.max(80, rect.height - padT - padB), barIndex: idx };
        }
      }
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
      setConicTheta(Math.atan2(-(py - d.originY), px - d.originX));
    } else if (d.kind === "solid") {
      setYaw(d.originX + (px - d.startX) * 0.012);
      setPitch(Math.max(-1.45, Math.min(1.45, d.originY + (py - d.startY) * 0.01)));
    } else if (d.kind === "apol_p") {
      if (apolMetrics.isPerpBisector) {
        const span = Math.max(apolHalfDist * 2.4, 8);
        const scale = Math.min(rect.width, rect.height) / Math.max(8, span * 1.45);
        const maxSlide = Math.max(2.5, apolHalfDist * 1.6);
        const worldY = (d.originY - py) / scale;
        const clampedSin = Math.max(-1, Math.min(1, worldY / maxSlide));
        setApolTheta(Math.asin(clampedSin));
      } else {
        setApolTheta(Math.atan2(-(py - d.originY), px - d.originX));
      }
    } else if (d.kind === "chord_p") {
      let phi = Math.atan2(-(py - d.originY), px - d.originX);
      while (phi < chordMetrics.arcStart - Math.PI) phi += Math.PI * 2;
      while (phi > chordMetrics.arcEnd + Math.PI) phi -= Math.PI * 2;
      const ratio = (phi - chordMetrics.arcStart) / Math.max(1e-4, chordMetrics.arcEnd - chordMetrics.arcStart);
      setChordT(Number(Math.max(0.06, Math.min(0.94, ratio)).toFixed(2)));
    } else if (d.kind === "norm_x1" || d.kind === "norm_x2") {
      const xMin = normMu - 4 * Math.max(0.5, normSigma);
      const xMax = normMu + 4 * Math.max(0.5, normSigma);
      const val = Number((xMin + Math.max(0, Math.min(1, (px - d.originX) / d.originY)) * (xMax - xMin)).toFixed(2));
      if (d.kind === "norm_x1") setNormX1(val);
      else setNormX2(val);
    } else if (d.kind === "hist_bar" && typeof d.barIndex === "number") {
      const frac = Math.max(0.03, Math.min(0.95, 1 - (py - d.originX) / d.originY));
      const barIdx = d.barIndex;
      setHistWeights((prev) => prev.map((w, idx) => (idx === barIdx ? Number((frac * 0.5).toFixed(3)) : w)));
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

  const resetView = () => {
    if (module === "function") {
      setViewCenter({ x: 0, y: 0 });
      setViewScale(54);
    } else if (module === "solid3d") {
      setYaw(0.68);
      setPitch(0.46);
      setSolidScale(1.2);
      setSolidHeight(1.45);
    } else if (module === "hidden_circle") {
      setApolHalfDist(2.0);
      setApolK(2.0);
      setApolTheta(1.05);
      setChordHalf(2.4);
      setChordAngleDeg(60);
      setChordT(0.55);
    } else if (module === "conic") {
      setConicA(3.2);
      setConicB(2.1);
      setConicP(2.0);
      setConicTheta(0.95);
    } else if (module === "prob_stats") {
      setNormMu(0);
      setNormSigma(1);
      setNormX1(-1);
      setNormX2(1);
      setHistWeights([0.08, 0.14, 0.24, 0.28, 0.17, 0.09]);
      setHistPercentile(75);
    } else {
      setUnitAngle(0.85);
      setVecA([3, 2]);
      setVecB([1.5, 3]);
    }
  };

  const applyPreset = (id: string) => {
    const p = FN_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setActivePresetId(p.id);
    setAnimParam(null);
    setFnExprs([...p.exprs] as [string, string, string]);
    setParamA(p.a);
    setParamB(p.b);
    setParamC(p.c);
    setTangentX0(p.x0);
    setViewCenter({ x: 0, y: 0 });
  };

  const activePreset = FN_PRESETS.find((p) => p.id === activePresetId);
  const rootClass = `math-lab-root${compact ? " is-compact" : ""}${forcedTheme ? ` theme-${forcedTheme}` : ""}`;

  return (
    <section className={rootClass} aria-label="动态数学画板">
      <header className="math-lab-header">
        <div className="math-lab-title">
          <Compass size={compact ? 17 : 21} />
          {compact ? <h2>动态画板 2.0</h2> : <h1>动态数学画板 2.0</h1>}
          <span className="math-lab-badge">压轴模型库 · 一键插图</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <nav className="math-lab-tabs" aria-label="画板模块">
            <button type="button" className={`math-lab-tab${module === "function" ? " active" : ""}`} onClick={() => setModule("function")}>
              <TrendingUp size={13} /> 函数/放缩
            </button>
            <button type="button" className={`math-lab-tab${module === "hidden_circle" ? " active" : ""}`} onClick={() => setModule("hidden_circle")}>
              <CircleDot size={13} /> 隐圆/阿氏圆
            </button>
            <button type="button" className={`math-lab-tab${module === "conic" ? " active" : ""}`} onClick={() => setModule("conic")}>
              <Orbit size={13} /> 圆锥曲线
            </button>
            <button type="button" className={`math-lab-tab${module === "solid3d" ? " active" : ""}`} onClick={() => setModule("solid3d")}>
              <Box size={13} /> 3D 外接球
            </button>
            <button type="button" className={`math-lab-tab${module === "prob_stats" ? " active" : ""}`} onClick={() => setModule("prob_stats")}>
              <BarChart3 size={13} /> 正态/直方图
            </button>
            <button type="button" className={`math-lab-tab${module === "trig_vector" ? " active" : ""}`} onClick={() => setModule("trig_vector")}>
              <Move size={13} /> 三角/向量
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
                <div className="ml-section-title">高考压轴：导数放缩与同构</div>
                <div className="ml-chip-row">
                  {FN_PRESETS.filter((p) => p.group === "gaokao").map((p) => (
                    <button key={p.id} type="button" className={`ml-chip${activePresetId === p.id ? " active" : ""}`} onClick={() => applyPreset(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="ml-section-title" style={{ marginTop: 4 }}>基础经典函数</div>
                <div className="ml-chip-row">
                  {FN_PRESETS.filter((p) => p.group === "classic").map((p) => (
                    <button key={p.id} type="button" className={`ml-chip${activePresetId === p.id ? " active" : ""}`} onClick={() => applyPreset(p.id)}>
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
                      placeholder={i === 0 ? "如 exp(x)" : "留空隐藏"}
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
                <div><strong>导数斜率：</strong><MathText text={`$k = f_1'(x_0) = ${fmt(tangentInfo.k)}$`} /></div>
                {Number.isFinite(tangentInfo.gap) && (
                  <div><strong>放缩差值：</strong><MathText text={`$f_1(x_0) - f_2(x_0) = ${fmt(tangentInfo.gap, 3)}$`} /></div>
                )}
                {showIntegral && (
                  <div><strong>定积分：</strong><MathText text={`$\\int_{${fmt(Math.min(intX1, intX2), 1)}}^{${fmt(Math.max(intX1, intX2), 1)}} f_1(x)\\,dx = ${fmt(integralVal, 3)}$`} /></div>
                )}
                {activePreset?.note && <div className="ml-note-tip">{activePreset.note}</div>}
              </div>
            </>
          )}

          {module === "hidden_circle" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">压轴隐圆模型</div>
                <div className="ml-chip-row">
                  <button type="button" className={`ml-chip${hcMode === "apollonius" ? " active" : ""}`} onClick={() => setHcMode("apollonius")}>
                    阿波罗尼斯圆（阿氏圆）
                  </button>
                  <button type="button" className={`ml-chip${hcMode === "fixed_chord" ? " active" : ""}`} onClick={() => setHcMode("fixed_chord")}>
                    定弦定角隐圆
                  </button>
                </div>
              </div>

              {hcMode === "apollonius" ? (
                <>
                  <div className="ml-section">
                    <div className="ml-section-title">比值 k = |PA| / |PB| 与定点距</div>
                    <div className="ml-slider-row no-play">
                      <strong>k</strong>
                      <input type="range" min={0.4} max={3.0} step={0.05} value={apolK} onChange={(e) => setApolK(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(apolK, 2)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>半距</strong>
                      <input type="range" min={1.0} max={3.5} step={0.1} value={apolHalfDist} onChange={(e) => setApolHalfDist(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(apolHalfDist, 1)}</span>
                    </div>
                    <div className="ml-slider-row">
                      <strong>动点</strong>
                      <input type="range" min={0} max={6.28} step={0.02} value={((apolTheta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)} onChange={(e) => setApolTheta(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(apolTheta, 2)}</span>
                      <button type="button" className={`ml-icon-btn${apolPlaying ? " active" : ""}`} onClick={() => setApolPlaying((v) => !v)} title="动点巡航">
                        {apolPlaying ? <Pause size={12} /> : <Play size={12} />}
                      </button>
                    </div>
                  </div>
                  <div className="ml-readout-card">
                    <div><strong>实时验证：</strong><MathText text={`$\\frac{|PA|}{|PB|} = \\frac{${fmt(apolMetrics.pa)}}{${fmt(apolMetrics.pb)}} = ${fmt(apolMetrics.ratio, 3)}$`} /></div>
                    {apolMetrics.isPerpBisector ? (
                      <div><strong>轨迹退化：</strong>k = 1 时退化为线段 AB 的垂直平分线 x = 0</div>
                    ) : (
                      <>
                        <div><strong>阿氏圆圆心：</strong><MathText text={`$O(${fmt(apolMetrics.center[0], 2)}, 0)$`} /></div>
                        <div><strong>阿氏圆半径：</strong><MathText text={`$R = \\frac{k|AB|}{|k^2-1|} = ${fmt(apolMetrics.radius, 2)}$`} /></div>
                        <div className="ml-note-tip">内分点 M 与外分点 N 构成阿氏圆直径；求 |PA|+k|PC| 最值常借助相似转换！</div>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="ml-section">
                    <div className="ml-section-title">定弦长与圆周角 ∠APB</div>
                    <div className="ml-slider-row no-play">
                      <strong>∠P</strong>
                      <input type="range" min={30} max={150} step={1} value={chordAngleDeg} onChange={(e) => setChordAngleDeg(Number(e.target.value))} />
                      <span className="ml-slider-val">{chordAngleDeg}°</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>半弦</strong>
                      <input type="range" min={1.0} max={3.6} step={0.1} value={chordHalf} onChange={(e) => setChordHalf(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(chordHalf, 1)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>滑点</strong>
                      <input type="range" min={0.08} max={0.92} step={0.01} value={chordT} onChange={(e) => setChordT(Number(e.target.value))} />
                      <span className="ml-slider-val">{Math.round(chordT * 100)}%</span>
                    </div>
                    <div className="ml-chip-row">
                      {[45, 60, 90, 120].map((deg) => (
                        <button key={deg} type="button" className={`ml-chip${chordAngleDeg === deg ? " active" : ""}`} onClick={() => setChordAngleDeg(deg)}>
                          {deg}°{deg === 90 ? " (直径圆)" : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ml-readout-card">
                    <div><strong>圆周角恒定：</strong><MathText text={`$\\angle APB = ${fmt(chordMetrics.measuredDeg, 1)}^\\circ$`} /></div>
                    <div><strong>隐圆半径：</strong><MathText text={`$R = \\frac{|AB|}{2\\sin\\theta} = ${fmt(chordMetrics.radius, 2)}$`} /></div>
                    <div><strong>圆心坐标：</strong><MathText text={`$O(0,\\ ${fmt(chordMetrics.center[1], 2)})$`} /></div>
                    <div className="ml-note-tip">∠APB = 90° 时即为以 AB 为直径的泰勒斯圆；钝角时圆心位于弦下方！</div>
                  </div>
                </>
              )}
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
                <div className="ml-section-title">经典立体与外接球模型</div>
                <div className="ml-chip-row">
                  {SOLID_LIST.map((s) => (
                    <button key={s.id} type="button" className={`ml-chip${solidKind === s.id ? " active" : ""}`} onClick={() => setSolidKind(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ml-section">
                <div className="ml-section-title">外接球球心动态定位（调高观察球心上下移动！）</div>
                <label className="ml-check">
                  <input
                    type="checkbox"
                    checked={showSphereDemo}
                    onChange={(e) => {
                      setShowSphereDemo(e.target.checked);
                      if (e.target.checked) setShowSphere(true);
                    }}
                  />
                  高亮底心 O₁、垂线轴与球心 O（Rt△OO₁A）
                </label>
                <div className="ml-slider-row no-play">
                  <span>高度</span>
                  <input type="range" min={0.55} max={2.4} step={0.05} value={solidHeight} onChange={(e) => setSolidHeight(Number(e.target.value))} />
                  <span className="ml-slider-val">{fmt(solidHeight, 2)}</span>
                </div>
                <div className="ml-slider-row no-play">
                  <span>底面</span>
                  <input type="range" min={0.75} max={1.6} step={0.05} value={solidScale} onChange={(e) => setSolidScale(Number(e.target.value))} />
                  <span className="ml-slider-val">{fmt(solidScale, 2)}</span>
                </div>
              </div>

              <div className="ml-section">
                <div className="ml-section-title">动态截面与辅助线</div>
                <label className="ml-check">
                  <input type="checkbox" checked={showSlice} onChange={(e) => setShowSlice(e.target.checked)} />
                  动态平面截面（拖 d 可切出三/四/五/六边形）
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
                  显示外接球经纬网格
                </label>
              </div>

              <div className="ml-readout-card">
                <div><strong>外接球半径：</strong><MathText text={`$R \\approx ${fmt(sphereDemo.sphereRadius, 2)},\\ r_{\\text{底}} \\approx ${fmt(sphereDemo.baseRadius, 2)}$`} /></div>
                <div><strong>球心距底面：</strong><MathText text={`$OO_1 = ${fmt(sphereDemo.centerOffsetZ, 2)}$`} />{sphereDemo.outsideBase ? "（球心在底面外！）" : ""}</div>
                <div><MathText text={`$${sphereDemo.formulaLatex}$`} /></div>
                <div className="ml-note-tip">{sphereDemo.tip}</div>
              </div>
            </>
          )}

          {module === "prob_stats" && (
            <>
              <div className="ml-section">
                <div className="ml-section-title">新高考概率统计交互</div>
                <div className="ml-chip-row">
                  <button type="button" className={`ml-chip${psMode === "normal" ? " active" : ""}`} onClick={() => setPsMode("normal")}>
                    正态分布 N(μ, σ²)
                  </button>
                  <button type="button" className={`ml-chip${psMode === "histogram" ? " active" : ""}`} onClick={() => setPsMode("histogram")}>
                    频率分布直方图
                  </button>
                </div>
              </div>

              {psMode === "normal" ? (
                <>
                  <div className="ml-section">
                    <div className="ml-section-title">3σ 原则快捷区间</div>
                    <div className="ml-chip-row">
                      {([1, 2, 3] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className="ml-chip"
                          onClick={() => {
                            setNormX1(Number((normMu - k * normSigma).toFixed(2)));
                            setNormX2(Number((normMu + k * normSigma).toFixed(2)));
                          }}
                        >
                          μ ± {k}σ
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ml-section">
                    <div className="ml-slider-row no-play">
                      <strong>μ</strong>
                      <input type="range" min={-3} max={3} step={0.1} value={normMu} onChange={(e) => {
                        const nextMu = Number(e.target.value);
                        const delta = nextMu - normMu;
                        setNormMu(nextMu);
                        setNormX1((v) => Number((v + delta).toFixed(2)));
                        setNormX2((v) => Number((v + delta).toFixed(2)));
                      }} />
                      <span className="ml-slider-val">{fmt(normMu, 1)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>σ</strong>
                      <input type="range" min={0.4} max={2.5} step={0.05} value={normSigma} onChange={(e) => {
                        const nextSigma = Number(e.target.value);
                        const lo = normMu - 3.8 * nextSigma;
                        const hi = normMu + 3.8 * nextSigma;
                        setNormSigma(nextSigma);
                        setNormX1((v) => Number(Math.max(lo, Math.min(hi, v)).toFixed(2)));
                        setNormX2((v) => Number(Math.max(lo, Math.min(hi, v)).toFixed(2)));
                      }} />
                      <span className="ml-slider-val">{fmt(normSigma, 2)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>x₁</strong>
                      <input type="range" min={normMu - 4 * normSigma} max={normMu + 4 * normSigma} step={0.05} value={normX1} onChange={(e) => setNormX1(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(normX1, 2)}</span>
                    </div>
                    <div className="ml-slider-row no-play">
                      <strong>x₂</strong>
                      <input type="range" min={normMu - 4 * normSigma} max={normMu + 4 * normSigma} step={0.05} value={normX2} onChange={(e) => setNormX2(Number(e.target.value))} />
                      <span className="ml-slider-val">{fmt(normX2, 2)}</span>
                    </div>
                  </div>
                  <div className="ml-readout-card">
                    <div><strong>区间概率：</strong><MathText text={`$P(${fmt(Math.min(normX1, normX2), 2)} \\le X \\le ${fmt(Math.max(normX1, normX2), 2)}) = ${(normProb * 100).toFixed(2)}\\%$`} /></div>
                    <div><strong>密度峰值：</strong><MathText text={`$f(\\mu) = \\frac{1}{\\sqrt{2\\pi}\\sigma} = ${fmt(normalPdf(normMu, normMu, normSigma), 3)}$`} /></div>
                    <div className="ml-note-tip">σ 越小曲线越「瘦高」（数据越集中），μ 决定对称轴位置。可直接拖动横轴上的 x₁、x₂ 端点！</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="ml-section">
                    <div className="ml-section-title">百分位数与分布预设</div>
                    <div className="ml-slider-row no-play">
                      <strong>Pₙ</strong>
                      <input type="range" min={10} max={95} step={5} value={histPercentile} onChange={(e) => setHistPercentile(Number(e.target.value))} />
                      <span className="ml-slider-val">{histPercentile}%</span>
                    </div>
                    <div className="ml-chip-row">
                      <button type="button" className="ml-chip" onClick={() => setHistWeights([0.08, 0.14, 0.24, 0.28, 0.17, 0.09])}>标准单峰</button>
                      <button type="button" className="ml-chip" onClick={() => setHistWeights([0.04, 0.08, 0.15, 0.26, 0.30, 0.17])}>左偏高分</button>
                      <button type="button" className="ml-chip" onClick={() => setHistWeights([0.22, 0.28, 0.20, 0.14, 0.10, 0.06])}>右偏拉尾</button>
                    </div>
                  </div>
                  <div className="ml-readout-card">
                    <div><strong>估计平均数：</strong><MathText text={`$\\bar{x} = ${fmt(histInfo.mean, 2)}$`} /></div>
                    <div><strong>中位数（P50）：</strong><MathText text={`$M = ${fmt(histInfo.median, 2)}$`} /></div>
                    <div><strong>第 {histPercentile} 百分位数：</strong><MathText text={`$P_{${histPercentile}} = ${fmt(histInfo.percentileValue, 2)}$`} /></div>
                    <div><strong>估计标准差：</strong><MathText text={`$s = ${fmt(histInfo.stdDev, 2)}\\ (s^2 = ${fmt(histInfo.variance, 1)})$`} /></div>
                    <div className="ml-note-tip">直接按住任意矩形柱顶白圆点上下拖拽，总面积自动归一化保持为 1！</div>
                  </div>
                </>
              )}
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
                {solidSpin ? <Pause size={12} /> : <Play size={12} />} {solidSpin ? "暂停" : "旋转"}
              </button>
            )}
            <button type="button" className="ml-hud-btn" onClick={resetView} title="重置当前模块参数与视角">
              <RotateCcw size={12} /> 重置
            </button>
            <button type="button" className="ml-hud-btn" onClick={downloadHdImage} title="导出高清 PNG 图片">
              <Download size={12} /> 导出高清图
            </button>
            <button type="button" className="ml-hud-btn" onClick={() => void copyCanvasImage()} title="复制图片到剪贴板，可直接粘贴到 Word/PPT/讲义">
              <Copy size={12} /> 复制插图
            </button>
            {questionId ? (
              <button
                type="button"
                className="ml-hud-btn active"
                disabled={Boolean(insertSavingId)}
                onClick={() => void attachToQuestion(questionId, "answer")}
                title={`一键保存到当前题（${questionLabel || "本题"}）的解析配图`}
              >
                {insertSavingId ? <LoaderCircle size={12} className="spin" /> : <ImagePlus size={12} />} 插入本题解析图
              </button>
            ) : (
              <button type="button" className="ml-hud-btn active" onClick={() => setInsertOpen(true)} title="把当前画板截图直接挂到题库某道题的题图或解析图">
                <ImagePlus size={12} /> 插入题库
              </button>
            )}
          </div>

          {toast && <div className="ml-toast" role="status">{toast}</div>}

          <canvas
            ref={canvasRef}
            className="math-lab-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          <div className="math-lab-hint">
            {module === "function" && "拖白圈切点 P 看切线与放缩差值 · 滚轮缩放 · 拖空白平移"}
            {module === "hidden_circle" && (hcMode === "apollonius" ? "拖动动点 P 验证 |PA|/|PB| 恒等于 k" : "左右拖动动点 P 观察圆周角 ∠APB 始终不变")}
            {module === "conic" && "直接拖动曲线上的点 P 验证圆锥曲线定义"}
            {module === "solid3d" && "按住画面 360° 自由拖拽旋转立体图形，勾选外接球球心看 Rt△OO₁A"}
            {module === "prob_stats" && (psMode === "normal" ? "左右拖动横轴上的 x₁ / x₂ 端点实时积分求概率" : "直接上下拖动各矩形顶部白点实时调整直方图")}
            {module === "trig_vector" && (tvMode === "unit_circle" ? "拖动单位圆点联动右侧正余弦波" : "拖动向量 a、b 箭头实时观察平行四边形法则与投影")}
          </div>
        </div>
      </div>

      {insertOpen && (
        <div className="ml-modal-backdrop" onClick={() => setInsertOpen(false)}>
          <div className="ml-modal" role="dialog" aria-modal="true" aria-label="插入画板图片到题库" onClick={(e) => e.stopPropagation()}>
            <header className="ml-modal-head">
              <h3><ImagePlus size={16} /> 将当前画板高清图插入题库题目</h3>
              <button type="button" className="ml-icon-btn" onClick={() => setInsertOpen(false)} aria-label="关闭"><X size={14} /></button>
            </header>
            <div className="ml-modal-body">
              <div className="ml-modal-row">
                <label className="ml-modal-field">
                  <span>图片用途</span>
                  <div className="ml-chip-row">
                    <button type="button" className={`ml-chip${insertRole === "question" ? " active" : ""}`} onClick={() => setInsertRole("question")}>作为题图（随题面导出）</button>
                    <button type="button" className={`ml-chip${insertRole === "answer" ? " active" : ""}`} onClick={() => setInsertRole("answer")}>作为解析图（仅教师版/解析可见）</button>
                  </div>
                </label>
                <label className="ml-modal-field">
                  <span>图注标题（可选）</span>
                  <input
                    className="ml-fn-input"
                    value={insertCaption}
                    onChange={(e) => setInsertCaption(e.target.value)}
                    placeholder="留空自动填入当前数学模型名称与参数"
                  />
                </label>
              </div>

              <div className="ml-modal-search">
                <Search size={14} />
                <input
                  value={insertQuery}
                  onChange={(e) => setInsertQuery(e.target.value)}
                  placeholder="搜索题库题干、知识点或试卷名…"
                  autoFocus
                />
                {insertSearching && <LoaderCircle size={14} className="spin" />}
              </div>

              {insertError && <p className="ml-modal-error" role="alert">{insertError}</p>}

              <div className="ml-modal-list">
                {insertCandidates.length === 0 && !insertSearching && (
                  <p className="ml-modal-empty">未找到匹配的已入库题目，可先用「复制插图」直接粘贴到 Word / PPT 或随手录新题。</p>
                )}
                {insertCandidates.map((q) => (
                  <div key={q.id} className="ml-modal-item">
                    <div className="ml-modal-item-info">
                      <strong>第 {q.number} 题 · {q.source.documentName}</strong>
                      <p>{q.stem.slice(0, 88)}{q.stem.length > 88 ? "…" : ""}</p>
                    </div>
                    <button
                      type="button"
                      className="ml-chip active"
                      disabled={Boolean(insertSavingId)}
                      onClick={() => void attachToQuestion(q.id, insertRole)}
                    >
                      {insertSavingId === q.id ? <LoaderCircle size={12} className="spin" /> : <Check size={12} />} 插入
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
