"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { evaluateMathExpression, type FigureSpec } from "../lib/figure-vector";

/**
 * 用 JSXGraph 做「专业编辑」：点可拖、连线自动跟随、贴在曲线上的点会被约束住。
 * 只在编辑器里跑，产物仍是参数（points/segments）；静态图由 figure-vector 渲染，
 * 这样导出链路不依赖这个库，也不会出现"编辑好看、导出变样"。
 */
type Props = {
  spec: FigureSpec;
  onChange: (patch: Pick<FigureSpec, "points" | "segments">) => void;
  /** 画布高度（px），弹窗里给大一些 */
  height?: number;
  /** 允许滚轮缩放 + 平移，并显示缩放按钮 */
  interactive?: boolean;
  /** 是否显示「拖动蓝色的点」提示（生成图预览不需要） */
  showHint?: boolean;
};

export type FigureBoardHandle = { getSvg: () => string | null };

export const FigureBoard = forwardRef<FigureBoardHandle, Props>(function FigureBoard({ spec, onChange, height = 300, interactive = false, showHint = true }, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<any>(null);
  const [error, setError] = useState("");
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  // 只在模板/参数/曲线变化时重建棋盘；拖点过程中不重建，否则会把正在拖的点抽掉
  const signature = JSON.stringify({
    t: spec.template,
    v: spec.variant ?? "",
    p: spec.params,
    l: spec.labels,
    c: spec.curves ?? [],
  });

  useEffect(() => {
    let disposed = false;
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";
    setError("");

    (async () => {
      try {
        const JXG = (await import("jsxgraph")).default as any;
        if (disposed || !hostRef.current) return;

        const variant = spec.variant ?? "ellipse";
        const a = Math.max(0.5, Math.abs(spec.params.a ?? 3));
        const b = Math.max(0.5, Math.abs(spec.params.b ?? 2));
        const pm = Math.max(0.3, Math.abs(spec.params.p ?? 2));
        const triangleA = Math.max(0.1, Math.abs(spec.params.a ?? 3));
        const triangleB = Math.max(0.1, Math.abs(spec.params.b ?? 3));
        const triangleC = Math.max(0.1, Math.abs(spec.params.c ?? 3));
        let boundingbox: [number, number, number, number];
        if (spec.template === "axes") {
          const xMin = spec.params.xMin ?? -3;
          const xMax = spec.params.xMax ?? 3;
          const yMin = spec.params.yMin ?? -3;
          const yMax = spec.params.yMax ?? 3;
          const padX = Math.max(0.3, (xMax - xMin) * 0.12);
          const padY = Math.max(0.3, (yMax - yMin) * 0.14);
          boundingbox = [xMin - padX, yMax + padY, xMax + padX, yMin - padY];
        } else {
          const bound = spec.template === "conic"
            ? (variant === "parabola" ? pm * 4 : Math.max(a, b) * 1.5)
            : spec.template === "triangle" ? Math.max(triangleA, triangleB, triangleC, 1) * 1.3
              : 4;
          const yBound = bound * (spec.template === "conic" ? 1 : spec.template === "triangle" ? 0.8 : 0.66);
          boundingbox = [-bound, yBound, bound, -yBound];
        }

        const board = JXG.JSXGraph.initBoard(hostRef.current, {
          boundingbox,
          axis: spec.template !== "triangle",
          showNavigation: false,
          showCopyright: false,
          pan: { enabled: interactive, needShift: false },
          zoom: { enabled: interactive, wheel: interactive, needShift: false },
          keepaspectratio: spec.template !== "axes",
        });
        boardRef.current = board;

        // 曲线本体（只作参照，不参与拖动）
        let curveObj: any = null;
        const conicVertical = spec.params.vertical === 1;
        const conicOpening = variant === "parabola"
          ? ([0, 1, 2, 3].includes(Math.round(spec.params.opening ?? -1)) ? Math.round(spec.params.opening) : (conicVertical ? 2 : 0))
          : 0;
        if (spec.template === "conic") {
          const conicBound = Math.max(Math.abs(boundingbox[0]), Math.abs(boundingbox[2]));
          if (variant === "ellipse") {
            const rx = conicVertical ? b : a;
            const ry = conicVertical ? a : b;
            curveObj = board.create("curve", [
              (t: number) => rx * Math.cos(t),
              (t: number) => ry * Math.sin(t),
              0,
              Math.PI * 2,
            ], { strokeColor: "#154d6d", strokeWidth: 2, fixed: true, highlight: false });
          } else if (variant === "hyperbola") {
            for (const sign of [1, -1]) {
              const obj = board.create("curve", conicVertical
                ? [(t: number) => b * Math.sinh(t), (t: number) => sign * a * Math.cosh(t), -2.2, 2.2]
                : [(t: number) => sign * a * Math.cosh(t), (t: number) => b * Math.sinh(t), -2.2, 2.2],
              { strokeColor: "#154d6d", strokeWidth: 2, fixed: true, highlight: false });
              if (!curveObj) curveObj = obj;
            }
            if (spec.params.showAsymptotes === 1) {
              const slope = conicVertical ? a / b : b / a;
              board.create("line", [[0, 0], [1, slope]], { strokeColor: "#8b96a0", strokeWidth: 1.3, dash: 2, fixed: true, highlight: false });
              board.create("line", [[0, 0], [1, -slope]], { strokeColor: "#8b96a0", strokeWidth: 1.3, dash: 2, fixed: true, highlight: false });
            }
          } else {
            const sign = conicOpening === 1 || conicOpening === 3 ? -1 : 1;
            const verticalPara = conicOpening === 2 || conicOpening === 3;
            curveObj = board.create("curve", verticalPara
              ? [(t: number) => t, (t: number) => (sign * t * t) / (2 * pm), -conicBound, conicBound]
              : [(t: number) => (sign * t * t) / (2 * pm), (t: number) => t, -conicBound, conicBound],
            { strokeColor: "#154d6d", strokeWidth: 2, fixed: true, highlight: false });
            if (spec.params.showDirectrix === 1) {
              const d = (-sign * pm) / 2;
              board.create("line", verticalPara ? [[-conicBound, d], [conicBound, d]] : [[d, -conicBound], [d, conicBound]], {
                strokeColor: "#8b96a0", strokeWidth: 1.3, dash: 2, fixed: true, highlight: false,
              });
            }
          }
        } else if (spec.template === "axes") {
          const xMin = spec.params.xMin ?? -3;
          const xMax = spec.params.xMax ?? 3;
          for (const curve of (spec.curves ?? []).slice(0, 8)) {
            const strokeColor = curve.dashed ? "#7c91a3" : "#154d6d";
            const dash = curve.dashed ? 2 : 0;
            if (curve.kind === "circle") {
              const cx = Number(curve.cx ?? 0);
              const cy = Number(curve.cy ?? 0);
              const r = Math.abs(Number(curve.r ?? 1));
              if (![cx, cy, r].every(Number.isFinite) || r <= 0) continue;
              const obj = board.create("circle", [[cx, cy], r], {
                strokeColor, strokeWidth: 2, dash, fixed: true, highlight: false,
              });
              if (!curveObj) curveObj = obj;
            } else if (curve.expr) {
              const expr = curve.expr;
              const cMin = Number.isFinite(curve.xMin) ? Number(curve.xMin) : xMin;
              const cMax = Number.isFinite(curve.xMax) ? Number(curve.xMax) : xMax;
              const obj = board.create("functiongraph", [
                (x: number) => evaluateMathExpression(expr, x),
                cMin,
                cMax,
              ], { strokeColor, strokeWidth: 2, dash, fixed: true, highlight: false });
              if (!curveObj) curveObj = obj;
            }
          }
        }

        // 焦点
        const focusMap = new Map<string, any>();
        if (spec.template === "conic" && spec.params.showFoci !== 0) {
          let fociCoords: Array<[number, number]> = [];
          if (variant === "ellipse") {
            const c = Math.sqrt(Math.max(0, a * a - b * b));
            fociCoords = conicVertical ? [[0, -c], [0, c]] : [[-c, 0], [c, 0]];
          } else if (variant === "hyperbola") {
            const c = Math.sqrt(a * a + b * b);
            fociCoords = conicVertical ? [[0, -c], [0, c]] : [[-c, 0], [c, 0]];
          } else {
            const sign = conicOpening === 1 || conicOpening === 3 ? -1 : 1;
            fociCoords = conicOpening === 2 || conicOpening === 3 ? [[0, (sign * pm) / 2]] : [[(sign * pm) / 2, 0]];
          }
          fociCoords.forEach(([fx, fy], index) => {
            const point = board.create("point", [fx, fy], {
              fixed: true, size: 3, name: spec.labels[index] ?? (index === 0 ? "F₁" : "F₂"),
              label: { offset: [-12, 12], fontSize: 13 },
            });
            focusMap.set(index === 0 ? "F1" : "F2", point);
          });
        }

        // 题目里的点：落在曲线上的做成 glider，拖动时贴着曲线走
        const pointMap = new Map<string, any>();

        // 平面三角形：用 JSXGraph 画点、边和字母；点固定，避免生成图被误拖。
        if (spec.template === "triangle") {
          const sideA = triangleA, sideB = triangleB, sideC = triangleC;
          const cx = (sideB * sideB + sideC * sideC - sideA * sideA) / (2 * sideC);
          const cy = Math.sqrt(Math.max(0, sideB * sideB - cx * cx));
          const labels = spec.labels.length >= 3 ? spec.labels : ["A", "B", "C"];
          const vertices: Array<[number, number, string]> = [[0, 0, labels[0]], [sideC, 0, labels[1]], [cx, cy, labels[2]]];
          const points = vertices.map(([x, y, label], index) => board.create("point", [x, y], {
            fixed: true, size: 3, name: label, color: "#17232c",
            label: { offset: index === 0 ? [-12, 10] : index === 1 ? [10, 10] : [0, 14], fontSize: 14 },
          }));
          board.create("polygon", points, { fillColor: "#ffffff", fillOpacity: 0, borders: { strokeColor: "#17232c", strokeWidth: 1.4, highlight: false }, fixed: true, highlight: false });
          points.forEach((point, index) => {
            pointMap.set(["A", "B", "C"][index], point);
            pointMap.set(labels[index], point);
          });
        }

        for (const entry of spec.points ?? []) {
          const options = { size: 4, name: entry.label || entry.id, color: "#154d6d", label: { offset: [10, 12], fontSize: 14 } };
          const onCurve = spec.template === "conic" && curveObj && isOnCurve(variant, a, b, pm, entry.x, entry.y, conicVertical, conicOpening);
          // glider 是 JSXGraph 的"曲线上的点"：拖它只会沿曲线滑动，不会被拖离
          const element = onCurve
            ? board.create("glider", [entry.x, entry.y, curveObj], options)
            : board.create("point", [entry.x, entry.y], options);
          pointMap.set(entry.id, element);
          pointMap.set(entry.label || entry.id, element);
        }

        // 连线：绑定到点对象，拖点就跟着动
        for (const segment of spec.segments ?? []) {
          const from = resolve(segment.from, pointMap, focusMap, board);
          const to = resolve(segment.to, pointMap, focusMap, board);
          if (!from || !to) continue;
          board.create("segment", [from, to], {
            strokeColor: "#17232c", strokeWidth: 1.4,
            dash: segment.dashed ? 2 : 0, highlight: false,
          });
        }

        board.on("up", () => {
          const nextPoints = (spec.points ?? []).map((entry) => {
            const element = pointMap.get(entry.id);
            if (!element) return entry;
            return { ...entry, x: round(element.X()), y: round(element.Y()) };
          });
          changeRef.current({ points: nextPoints, segments: spec.segments });
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "图形编辑器加载失败");
      }
    })();

    return () => {
      disposed = true;
      try { boardRef.current?.freeBoard?.(); } catch { /* board 已释放 */ }
      boardRef.current = null;
    };
    // signature 覆盖模板、变体、参数、标签；points/segments 由 board 自己维护，不重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  useImperativeHandle(ref, () => ({
    getSvg: () => {
      const board = boardRef.current;
      const root = board?.renderer?.svgRoot ?? hostRef.current?.querySelector("svg");
      if (!root) return null;
      const clone = root.cloneNode(true) as SVGElement;
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const width = Math.max(320, board?.containerObj?.clientWidth ?? hostRef.current?.clientWidth ?? 640);
      const heightPx = Math.max(220, board?.containerObj?.clientHeight ?? hostRef.current?.clientHeight ?? 320);
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(heightPx));
      if (!clone.querySelector("rect[data-export-bg]")) {
        const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rect.setAttribute("data-export-bg", "1");
        rect.setAttribute("width", "100%");
        rect.setAttribute("height", "100%");
        rect.setAttribute("fill", "#ffffff");
        clone.insertBefore(rect, clone.firstChild);
      }
      return new XMLSerializer().serializeToString(clone);
    },
  }), []);

  return (
    <div className="figure-board">
      {interactive && (
        <div className="figure-board-zoombar">
          <button type="button" onClick={() => boardRef.current?.zoomOut?.()} aria-label="缩小">−</button>
          <button type="button" onClick={() => boardRef.current?.zoomIn?.()} aria-label="放大">＋</button>
          <button type="button" onClick={() => boardRef.current?.zoom100?.()} aria-label="重置缩放">1:1</button>
        </div>
      )}
      <div className="figure-board-host" ref={hostRef} style={{ height }} />
      {error ? <p className="figure-redraw-note error">{error}</p>
        : showHint ? <p className="figure-redraw-hint">拖动蓝色的点试试：连线会跟着动，曲线上的点会贴着曲线走</p> : null}
    </div>
  );
});

