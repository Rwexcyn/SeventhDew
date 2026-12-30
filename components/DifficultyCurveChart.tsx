"use client";

import { useState } from "react";
import type { PaperDifficultyCurve } from "../lib/paper-difficulty-curve";

const TIER_Y_LABELS = [
  { val: 4.0, label: "压轴" },
  { val: 3.0, label: "拔高" },
  { val: 2.0, label: "中档" },
  { val: 1.0, label: "基础" },
];

export function DifficultyCurveChart({
  curve,
  compact = false,
}: {
  curve: PaperDifficultyCurve;
  compact?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = curve.points;
  if (!pts.length) return null;

  const width = compact ? 330 : 680;
  const height = compact ? 156 : 210;
  const padL = compact ? 34 : 44;
  const padR = compact ? 12 : 20;
  const padT = compact ? 18 : 24;
  const padB = compact ? 24 : 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xOf = (idx: number) =>
    pts.length === 1 ? padL + innerW / 2 : padL + (idx / (pts.length - 1)) * innerW;
  const yOf = (val: number) => {
    const clamped = Math.min(4.15, Math.max(0.85, val));
    return padT + ((4.15 - clamped) / (4.15 - 0.85)) * innerH;
  };

  const buildSmoothPath = (values: number[]) => {
    if (!values.length) return "";
    if (values.length === 1) {
      const x = xOf(0);
      const y = yOf(values[0]);
      return `M ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    const coords = values.map((v, i) => ({ x: xOf(i), y: yOf(v) }));
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const actualValues = pts.map((p) => p.actualValue);
  const idealValues = pts.map((p) => p.idealValue);
  const actualPath = buildSmoothPath(actualValues);
  const idealPath = buildSmoothPath(idealValues);
  const areaPath = `${actualPath} L ${xOf(pts.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xOf(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;

  return (
    <div className={`qm-diff-curve-card${compact ? " is-compact" : ""}`}>
      <div className="qm-diff-curve-head">
        <div className="qm-diff-curve-title">
          <strong>整卷难度波浪曲线</strong>
          <span className="qm-diff-curve-badge">梯次吻合度 {curve.waveAlignmentScore}%</span>
        </div>
        <div className="qm-diff-curve-legend">
          <span><i className="dot-actual" /> 本卷梯度</span>
          <span><i className="dot-ideal" /> 标准波浪</span>
          {pts.some((p) => p.source === "ai") && <span><i className="dot-ai" /> AI 补题</span>}
          {pts.some((p) => p.source === "gap") && <span><i className="dot-gap" /> 待补缺口</span>}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="qm-diff-curve-svg"
        role="img"
        aria-label={`整卷难度曲线，共 ${pts.length} 题，梯次吻合度 ${curve.waveAlignmentScore}%`}
      >
        <defs>
          <linearGradient id={compact ? "qmCurveFillSm" : "qmCurveFillLg"} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3d8fdb" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#3d8fdb" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal difficulty tier guide lines */}
        {TIER_Y_LABELS.map((tier) => {
          const y = yOf(tier.val);
          return (
            <g key={tier.label}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.1"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize={compact ? 9.5 : 10.5}
                fill="currentColor"
                fillOpacity="0.56"
              >
                {tier.label}
              </text>
            </g>
          );
        })}

        {/* Vertical section boundaries */}
        {curve.sectionBoundaries.map((b) => {
          const x = (xOf(b.afterNumber - 1) + xOf(b.afterNumber)) / 2;
          return (
            <line
              key={b.afterNumber}
              x1={x}
              y1={padT - 4}
              x2={x}
              y2={padT + innerH}
              stroke="#3d8fdb"
              strokeOpacity="0.25"
              strokeDasharray="4 3"
            />
          );
        })}

        {/* Ideal Gaokao wave reference */}
        <path
          d={idealPath}
          fill="none"
          stroke="#7aaad8"
          strokeOpacity="0.65"
          strokeWidth={compact ? 1.4 : 1.7}
          strokeDasharray="5 4"
        />

        {/* Actual difficulty area + curve */}
        <path d={areaPath} fill={`url(#${compact ? "qmCurveFillSm" : "qmCurveFillLg"})`} />
        <path
          d={actualPath}
          fill="none"
          stroke="#3d8fdb"
          strokeWidth={compact ? 2.1 : 2.5}
          strokeLinecap="round"
        />

        {/* Question nodes */}
        {pts.map((pt, idx) => {
          const cx = xOf(idx);
          const cy = yOf(pt.actualValue);
          const isHov = hoverIdx === idx;
          const isGap = pt.source === "gap";
          const isAi = pt.source === "ai";
          const showTick = !compact || idx === 0 || idx === pts.length - 1 || (idx + 1) % 3 === 0 || curve.peakNumbers.includes(pt.number);

          return (
            <g
              key={pt.number}
              className="qm-curve-node"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <circle cx={cx} cy={cy} r={10} fill="transparent" />
              <circle
                cx={cx}
                cy={cy}
                r={isHov ? 5.2 : compact ? 3.2 : 4}
                fill={isGap ? "#ffffff" : isAi ? "#6366f1" : "#3d8fdb"}
                stroke={isGap ? "#d98218" : "#ffffff"}
                strokeWidth={isGap ? 2 : 1.6}
              />
              {showTick && (
                <text
                  x={cx}
                  y={height - 7}
                  textAnchor="middle"
                  fontSize={compact ? 9 : 10}
                  fill="currentColor"
                  fillOpacity={curve.peakNumbers.includes(pt.number) ? "0.86" : "0.52"}
                  fontWeight={curve.peakNumbers.includes(pt.number) ? 700 : 500}
                >
                  {pt.number}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="qm-diff-curve-foot">
        {activePoint ? (
          <span>
            <strong>第 {activePoint.number} 题</strong>（{activePoint.typeLabel} · {activePoint.score}分）· #{activePoint.tag} ·{" "}
            {activePoint.source === "ai" ? "✨ AI 补题" : activePoint.source === "gap" ? "⚡ 待 AI 补齐缺口" : "✓ 题库优选"}
          </span>
        ) : (
          <span>
            全卷 {pts.length} 题 · 波峰压轴位：{curve.peakNumbers.length ? curve.peakNumbers.map((n) => `第${n}题`).join("、") : "均衡过渡"}（悬浮节点看详情）
          </span>
        )}
      </div>
    </div>
  );
}
