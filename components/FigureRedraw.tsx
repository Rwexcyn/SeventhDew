"use client";

import { useEffect, useMemo, useState } from "react";
import { LoaderCircle, Sparkles, Undo2, Save, TriangleAlert } from "lucide-react";
import type { FigureSpec } from "../lib/figure-vector";
import { FigureBoard } from "./FigureBoard";
import { WorkbenchDialog } from "./WorkbenchDialog";


type Props = {
  questionId: string;
  assetId: string;
  label: string;
  /** 原图预览（页面裁切图），用于「原图 / 重绘」对照 */
  originalPreview?: React.ReactNode;
};

const TEMPLATE_LABELS: Record<string, string> = {
  cuboid: "长方体 / 正方体",
  pyramid: "棱锥",
  polyhedron: "多面体",
  triangle: "平面三角形",
  axes: "平面直角坐标系",
  conic: "圆锥曲线",
  solid: "旋转体 / 台体",
  chart: "概率与统计图",
};

const pointsToText = (points?: FigureSpec["points"]) =>
  (points ?? []).map((point) => `${point.label || point.id}:${point.x},${point.y}`).join("; ");

const textToPoints = (text: string): FigureSpec["points"] =>
  text.split(/[;；\n]/).map((chunk) => chunk.trim()).filter(Boolean).slice(0, 10).map((chunk) => {
    const [name, coords] = chunk.split(/[:：]/);
    const [x, y] = (coords ?? "").split(/[,，]/);
    return { id: (name ?? "").trim().slice(0, 6), x: Number(x), y: Number(y) };
  }).filter((point) => point.id && Number.isFinite(point.x) && Number.isFinite(point.y));

const segmentsToText = (segments?: FigureSpec["segments"]) =>
  (segments ?? []).map((segment) => `${segment.from}-${segment.to}${segment.dashed ? "(虚)" : ""}`).join(", ");

const textToSegments = (text: string): FigureSpec["segments"] =>
  text.split(/[,，;；\n]/).map((chunk) => chunk.trim()).filter(Boolean).slice(0, 16).map((chunk) => {
    const dashed = /[（(]虚[)）]/.test(chunk);
    const [from, to] = chunk.replace(/[（(]虚[)）]/, "").split(/[-—→]/);
    return { from: (from ?? "").trim(), to: (to ?? "").trim(), dashed };
  }).filter((segment) => segment.from && segment.to);

const PARAM_LABELS: Record<string, string> = {
  w: "长", d: "宽", h: "高", sides: "底面边数", r: "底面半径",
  c: "AB 边长",
  xMin: "x 最小值", xMax: "x 最大值", yMin: "y 最小值", yMax: "y 最大值",
  p: "焦准距 p",
  showSideLengths: "标注边长（1 开 / 0 关）",
  showFoci: "画焦点（1 开 / 0 关）",
  showAsymptotes: "画渐近线（1 开 / 0 关）",
  showDirectrix: "画准线（1 开 / 0 关）",
};

/** a / b 在不同模板里含义不同，不能共用一套文案 */
function paramLabel(template: string, key: string) {
  if (key === "a") return template === "conic" ? "半长轴 a" : "BC 边长 a";
  if (key === "b") return template === "conic" ? "半短轴 b" : "CA 边长 b";
  return PARAM_LABELS[key] ?? key;
}

