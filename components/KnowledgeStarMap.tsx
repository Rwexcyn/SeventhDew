"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  Compass,
  LibraryBig,
  LoaderCircle,
  Maximize2,
  Minus,
  PenTool,
  Plus,
  RefreshCcw,
  Search,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import { stageLabel } from "../lib/education-taxonomy";
import type { KnowledgeStarMapData, StarNode } from "../lib/knowledge-map";
import { inferMathLabModule } from "../lib/math-lab";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import type { QuestionType } from "../lib/types";
import { useEducationScope } from "./AppShell";
import { MathText } from "./MathText";

const LessonMindmapBoard = dynamic(
  () => import("./LessonMindmapBoard").then((m) => m.LessonMindmapBoard),
  { ssr: false },
);

const glowAlphaCache = new Map<string, string>();
function glowWithAlpha(glow: string, alphaText: string): string {
  const key = `${glow}|${alphaText}`;
  const cached = glowAlphaCache.get(key);
  if (cached) return cached;
  const next = glow.replace(/0\.\d+\)/, `${alphaText})`);
  if (glowAlphaCache.size > 512) glowAlphaCache.clear();
  glowAlphaCache.set(key, next);
  return next;
}

type BgStar = { x: number; y: number; r: number; phase: number; speed: number; alpha: number };

function generateBackgroundStars(count: number): BgStar[] {
  const stars: BgStar[] = [];
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 0.6 + rand() * 1.4,
      phase: rand() * Math.PI * 2,
      speed: 0.6 + rand() * 1.6,
      alpha: 0.18 + rand() * 0.45,
    });
  }
  return stars;
}

const BG_STARS = generateBackgroundStars(130);