function resolve(name: string, points: Map<string, any>, foci: Map<string, any>, board: any) {
  const alias = (value: string) => {
    const key = value.trim();
    if (/^F[′'’]?$/.test(key) || key === "F1" || key === "F₁") return "F1";
    if (/^F[′'’]2?$/.test(key) || key === "F2" || key === "F₂") return "F2";
    return key;
  };
  const key = alias(name);
  if (points.has(key)) return points.get(key);
  if (foci.has(key)) return foci.get(key);
  if (key === "O") return board.create("point", [0, 0], { fixed: true, name: "O", label: { offset: [-10, 12] }, size: 2 });
  return null;
}

function isOnCurve(variant: string, a: number, b: number, pm: number, x: number, y: number, vertical = false, opening = 0) {
  if (variant === "ellipse") {
    const rx = vertical ? b : a;
    const ry = vertical ? a : b;
    return Math.abs((x * x) / (rx * rx) + (y * y) / (ry * ry) - 1) < 0.08;
  }
  if (variant === "hyperbola") {
    return vertical
      ? Math.abs((y * y) / (a * a) - (x * x) / (b * b) - 1) < 0.12
      : Math.abs((x * x) / (a * a) - (y * y) / (b * b) - 1) < 0.12;
  }
  const sign = opening === 1 || opening === 3 ? -1 : 1;
  return opening === 2 || opening === 3
    ? Math.abs(x * x - sign * 2 * pm * y) < 0.4
    : Math.abs(y * y - sign * 2 * pm * x) < 0.4;
}

const round = (value: number) => Math.round(value * 100) / 100;
