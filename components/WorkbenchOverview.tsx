"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, Database, LoaderCircle } from "lucide-react";
import type { DocumentListResult } from "../lib/document-list";
import type { DocumentGroup } from "../lib/workbench-documents";
import type { ExtractionSpeed } from "../lib/extraction-speed";

function useAnimatedNumber(target: number, duration = 460): number {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = target;
    if (from === target || typeof window === "undefined" || document.documentElement.dataset.motion === "off") {
      setDisplay(target);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const ease = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      setDisplay(Math.round(from + (target - from) * ease));
      if (p < 1) rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target, duration]);

  return display;
}

function AnimatedMetric({ value }: { value: number }) {
  const shown = useAnimatedNumber(value);
  return <>{shown.toLocaleString("zh-CN")}</>;
}

export function WorkbenchOverview({ stats, speed, onSelect }: {
  stats: DocumentListResult["stats"]; speed?: ExtractionSpeed; onSelect: (group: DocumentGroup) => void;
}) {
  const { pendingQuestions, processing, approvedQuestions } = stats;
  return <section className="wb-overview" aria-label="工作概况">
    {[
      { group: "preprocessing" as const, label: "处理中", value: processing, unit: "份试卷", icon: LoaderCircle },
      { group: "pending_review" as const, label: "待审核", value: pendingQuestions, unit: "道题", icon: ClipboardCheck },
      { group: "reviewed" as const, label: "已入库", value: approvedQuestions, unit: "道题", icon: Database },
    ].map(({ group, label, value, unit, icon: Icon }) => <button
      type="button"
      key={group}
      data-tone={group}
      data-zero={value === 0 ? "true" : undefined}
      onClick={() => onSelect(group)}
      aria-label={`${label} ${value} ${unit}，查看对应试卷`}
    >
      <span className="wb-metric-label">{label}<Icon size={16} /></span>
      <span className="wb-metric-value"><AnimatedMetric value={value} /><small>{unit}</small></span>
      {group === "preprocessing" && <span className="wb-metric-speed" aria-label="AI 处理速度"
        title={speed ? `最近 ${Number(speed.windowSeconds.toFixed(1))} 秒新增完成识别 ${speed.completedQuestions} 题；起步按实际经过时间估算，最长取近 10 秒。不计人工审核、导入和重复识别。每 2 秒更新。` : "正在获取运行数据"}>
        <span>AI 处理速度</span><strong>{speed ? speed.completedQuestions > 0 ? `≈ ${speed.questionsPerSecond.toFixed(2)} 题/s` : "暂无新题产出" : "— 题/s"}</strong>
      </span>}
    </button>)}
  </section>;
}