export function FigureRedraw({ questionId, assetId, label, originalPreview }: Props) {
  const [spec, setSpec] = useState<FigureSpec | null>(null);
  const [vectorStatus, setVectorStatus] = useState("none");
  const [svg, setSvg] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "recognizing" | "saving" | "error">("loading");
  const [message, setMessage] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [draft, setDraft] = useState<FigureSpec | null>(null);
  const [pointsText, setPointsText] = useState("");
  const [boardMode, setBoardMode] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [segmentsText, setSegmentsText] = useState("");

  const endpoint = `/api/questions/${questionId}/figure-vector`;

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    fetch(`${endpoint}?assetId=${encodeURIComponent(assetId)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { spec?: FigureSpec | null; svg?: string | null }) => {
        if (cancelled) return;
        setVectorStatus((data as { status?: string }).status ?? "none");
        setSpec(data.spec ?? null);
        setSvg(data.svg ?? null);
        setDraft(data.spec ?? null);
        setPointsText(pointsToText(data.spec?.points));
        setSegmentsText(segmentsToText(data.spec?.segments));
        setStatus("idle");
      })
      .catch(() => { if (!cancelled) setStatus("idle"); });
    return () => { cancelled = true; };
  }, [endpoint, assetId]);

  async function recognize() {
    setStatus("recognizing");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId }),
      });
      const data = await response.json() as { spec?: FigureSpec; svg?: string; unsupported?: boolean; reason?: string; error?: string };
      if (data.error) { setMessage(data.error); setStatus("error"); return; }
      if (data.unsupported) { setMessage(data.reason ?? "这张图不在可重绘的模板范围内"); setStatus("idle"); return; }
      setSpec(data.spec ?? null);
      setSvg(data.svg ?? null);
      setDraft(data.spec ?? null);
      setPointsText(pointsToText(data.spec?.points));
      setSegmentsText(segmentsToText(data.spec?.segments));
      setShowOriginal(false);
      setMessage("已生成重绘，先对照原图确认没问题再导出");
      setStatus("idle");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "识别失败");
      setStatus("error");
    }
  }

  async function saveDraft() {
    if (!draft) return;
    setStatus("saving");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId, spec: draft }),
      });
      const data = await response.json() as { spec?: FigureSpec; svg?: string; error?: string };
      if (data.error) { setMessage(data.error); setStatus("error"); return; }
      setSpec(data.spec ?? draft);
      setSvg(data.svg ?? null);
      setMessage("参数已保存");
      setStatus("idle");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
      setStatus("error");
    }
  }

  async function clear() {
    setStatus("saving");
    try {
      await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId, clear: true }),
      });
      setSpec(null);
      setSvg(null);
      setDraft(null);
      setShowOriginal(true);
      setMessage("已回到原图");
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  const busy = status === "recognizing" || status === "saving";
  const preview = useMemo(() => {
    if (showOriginal || !svg) return null;
    return <div className="figure-redraw-svg" dangerouslySetInnerHTML={{ __html: svg }} />;
  }, [showOriginal, svg]);

  return (
    <div className="figure-redraw">
      <div className="figure-redraw-head">
        <span className="figure-redraw-title">图形重绘</span>
        {spec && <span className="figure-redraw-tag">{TEMPLATE_LABELS[spec.template] ?? spec.template}</span>}
        <div className="figure-redraw-actions">
          {svg && (
            <button type="button" className="figure-redraw-btn" onClick={() => setShowOriginal((value) => !value)}>
              {showOriginal ? "看重绘" : "看原图"}
            </button>
          )}
          {draft && spec?.template === "conic" && (
            <button type="button" className={`figure-redraw-btn${boardMode ? " primary" : ""}`} onClick={() => setBoardMode((value) => !value)}>
              {boardMode ? "返回预览" : "专业编辑（可拖动）"}
            </button>
          )}
          {draft && spec?.template === "conic" && (
            <button type="button" className="figure-redraw-btn" onClick={() => { setBoardMode(true); setExpanded(true); }}>放大编辑</button>
          )}
          <button type="button" className="figure-redraw-btn primary" onClick={recognize} disabled={busy}>
            {status === "recognizing" ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
            {spec ? "重新识别" : "识别为可编辑图形"}
          </button>
          {spec && (
            <button type="button" className="figure-redraw-btn" onClick={clear} disabled={busy}>
              <Undo2 size={13} /> 回到原图
            </button>
          )}
        </div>
      </div>

      {boardMode && draft && (
        <FigureBoard
          spec={draft}
          onChange={(patch) => {
            const next = { ...draft, ...patch };
            setDraft(next);
            setPointsText(pointsToText(next.points));
            setSegmentsText(segmentsToText(next.segments));
          }}
        />
      )}

      <div className="figure-redraw-stage" style={boardMode ? { display: "none" } : undefined}>
        {status === "loading" ? <span className="figure-redraw-hint">读取中…</span>
          : showOriginal || !svg ? (originalPreview ?? <span className="figure-redraw-hint">按「识别为可编辑图形」把这张图变成可修改的版本</span>)
          : preview}
      </div>

      <WorkbenchDialog open={expanded} className="wb-figure-editor-dialog" titleId="figure-editor-title" onClose={() => setExpanded(false)}>
        <header className="wb-dialog-header">
          <div><h2 id="figure-editor-title">编辑图形</h2><p>拖动点修改位置，连线会自动跟随；滚轮缩放，或按住空白处平移</p></div>
          <button type="button" className="wb-icon-button" aria-label="关闭图形编辑" onClick={() => setExpanded(false)}>×</button>
        </header>
        <div className="wb-dialog-body">
          {draft && (
            <FigureBoard
              spec={draft}
              height={520}
              interactive
              onChange={(patch) => {
                const next = { ...draft, ...patch };
                setDraft(next);
                setPointsText(pointsToText(next.points));
                setSegmentsText(segmentsToText(next.segments));
              }}
            />
          )}
        </div>
        <footer className="wb-dialog-footer">
          <span>拖好之后记得点「保存参数」</span>
          <button type="button" className="wb-button" onClick={() => setExpanded(false)}>关闭</button>
          <button type="button" className="wb-button wb-primary" onClick={async () => { await saveDraft(); setExpanded(false); }} disabled={busy}>保存参数</button>
        </footer>
      </WorkbenchDialog>

      {message && <p className={status === "error" ? "figure-redraw-note error" : "figure-redraw-note"}>
        {status === "error" && <TriangleAlert size={12} />} {message}
      </p>}

      {draft && (
        <div className="figure-redraw-form">
          <div className="figure-redraw-form-title">参数（改完记得保存）</div>
          <div className="figure-redraw-grid">
            {Object.entries(draft.params).map(([key, value]) => (
              <label key={key}>
                <span>{paramLabel(draft.template, key)}</span>
                <input
                  type="number"
                  step="0.1"
                  value={value}
                  onChange={(event) => setDraft({ ...draft, params: { ...draft.params, [key]: Number(event.target.value) } })}
                />
              </label>
            ))}
            <label className="wide">
              <span>顶点字母（逗号分隔）</span>
              <input
                value={draft.labels.join(",")}
                onChange={(event) => setDraft({ ...draft, labels: event.target.value.split(/[,，]/).map((item) => item.trim()).filter(Boolean) })}
              />
            </label>
            {draft.template === "conic" && (
              <>
                <label className="wide">
                  <span>额外点（名称:x,y，分号分隔）</span>
                  <input
                    value={pointsText}
                    placeholder="P:1.8,1.6; Q:3.2,1.9"
                    onChange={(event) => { setPointsText(event.target.value); setDraft({ ...draft, points: textToPoints(event.target.value) }); }}
                  />
                </label>
                <label className="wide">
                  <span>连线（A-B，逗号分隔；焦点写 F1/F2，虚线加(虚)）</span>
                  <input
                    value={segmentsText}
                    placeholder="F1-P, P-F2, P-Q"
                    onChange={(event) => { setSegmentsText(event.target.value); setDraft({ ...draft, segments: textToSegments(event.target.value) }); }}
                  />
                </label>
              </>
            )}
            <label className="wide figure-redraw-check">
              <input
                type="checkbox"
                checked={draft.showHidden !== false}
                onChange={(event) => setDraft({ ...draft, showHidden: event.target.checked })}
              />
              <span>画不可见棱（虚线）</span>
            </label>
          </div>
          <div className="figure-redraw-form-actions">
            <button type="button" className="figure-redraw-btn primary" onClick={saveDraft} disabled={busy}>
              {status === "saving" ? <LoaderCircle size={13} className="spin" /> : <Save size={13} />} 保存参数
            </button>
            <span className="figure-redraw-hint">图注：{label}</span>
          </div>
        </div>
      )}
    </div>
  );
}