export function KnowledgeStarMap({
  initialView = "starmap",
  initialLessonParam = null,
}: {
  initialView?: "starmap" | "mindmap";
  initialLessonParam?: string | null;
} = {}) {
  const { subject, stage } = useEducationScope();
  const [viewMode, setViewMode] = useState<"starmap" | "mindmap">(initialView);
  const [initialLessonId, setInitialLessonId] = useState<string | null>(initialLessonParam);
  const [prevInitialProps, setPrevInitialProps] = useState({ initialView, initialLessonParam });
  if (
    prevInitialProps.initialView !== initialView ||
    prevInitialProps.initialLessonParam !== initialLessonParam
  ) {
    setPrevInitialProps({ initialView, initialLessonParam });
    setViewMode(initialView);
    if (initialLessonParam) setInitialLessonId(initialLessonParam);
  }
  const [data, setData] = useState<KnowledgeStarMapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [constellationFilter, setConstellationFilter] = useState<string>("all");
  const [onlyLit, setOnlyLit] = useState(false);
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [searchText, setSearchText] = useState("");

  // Camera state (world center offset + zoom scale)
  const camRef = useRef({ x: 0, y: 0, zoom: 0.78, targetX: 0, targetY: 0, targetZoom: 0.78 });
  const [zoomPercent, setZoomPercent] = useState(78);
  const dragRef = useRef<null | { startX: number; startY: number; camX: number; camY: number; moved: boolean }>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const requestDrawRef = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ subject, stage });
      const res = await fetch(`/api/knowledge-map?${params}`, { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload) throw new Error(payload?.error || `请求失败（${res.status}）`);
      const mapData = payload as KnowledgeStarMapData;
      setData(mapData);
      // Auto-select brightest star on initial load for immediate visual richness
      const firstStar = [...mapData.stars].sort((a, b) => b.totalCount - a.totalCount)[0] ?? null;
      setSelectedId((prev) => (prev && mapData.stars.some((s) => s.id === prev) ? prev : firstStar?.id ?? null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "星图加载失败");
    } finally {
      setLoading(false);
    }
  }, [subject, stage]);

  // Keep viewMode & lesson selection synchronized with client URL changes
  useEffect(() => {
    const syncFromUrl = () => {
      const sp = new URLSearchParams(window.location.search);
      const lessonParam = sp.get("lesson");
      const wantsMindmap =
        sp.get("view") === "mindmap" ||
        sp.get("view") === "outline" ||
        Boolean(lessonParam);
      setViewMode(wantsMindmap ? "mindmap" : "starmap");
      if (lessonParam) setInitialLessonId(lessonParam);
    };
    window.addEventListener("popstate", syncFromUrl);
    window.addEventListener("qimo:url-change", syncFromUrl);
    return () => {
      window.removeEventListener("popstate", syncFromUrl);
      window.removeEventListener("qimo:url-change", syncFromUrl);
    };
  }, []);

  const switchView = useCallback((next: "starmap" | "mindmap") => {
    setViewMode(next);
    try {
      const url = new URL(window.location.href);
      if (next === "mindmap") url.searchParams.set("view", "mindmap");
      else {
        url.searchParams.delete("view");
        url.searchParams.delete("lesson");
      }
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      window.dispatchEvent(new Event("qimo:url-change"));
    } catch {
      // Ignore history API errors
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visibleStars = useMemo(() => {
    if (!data) return [];
    const q = searchText.trim().toLowerCase();
    return data.stars.filter((s) => {
      if (constellationFilter !== "all" && s.constellationId !== constellationFilter) return false;
      if (onlyLit && s.totalCount <= 0) return false;
      if (onlyWrong && s.wrongCount <= 0) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.constellationLabel.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, constellationFilter, onlyLit, onlyWrong, searchText]);

  const visibleIdSet = useMemo(() => new Set(visibleStars.map((s) => s.id)), [visibleStars]);
  const starMap = useMemo(() => new Map((data?.stars ?? []).map((s) => [s.id, s])), [data]);
  const selectedStar = selectedId ? starMap.get(selectedId) ?? null : null;
  const orderedStars = useMemo(
    () =>
      [...visibleStars].sort((a, b) => {
        const pa = (a.id === selectedId ? 1_000_000 : 0) + (a.id === hoveredId ? 500_000 : 0) + a.totalCount;
        const pb = (b.id === selectedId ? 1_000_000 : 0) + (b.id === hoveredId ? 500_000 : 0) + b.totalCount;
        return pa - pb;
      }),
    [visibleStars, selectedId, hoveredId],
  );

  const connectedStars = useMemo(() => {
    if (!selectedStar || !data) return [];
    const neighbors = new Map<string, { star: StarNode; weight: number; kind: "curriculum" | "cooccurrence" }>();
    for (const edge of data.edges) {
      if (edge.from === selectedStar.id) {
        const target = starMap.get(edge.to);
        if (target) neighbors.set(target.id, { star: target, weight: edge.weight, kind: edge.kind });
      } else if (edge.to === selectedStar.id) {
        const target = starMap.get(edge.from);
        if (target) neighbors.set(target.id, { star: target, weight: edge.weight, kind: edge.kind });
      }
    }
    return Array.from(neighbors.values()).sort((a, b) => b.star.totalCount - a.star.totalCount);
  }, [selectedStar, data, starMap]);

  const focusStar = useCallback((star: StarNode, targetZoom?: number) => {
    setSelectedId(star.id);
    camRef.current.targetX = star.x;
    camRef.current.targetY = star.y;
    if (targetZoom) {
      camRef.current.targetZoom = targetZoom;
      setZoomPercent(Math.round(targetZoom * 100));
    }
    requestDrawRef.current();
  }, []);

  const resetCamera = useCallback(() => {
    camRef.current.targetX = 0;
    camRef.current.targetY = 0;
    camRef.current.targetZoom = 0.78;
    setZoomPercent(78);
    setConstellationFilter("all");
    requestDrawRef.current();
  }, []);

  const stepZoom = useCallback((factor: number) => {
    const next = Math.max(0.45, Math.min(2.6, camRef.current.targetZoom * factor));
    camRef.current.targetZoom = next;
    setZoomPercent(Math.round(next * 100));
    requestDrawRef.current();
  }, []);

  // Main interactive glowing star-map canvas animation loop
  useEffect(() => {
    if (viewMode !== "starmap") return;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !data) return;

    let rafId = 0;
    let lastDrawAt = 0;
    let stageWidth = Math.max(200, stage.clientWidth);
    let stageHeight = Math.max(200, stage.clientHeight);
    let cachedSkySize = "";
    let cachedSkyGradient: CanvasGradient | null = null;
    const labelWidthCache = new Map<string, number>();

    const renderFrame = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const ds = document.documentElement.dataset;
      const reduced = ds.motion === "off";
      const idleSettle = reduced || ds.motion === "subtle" || ds.visualStyle === "minimal";
      const cam = camRef.current;
      const cameraMovingBefore =
        Math.abs(cam.targetX - cam.x) > 0.05 ||
        Math.abs(cam.targetY - cam.y) > 0.05 ||
        Math.abs(cam.targetZoom - cam.zoom) > 0.0004;
      // Throttle steady-state idle twinkle to ~30fps while keeping camera pan/zoom at native refresh rate
      if (!cameraMovingBefore && lastDrawAt && now - lastDrawAt < 32) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastDrawAt = now;

      const width = stageWidth;
      const height = stageHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        cachedSkySize = "";
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Smooth spring camera interpolation
      const lerp = reduced ? 1 : 0.14;
      cam.x += (cam.targetX - cam.x) * lerp;
      cam.y += (cam.targetY - cam.y) * lerp;
      cam.zoom += (cam.targetZoom - cam.zoom) * lerp;
      const cameraMoving =
        Math.abs(cam.targetX - cam.x) > 0.05 ||
        Math.abs(cam.targetY - cam.y) > 0.05 ||
        Math.abs(cam.targetZoom - cam.zoom) > 0.0004;
      if (!cameraMoving) {
        cam.x = cam.targetX;
        cam.y = cam.targetY;
        cam.zoom = cam.targetZoom;
      }

      const worldToScreen = (wx: number, wy: number): [number, number] => [
        width / 2 + (wx - cam.x) * cam.zoom,
        height / 2 + (wy - cam.y) * cam.zoom,
      ];

      // Deep celestial observatory sky gradient (cached per canvas dimensions)
      const skyKey = `${width}x${height}`;
      if (cachedSkySize !== skyKey || !cachedSkyGradient) {
        const sky = ctx.createRadialGradient(width * 0.48, height * 0.42, 30, width * 0.5, height * 0.5, Math.max(width, height) * 0.78);
        sky.addColorStop(0, "#10203a");
        sky.addColorStop(0.55, "#091326");
        sky.addColorStop(1, "#050b16");
        cachedSkyGradient = sky;
        cachedSkySize = skyKey;
      }
      ctx.fillStyle = cachedSkyGradient;
      ctx.fillRect(0, 0, width, height);

      // Subtle nebula clouds per constellation
      for (const c of data.constellations) {
        if (constellationFilter !== "all" && c.id !== constellationFilter) continue;
        const [cx, cy] = worldToScreen(c.center[0], c.center[1]);
        const nebR = Math.max(120, 210 * cam.zoom);
        const neb = ctx.createRadialGradient(cx, cy, 8, cx, cy, nebR);
        neb.addColorStop(0, glowWithAlpha(c.glow, "0.14"));
        neb.addColorStop(0.6, glowWithAlpha(c.glow, "0.04"));
        neb.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = neb;
        ctx.beginPath();
        ctx.arc(cx, cy, nebR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Twinkling background starfield with gentle parallax
      const tSec = now / 1000;
      for (const s of BG_STARS) {
        const px = ((s.x * width - cam.x * 0.08) % width + width) % width;
        const py = ((s.y * height - cam.y * 0.08) % height + height) % height;
        const twinkle = reduced ? 1 : 0.65 + 0.35 * Math.sin(tSec * s.speed + s.phase);
        ctx.fillStyle = `rgba(215, 236, 255, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Constellation domain labels (subtle watermark in galaxy)
      for (const c of data.constellations) {
        if (constellationFilter !== "all" && c.id !== constellationFilter) continue;
        const [cx, cy] = worldToScreen(c.center[0], c.center[1] - 115);
        ctx.save();
        ctx.fillStyle = c.color;
        ctx.globalAlpha = 0.42;
        ctx.font = `700 ${Math.max(10, Math.min(14, Math.round(12 * cam.zoom)))}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(c.label, cx, cy);
        ctx.restore();
      }

      // Constellation & Co-occurrence orbit edges
      for (const edge of data.edges) {
        if (!visibleIdSet.has(edge.from) || !visibleIdSet.has(edge.to)) continue;
        const a = starMap.get(edge.from);
        const b = starMap.get(edge.to);
        if (!a || !b) continue;
        const [ax, ay] = worldToScreen(a.x, a.y);
        const [bx, by] = worldToScreen(b.x, b.y);
        const isHighlighted = selectedId === a.id || selectedId === b.id || hoveredId === a.id || hoveredId === b.id;

        ctx.save();
        if (edge.kind === "cooccurrence") {
          ctx.strokeStyle = isHighlighted ? "rgba(125, 211, 252, 0.72)" : "rgba(125, 211, 252, 0.28)";
          ctx.lineWidth = isHighlighted ? 2.1 : Math.min(2.2, 0.9 + edge.weight * 0.25);
          ctx.setLineDash([5, 4]);
        } else {
          ctx.strokeStyle = isHighlighted ? "rgba(220, 240, 255, 0.65)" : "rgba(160, 198, 238, 0.2)";
          ctx.lineWidth = isHighlighted ? 1.8 : 1.05;
        }
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.restore();
      }

      // Render Stars! More questions = larger radius & stronger luminous corona
      const pendingLabels: Array<{
        star: StarNode;
        sx: number;
        sy: number;
        r: number;
        isSelected: boolean;
        isHovered: boolean;
      }> = [];

      for (const star of orderedStars) {
        const [sx, sy] = worldToScreen(star.x, star.y);
        if (sx < -80 || sx > width + 80 || sy < -80 || sy > height + 80) continue;

        const isSelected = star.id === selectedId;
        const isHovered = star.id === hoveredId;
        const pulse = idleSettle || star.totalCount === 0
          ? 1
          : 1 + 0.08 * Math.sin(tSec * 2.1 + star.x * 0.03 + star.y * 0.02);
        const r = Math.max(4.5, star.radius * Math.min(1.45, Math.max(0.62, cam.zoom))) * (isSelected ? 1.18 : isHovered ? 1.1 : 1);

        // Luminous outer corona
        const glowRadius = r * (star.totalCount > 0 ? 3.2 : 1.8) * pulse;
        const corona = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, glowRadius);
        const alphaCore = Math.min(0.92, star.brightness * (isSelected ? 1.15 : 0.85));
        corona.addColorStop(0, `rgba(255, 255, 255, ${alphaCore.toFixed(2)})`);
        corona.addColorStop(0.28, glowWithAlpha(star.glow, (star.brightness * 0.65).toFixed(2)));
        corona.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = corona;
        ctx.beginPath();
        ctx.arc(sx, sy, glowRadius, 0, Math.PI * 2);
        ctx.fill();

        // Wrong-question warning orbital ring (rose gold)
        if (star.wrongCount > 0) {
          ctx.save();
          ctx.strokeStyle = `rgba(255, 108, 134, ${(0.55 + star.wrongAlert * 0.4).toFixed(2)})`;
          ctx.lineWidth = isSelected ? 2.4 : 1.7;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(sx, sy, r + 5.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Selected focus reticle
        if (isSelected) {
          ctx.save();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy, r + 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Star body core
        ctx.fillStyle = star.totalCount > 0 ? "#ffffff" : "rgba(180, 208, 238, 0.42)";
        ctx.beginPath();
        ctx.arc(sx, sy, r * 0.62, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = star.color;
        ctx.lineWidth = star.totalCount > 0 ? 2.2 : 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();

        // Supernova 4-point cross flare for bright stars
        if (star.tier === "supernova" || isSelected) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
          ctx.lineWidth = 1.1;
          const flare = r * 1.9 * pulse;
          ctx.beginPath();
          ctx.moveTo(sx - flare, sy); ctx.lineTo(sx + flare, sy);
          ctx.moveTo(sx, sy - flare); ctx.lineTo(sx, sy + flare);
          ctx.stroke();
          ctx.restore();
        }

        if (cam.zoom >= 0.62 || star.totalCount > 0 || isSelected || isHovered) {
          pendingLabels.push({ star, sx, sy, r, isSelected, isHovered });
        }
      }

      // Label pass with lightweight screen-space collision avoidance (highest priority first)
      const placedBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
      for (let i = pendingLabels.length - 1; i >= 0; i--) {
        const { star, sx, sy, r, isSelected, isHovered } = pendingLabels[i];
        const fontSize = isSelected ? 13 : 11.5;
        const fontWeight = isSelected || star.totalCount > 0 ? "700" : "500";
        const fontSpec = `${fontWeight} ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
        ctx.font = fontSpec;
        const caption = star.totalCount > 0 ? `${star.name} (${star.totalCount})` : star.name;
        const widthKey = `${fontWeight}:${fontSize}:${caption}`;
        let textW = labelWidthCache.get(widthKey);
        if (textW === undefined) {
          textW = ctx.measureText(caption).width;
          labelWidthCache.set(widthKey, textW);
        }
        const box = {
          x0: sx - textW / 2 - 4,
          y0: sy + r + 6,
          x1: sx + textW / 2 + 4,
          y1: sy + r + 6 + fontSize + 5,
        };
        const overlaps = !isSelected && !isHovered && placedBoxes.some(
          (b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1),
        );
        if (overlaps) continue;
        placedBoxes.push(box);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = star.totalCount > 0 || isSelected ? "#eef6ff" : "rgba(170, 200, 232, 0.62)";
        ctx.fillText(caption, sx, sy + r + 8);
      }

      if (!reduced && (!idleSettle || cameraMoving)) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        rafId = 0;
      }
    };

    const scheduleDraw = () => {
      if (!rafId && !document.hidden) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    requestDrawRef.current = scheduleDraw;

    scheduleDraw();
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        stageWidth = Math.max(200, entry.contentRect.width);
        stageHeight = Math.max(200, entry.contentRect.height);
      } else {
        stageWidth = Math.max(200, stage.clientWidth);
        stageHeight = Math.max(200, stage.clientHeight);
      }
      scheduleDraw();
    });
    ro.observe(stage);
    const mo = new MutationObserver(scheduleDraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion", "data-visual-style"] });
    const onVisibility = () => {
      if (!document.hidden) scheduleDraw();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      requestDrawRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [data, orderedStars, visibleIdSet, starMap, selectedId, hoveredId, constellationFilter, viewMode]);

  // Attach non-passive wheel listener so zooming never triggers passive preventDefault errors or page scroll
  useEffect(() => {
    if (viewMode !== "starmap") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1.12 : 0.89);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [stepZoom, viewMode]);

  const hitTestStar = (clientX: number, clientY: number): StarNode | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const cam = camRef.current;
    let closest: StarNode | null = null;
    let bestDist = Infinity;
    for (const star of visibleStars) {
      const sx = rect.width / 2 + (star.x - cam.x) * cam.zoom;
      const sy = rect.height / 2 + (star.y - cam.y) * cam.zoom;
      const hitR = Math.max(18, star.radius * cam.zoom + 10);
      const dist = Math.hypot(px - sx, py - sy);
      if (dist <= hitR && dist < bestDist) {
        bestDist = dist;
        closest = star;
      }
    }
    return closest;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      camX: camRef.current.targetX,
      camY: camRef.current.targetY,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (d) {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.hypot(dx, dy) > 4) d.moved = true;
      camRef.current.targetX = d.camX - dx / camRef.current.zoom;
      camRef.current.targetY = d.camY - dy / camRef.current.zoom;
      requestDrawRef.current();
      return;
    }
    const hit = hitTestStar(e.clientX, e.clientY);
    setHoveredId(hit?.id ?? null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved) {
      const hit = hitTestStar(e.clientX, e.clientY);
      if (hit) focusStar(hit);
    }
  };

  return (
    <div className="boost-page starmap-page">
      <header className="boost-header">
        <div className="boost-title-group">
          <div className="boost-kicker">
            {viewMode === "mindmap" ? <><BookOpen size={13} /> 翻书式新课目录 · {stageLabel(stage)}{subject}</> : <><Sparkles size={13} /> 交互式知识星图 · {stageLabel(stage)}{subject}</>}
          </div>
          <h1>{stageLabel(stage)}{subject}{viewMode === "mindmap" ? "新课目录讲义" : "知识星图"}</h1>
          <p>
            {viewMode === "mindmap"
              ? "像翻书目录一样一级一级展开知识脉络，精讲核心公式、配套示范例题讲清怎么用，并一键从题库配题投屏。"
              : "题库里每录入一道带标签好题，对应星体就更亮一分；含错题的考点外圈会亮起玫瑰警示环，点哪颗星直达题库、错题本与讲义工厂。"}
          </p>
        </div>

        <div className="km-header-right">
          <div className="km-mode-tabs" role="tablist" aria-label="知识图谱模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "starmap"}
              className={viewMode === "starmap" ? "active" : ""}
              onClick={() => switchView("starmap")}
            >
              <Sparkles size={14} /> 复习星图
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "mindmap"}
              className={viewMode === "mindmap" ? "active" : ""}
              onClick={() => switchView("mindmap")}
            >
              <BookOpen size={14} /> 新课目录
            </button>
          </div>
          {viewMode === "starmap" && (
            <div className="starmap-kpis">
              <div className="starmap-kpi">
                <strong>{data?.summary.litStars ?? 0}<small> / {data?.summary.totalStars ?? 0}</small></strong>
                <span>已点亮星体</span>
              </div>
              <div className="starmap-kpi">
                <strong>{data?.summary.totalTaggedQuestions ?? 0}</strong>
                <span>关联好题人次</span>
              </div>
              <div className="starmap-kpi warn">
                <strong>{data?.summary.totalWrongTagged ?? 0}</strong>
                <span>错题预警标注</span>
              </div>
              <button type="button" className="boost-icon-btn" onClick={() => void load()} disabled={loading} title="刷新星图统计">
                <RefreshCcw size={15} className={loading ? "spin" : ""} />
              </button>
            </div>
          )}
        </div>
      </header>

      {viewMode === "mindmap" ? (
        <LessonMindmapBoard key={stage} initialLessonId={initialLessonId} />
      ) : (
        <>

      <div className="starmap-toolbar">
        <div className="starmap-search">
          <Search size={14} />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索知识点星体（如 导数、椭圆、立体几何）…"
          />
        </div>
        <div className="starmap-filter-pills">
          <button
            type="button"
            className={`boost-pill${constellationFilter === "all" ? " active" : ""}`}
            onClick={() => { setConstellationFilter("all"); resetCamera(); }}
          >
            全部星域
          </button>
          {(data?.constellations ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              className={`boost-pill${constellationFilter === c.id ? " active" : ""}`}
              onClick={() => {
                setConstellationFilter(c.id);
                camRef.current.targetX = c.center[0];
                camRef.current.targetY = c.center[1];
                camRef.current.targetZoom = 1.15;
                setZoomPercent(115);
                requestDrawRef.current();
              }}
            >
              <i className="starmap-dot" style={{ background: c.color }} />
              {c.label.replace("星域", "")} ({c.totalQuestions})
            </button>
          ))}
        </div>
        <div className="starmap-toggles">
          <label className="boost-toggle">
            <input type="checkbox" checked={onlyLit} onChange={(e) => setOnlyLit(e.target.checked)} />
            仅看已点亮
          </label>
          <label className="boost-toggle">
            <input type="checkbox" checked={onlyWrong} onChange={(e) => setOnlyWrong(e.target.checked)} />
            仅看含错题
          </label>
        </div>
      </div>

      {error && <div className="boost-error-banner" role="alert">{error}</div>}

      <div className="starmap-workspace">
        <div className="starmap-canvas-shell" ref={stageRef}>
          {loading && !data && (
            <div className="starmap-loading">
              <LoaderCircle size={24} className="spin" />
              <span>正在测绘题库知识星图…</span>
            </div>
          )}
          <canvas
            ref={canvasRef}
            className="starmap-canvas"
            style={{ cursor: hoveredId ? "pointer" : "grab" }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { dragRef.current = null; }}
          />
          <div className="starmap-hud-controls">
            <button type="button" onClick={() => stepZoom(1.2)} aria-label="放大星图"><Plus size={14} /></button>
            <span>{zoomPercent}%</span>
            <button type="button" onClick={() => stepZoom(0.84)} aria-label="缩小星图"><Minus size={14} /></button>
            <button type="button" onClick={resetCamera} aria-label="重置星图视角" title="重置视角"><Maximize2 size={13} /></button>
          </div>
          <div className="starmap-legend">
            <span><i style={{ background: "#ffffff", boxShadow: "0 0 8px #58b8ff" }} /> 题量越多星体越大越亮</span>
            <span><i style={{ border: "1.5px dashed #ff6c86", background: "transparent" }} /> 虚线玫瑰环 = 存在错题预警</span>
            <span>滚轮缩放 · 拖拽漫游 · 点击星体直达题库</span>
          </div>
        </div>

        <aside className="starmap-inspector" aria-label="星体档案详情">
          {!selectedStar ? (
            <div className="starmap-inspector-empty">
              <Compass size={28} />
              <h3>点击星图中的任意星体</h3>
              <p>查看该知识点的好题分布、错题警示与关联考点，并一键直达题库、错题本或微专题讲义工厂。</p>
            </div>
          ) : (
            <>
              <div className="starmap-inspector-head">
                <span className="starmap-constellation-tag" style={{ borderColor: selectedStar.color, color: selectedStar.color }}>
                  {selectedStar.constellationLabel}
                </span>
                <h2>{selectedStar.name}</h2>
                <p className="starmap-tier-desc">
                  {selectedStar.tier === "supernova" && "超新星高频考点 · 题库储备非常充足"}
                  {selectedStar.tier === "bright" && "明亮主力考点 · 已有扎实题量积累"}
                  {selectedStar.tier === "dim" && "初亮星体 · 可继续录入好题点亮星域"}
                  {selectedStar.tier === "unlit" && "尚未点亮 · 录入带该标签的题目即可点亮"}
                </p>
              </div>

              <div className="starmap-metrics-grid">
                <div className="starmap-metric">
                  <strong>{selectedStar.totalCount}</strong>
                  <span>题库好题</span>
                </div>
                <div className={`starmap-metric${selectedStar.wrongCount > 0 ? " alert" : ""}`}>
                  <strong>{selectedStar.wrongCount}</strong>
                  <span>错题标记</span>
                </div>
                <div className="starmap-metric">
                  <strong>{selectedStar.hardCount}</strong>
                  <span>压轴难题</span>
                </div>
                <div className="starmap-metric">
                  <strong>{selectedStar.variationCount}</strong>
                  <span>AI 变式题</span>
                </div>
              </div>

              <div className="starmap-actions">
                <Link href={`/bank?tag=${encodeURIComponent(selectedStar.name)}`} className="boost-btn primary">
                  <LibraryBig size={15} /> 直达题库好题 ({selectedStar.totalCount})
                </Link>
                <Link href={`/wrong-book?tag=${encodeURIComponent(selectedStar.name)}`} className="boost-btn warn">
                  <BookMarked size={15} /> 直达该考点错题本 ({selectedStar.wrongCount})
                </Link>
                <Link href={`/topic-factory?tag=${encodeURIComponent(selectedStar.name)}`} className="boost-btn subtle">
                  <WandSparkles size={15} /> 一键生成微专题讲义
                </Link>
                <Link href={`/question-studio?mode=blueprint&tag=${encodeURIComponent(selectedStar.name)}`} className="boost-btn subtle">
                  <PenTool size={15} /> 针对此考点原创出题
                </Link>
                {(() => {
                  const lab = inferMathLabModule("", [selectedStar.name, selectedStar.constellationLabel]);
                  const labHref = `/math-lab?module=${encodeURIComponent(lab.module)}${lab.subPreset ? `&preset=${encodeURIComponent(lab.subPreset)}` : ""}`;
                  return (
                    <Link href={labHref} className="boost-btn subtle">
                      <Compass size={15} /> 在动态画板中演示
                    </Link>
                  );
                })()}
              </div>

              {connectedStars.length > 0 && (
                <div className="starmap-section">
                  <h4>引力关联考点（点击飞跃）</h4>
                  <div className="starmap-related-chips">
                    {connectedStars.slice(0, 8).map(({ star, kind }) => (
                      <button
                        key={star.id}
                        type="button"
                        className="starmap-related-chip"
                        onClick={() => focusStar(star, Math.max(1.05, camRef.current.targetZoom))}
                      >
                        <i style={{ background: star.color }} />
                        <span>{star.name}</span>
                        <small>{kind === "cooccurrence" ? "同题联动" : `${star.totalCount}题`}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="starmap-section">
                <h4>代表好题速览</h4>
                {selectedStar.sampleQuestions.length === 0 ? (
                  <p className="starmap-empty-samples">该知识点暂未收录已入库题目，可前往工作台上传试卷或题库随手录。</p>
                ) : (
                  <div className="starmap-sample-list">
                    {selectedStar.sampleQuestions.map((q) => (
                      <div key={q.id} className="starmap-sample-card">
                        <div className="starmap-sample-meta">
                          <span>{typeLabels[q.type as QuestionType] ?? q.type}</span>
                          {q.difficulty && <span>{difficultyLabels[q.difficulty]}</span>}
                          {q.markedWrong && <span className="wrong-tag"><AlertTriangle size={11} /> 错题</span>}
                        </div>
                        <div className="starmap-sample-stem">
                          <MathText text={q.stem + (q.stem.length >= 138 ? "…" : "")} />
                        </div>
                        <small>{q.documentName} · 第 {q.number} 题</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
        </>
      )}
    </div>
  );
}
