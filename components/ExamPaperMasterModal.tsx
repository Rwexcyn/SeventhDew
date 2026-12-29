"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  LoaderCircle,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";
import { stageLabel, type EducationStage } from "../lib/education-taxonomy";
import {
  DEFAULT_GAOKAO_MATH_TAGS,
  DEFAULT_MIDDLE_MATH_TAGS,
  DIFFICULTY_RATIO_PRESETS,
  MASTER_STRUCTURE_PRESETS,
  computePaperDifficultyCurve,
  finalizeMasterPlan,
  normalizeDifficultyRatio,
  planMasterPaperFromBank,
  type DifficultyRatio,
  type MasterResolvedSlot,
  type MasterStructureId,
} from "../lib/paper-master";
import type { PaperSection } from "../lib/paper-templates";
import { difficultyLabels } from "../lib/question-labels";
import type { QuestionWithSource } from "../lib/types";
import { DifficultyCurveChart } from "./DifficultyCurveChart";

type ModelProfileBrief = {
  id: string;
  displayName: string;
};

export function ExamPaperMasterModal({
  open,
  onClose,
  pool,
  availableTags,
  subject,
  stage,
  onApplyMasterPaper,
}: {
  open: boolean;
  onClose: () => void;
  pool: QuestionWithSource[];
  availableTags: string[];
  subject: string;
  stage: EducationStage;
  onApplyMasterPaper: (result: {
    title: string;
    subtitle: string;
    templateId: string;
    sections: PaperSection[];
    newQuestions: QuestionWithSource[];
    summaryMessage: string;
  }) => void;
}) {
  const [structureId, setStructureId] = useState<MasterStructureId>("gaokao_8335");
  const [ratio, setRatio] = useState<DifficultyRatio>({ basic: 30, middle: 50, advanced: 20 });
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [excludeDays, setExcludeDays] = useState<number>(90);
  const [strictTagCoverage, setStrictTagCoverage] = useState<boolean>(true);
  const [customTitle, setCustomTitle] = useState(
    `${stageLabel(stage)}${subject}标准模拟卷（8+3+3+5）`,
  );

  const [profiles, setProfiles] = useState<ModelProfileBrief[]>([]);
  const [profileId, setProfileId] = useState("");
  const [fillingAi, setFillingAi] = useState(false);
  const [aiCache, setAiCache] = useState<{ key: string; map: Record<number, QuestionWithSource> }>({
    key: "",
    map: {},
  });
  const [error, setError] = useState("");
  const [statusNote, setStatusNote] = useState("");

  const blueprintKey = useMemo(
    () =>
      JSON.stringify([
        structureId,
        ratio.basic,
        ratio.middle,
        ratio.advanced,
        selectedTags,
        excludeDays,
        strictTagCoverage,
      ]),
    [structureId, ratio.basic, ratio.middle, ratio.advanced, selectedTags, excludeDays, strictTagCoverage],
  );
  const aiFilledMap = useMemo(
    () => (aiCache.key === blueprintKey ? aiCache.map : {}),
    [aiCache, blueprintKey],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/model-profiles", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { profiles?: Array<{ id: string; displayName: string; enabled?: boolean }>; selectedProfileId?: string }) => {
        if (cancelled || !Array.isArray(data?.profiles)) return;
        const enabled = data.profiles.filter((p) => p.enabled !== false);
        setProfiles(enabled);
        if (data.selectedProfileId) setProfileId(data.selectedProfileId);
        else if (enabled[0]) setProfileId(enabled[0].id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  const tagChoices = useMemo(() => {
    const defaults = stage === "middle" ? [...DEFAULT_MIDDLE_MATH_TAGS] : [...DEFAULT_GAOKAO_MATH_TAGS];
    return Array.from(new Set([...availableTags, ...(subject === "数学" ? defaults : [])])).slice(0, 36);
  }, [availableTags, stage, subject]);

  const basePlan = useMemo(
    () =>
      planMasterPaperFromBank(pool, {
        structureId,
        difficultyRatio: ratio,
        targetTags: selectedTags,
        excludeRecentDays: excludeDays,
        strictTagCoverage,
        stage,
        subject,
      }),
    [pool, structureId, ratio, selectedTags, excludeDays, strictTagCoverage, stage, subject],
  );

  // Overlay any AI-filled questions onto gap slots
  const mergedPlan = useMemo(() => {
    const aiEntries = Object.keys(aiFilledMap);
    if (!aiEntries.length) return basePlan;
    const nextSlots: MasterResolvedSlot[] = basePlan.slots.map((slot) => {
      const filledQ = aiFilledMap[slot.slotNumber];
      if (!filledQ) return slot;
      return {
        ...slot,
        source: "ai",
        questionId: filledQ.id,
        matchedTags: filledQ.tags,
        actualDifficulty: filledQ.difficulty ?? slot.targetDifficulty,
        gapReason: undefined,
      };
    });
    return finalizeMasterPlan(basePlan.structure, basePlan.ratio, basePlan.targetTags, nextSlots);
  }, [basePlan, aiFilledMap]);

  const curve = useMemo(
    () => computePaperDifficultyCurve({ slots: mergedPlan.slots }),
    [mergedPlan.slots],
  );

  if (!open) return null;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const applyRatioPreset = (next: DifficultyRatio) => {
    setRatio(normalizeDifficultyRatio(next));
  };

  const commitToBuilder = (planToApply = mergedPlan, extraQuestions = Object.values(aiFilledMap)) => {
    if (!planToApply.selectedQuestionIds.length) {
      setError("当前题库为空且尚未执行 AI 补题，请先开启 AI 补齐缺口或前往题库录题");
      return;
    }
    const aiCount = planToApply.slots.filter((s) => s.source === "ai").length;
    const bankCount = planToApply.slots.filter((s) => s.source === "bank").length;
    const templateId = stage === "middle" ? "preset-middle-math-exam" : "preset-gaokao-8335";
    onApplyMasterPaper({
      title: customTitle.trim() || `${stageLabel(stage)}${subject}${planToApply.structure.name}`,
      subtitle: `满分 ${planToApply.structure.totalScore} 分 · 考试用时 ${planToApply.structure.suggestedMinutes} 分钟`,
      templateId,
      sections: planToApply.sections,
      newQuestions: extraQuestions,
      summaryMessage: `📐 整卷命题大师已成套：题库优选 ${bankCount} 题${aiCount ? ` + 缺口考点 AI 原创补题 ${aiCount} 题` : ""}（梯次吻合度 ${curve.waveAlignmentScore}%）。`,
    });
    onClose();
  };

  const handleAiFillAndAssemble = async () => {
    if (mergedPlan.gapCount === 0) {
      commitToBuilder(mergedPlan, Object.values(aiFilledMap));
      return;
    }
    if (!profiles.length) {
      setError("当前尚未配置已启用的 AI 模型，无法自动补齐缺口题；可先使用题库已有好题成套，或前往「模型配置」添加模型。");
      return;
    }
    setFillingAi(true);
    setError("");
    setStatusNote(`正在按高考标准梯度为 ${mergedPlan.gapCount} 个缺口题位原创命制并执行 Python 验算…`);
    try {
      const res = await fetch("/api/papers/master-fill-gaps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subject,
          stage,
          paperTitle: customTitle,
          profileId: profileId || undefined,
          gaps: mergedPlan.gaps.map((g) => ({
            slotNumber: g.slotNumber,
            type: g.type,
            score: g.score,
            targetDifficulty: g.targetDifficulty,
            targetTag: g.targetTag,
          })),
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(payload?.filled)) {
        throw new Error(payload?.error || `AI 补题失败（HTTP ${res.status}）`);
      }
      const nextMap: Record<number, QuestionWithSource> = { ...aiFilledMap };
      for (const item of payload.filled as Array<{ slotNumber: number; question: QuestionWithSource }>) {
        if (item?.question?.id) {
          nextMap[item.slotNumber] = item.question;
        }
      }
      setAiCache({ key: blueprintKey, map: nextMap });

      const finalSlots: MasterResolvedSlot[] = basePlan.slots.map((slot) => {
        const q = nextMap[slot.slotNumber];
        if (!q) return slot;
        return {
          ...slot,
          source: "ai",
          questionId: q.id,
          matchedTags: q.tags,
          actualDifficulty: q.difficulty ?? slot.targetDifficulty,
          gapReason: undefined,
        };
      });
      const finalPlan = finalizeMasterPlan(basePlan.structure, basePlan.ratio, basePlan.targetTags, finalSlots);
      setStatusNote(`✓ 已成功补齐 ${payload.filled.length} 道缺口原创题并自动入库！`);
      commitToBuilder(finalPlan, Object.values(nextMap));
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 补齐缺口题失败");
    } finally {
      setFillingAi(false);
    }
  };

  return (
    <div className="qm-master-backdrop" role="dialog" aria-modal="true" aria-label="整卷智能命题大师">
      <div className="qm-master-modal">
        <header className="qm-master-head">
          <div className="qm-master-title">
            <span className="qm-master-icon"><Compass size={19} /></span>
            <div>
              <h2>整卷智能命题大师 · 8+3+3+5 标准蓝图</h2>
              <p>设定考点范围与难度比例，自动「题库优选好题 + 缺口考点 AI 补题」，一键成套并生成整卷难度波浪曲线</p>
            </div>
          </div>
          <button type="button" className="qm-master-close" onClick={onClose} aria-label="关闭整卷命题大师">
            <X size={18} />
          </button>
        </header>

        <div className="qm-master-body">
          {/* Left Configuration Column */}
          <aside className="qm-master-config">
            <div className="qm-master-field">
              <label htmlFor="qm-master-title-inp">整卷标题</label>
              <input
                id="qm-master-title-inp"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </div>

            <div className="qm-master-field">
              <span>1. 试卷结构模板</span>
              <div className="qm-master-struct-list">
                {MASTER_STRUCTURE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`qm-master-struct-btn${structureId === preset.id ? " active" : ""}`}
                    onClick={() => {
                      setStructureId(preset.id);
                      if (preset.id === "gaokao_8335") setCustomTitle(`${stageLabel(stage)}${subject}标准模拟卷（8+3+3+5）`);
                      else if (preset.id === "gaokao_8446") setCustomTitle(`${stageLabel(stage)}${subject}综合联考卷（8+4+4+6）`);
                      else setCustomTitle(`${stageLabel(stage)}${subject}限时周测卷（6+2+2+2）`);
                    }}
                  >
                    <div className="qm-master-struct-top">
                      <strong>{preset.name}</strong>
                      <span className="boost-pill">{preset.badge}</span>
                    </div>
                    <small>{preset.description}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="qm-master-field">
              <div className="studio-field-head">
                <span>2. 难度梯度比例（基础 : 中档 : 拔高）</span>
                <strong>{ratio.basic}% : {ratio.middle}% : {ratio.advanced}%</strong>
              </div>
              <div className="qm-master-ratio-pills">
                {DIFFICULTY_RATIO_PRESETS.map((p) => {
                  const isCurrent =
                    ratio.basic === p.ratio.basic &&
                    ratio.middle === p.ratio.middle &&
                    ratio.advanced === p.ratio.advanced;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`studio-pill${isCurrent ? " active" : ""}`}
                      title={p.desc}
                      onClick={() => applyRatioPreset(p.ratio)}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <div className="qm-master-sliders">
                <label>
                  <span>基础 {ratio.basic}%</span>
                  <input
                    type="range"
                    min={10}
                    max={60}
                    step={5}
                    value={ratio.basic}
                    onChange={(e) => {
                      const nextBasic = Number(e.target.value);
                      const remain = Math.max(0, 100 - nextBasic);
                      const nextAdv = Math.min(remain, ratio.advanced);
                      setRatio({ basic: nextBasic, middle: remain - nextAdv, advanced: nextAdv });
                    }}
                  />
                </label>
                <label>
                  <span>拔高/压轴 {ratio.advanced}%</span>
                  <input
                    type="range"
                    min={10}
                    max={50}
                    step={5}
                    value={ratio.advanced}
                    onChange={(e) => {
                      const nextAdv = Number(e.target.value);
                      const remain = Math.max(0, 100 - nextAdv);
                      const nextBasic = Math.min(remain, ratio.basic);
                      setRatio({ basic: nextBasic, middle: remain - nextBasic, advanced: nextAdv });
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="qm-master-field">
              <div className="studio-field-head">
                <span>3. 考查考点范围（{selectedTags.length ? `已锁定 ${selectedTags.length} 个` : "默认全考纲主干均衡"}）</span>
                {selectedTags.length > 0 && (
                  <button type="button" className="text-button" onClick={() => setSelectedTags([])}>
                    恢复全考纲均衡
                  </button>
                )}
              </div>
              <div className="qm-master-tag-pool">
                {tagChoices.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`studio-pill${selectedTags.includes(tag) ? " active" : ""}`}
                    onClick={() => toggleTag(tag)}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </div>

            <div className="qm-master-row-2">
              <label className="qm-master-field">
                <span>防撞题周期</span>
                <select value={excludeDays} onChange={(e) => setExcludeDays(Number(e.target.value))}>
                  <option value={0}>不限近期使用</option>
                  <option value={30}>排除近 30 天已用</option>
                  <option value={90}>排除近 90 天已用</option>
                  <option value={180}>排除近半年已用</option>
                </select>
              </label>
              {profiles.length > 0 && (
                <label className="qm-master-field">
                  <span>缺口 AI 补题模型</span>
                  <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.displayName}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <label className="studio-switch-row">
              <input
                type="checkbox"
                checked={strictTagCoverage}
                onChange={(e) => setStrictTagCoverage(e.target.checked)}
              />
              <span>所选考点若本地题库无储备，强制预留缺口交由 AI 原创补齐</span>
            </label>
          </aside>

          {/* Right Live Blueprint & Difficulty Curve Preview */}
          <section className="qm-master-preview">
            <div className="qm-master-kpis">
              <div className="qm-master-kpi">
                <span>标准总分 / 题量</span>
                <strong>{mergedPlan.structure.totalScore} 分 · {mergedPlan.structure.totalQuestions} 题</strong>
              </div>
              <div className="qm-master-kpi is-good">
                <span>题库优选命中</span>
                <strong>{mergedPlan.slots.filter((s) => s.source === "bank").length} 题</strong>
              </div>
              <div className={`qm-master-kpi ${mergedPlan.gapCount > 0 ? "is-warn" : "is-good"}`}>
                <span>缺口考点待 AI 补题</span>
                <strong>{mergedPlan.gapCount} 题</strong>
              </div>
              <div className="qm-master-kpi">
                <span>AI 已补入库</span>
                <strong>{mergedPlan.slots.filter((s) => s.source === "ai").length} 题</strong>
              </div>
            </div>

            <DifficultyCurveChart curve={curve} />

            {error && (
              <div className="studio-alert error" role="alert">
                <AlertTriangle size={15} /> {error}
              </div>
            )}
            {statusNote && (
              <div className="studio-alert ok" role="status">
                {fillingAi ? <LoaderCircle size={15} className="spin" /> : <CheckCircle2 size={15} />}
                <span>{statusNote}</span>
              </div>
            )}

            <div className="qm-master-slots-wrap">
              <div className="qm-master-slots-head">
                <strong>整卷 {mergedPlan.slots.length} 题双向蓝图席位表</strong>
                <small>每个大题内部自动按「送分 → 中档 → 把关压轴」排布</small>
              </div>
              <div className="qm-master-slots-grid">
                {mergedPlan.slots.map((slot) => (
                  <div key={slot.slotNumber} className={`qm-master-slot is-${slot.source}`}>
                    <div className="qm-master-slot-top">
                      <span className="qm-master-slot-no">第 {slot.slotNumber} 题</span>
                      <span className="qm-master-slot-type">{slot.typeLabel} · {slot.score}分</span>
                      <span className={`qm-master-slot-diff diff-${slot.actualDifficulty ?? slot.targetDifficulty}`}>
                        {difficultyLabels[slot.actualDifficulty ?? slot.targetDifficulty]}
                      </span>
                    </div>
                    <div className="qm-master-slot-tag">
                      #{slot.matchedTags[0] || slot.targetTag}
                    </div>
                    <div className="qm-master-slot-source">
                      {slot.source === "bank" && <><Check size={11} /> 题库优选就绪</>}
                      {slot.source === "ai" && <><Sparkles size={11} /> AI 补题已入库</>}
                      {slot.source === "gap" && <span title={slot.gapReason}>⚡ 缺口待 AI 补题</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <footer className="qm-master-foot">
          <div className="qm-master-foot-hint">
            {mergedPlan.gapCount > 0 ? (
              <span>
                检测到 <strong>{mergedPlan.gapCount}</strong> 个缺口题位
                {mergedPlan.uncoveredTargetTags.length > 0
                  ? `（缺口考点：${mergedPlan.uncoveredTargetTags.slice(0, 3).map((t) => `#${t}`).join("、")}）`
                  : ""}
                ，可一键调用 AI 补齐为完整 {mergedPlan.structure.totalScore} 分套卷。
              </span>
            ) : (
              <span>✓ 全部 {mergedPlan.slots.length} 个标准题位已配齐，可直接一键生成 A4 试卷！</span>
            )}
            {!profiles.length && mergedPlan.gapCount > 0 && (
              <> · <Link href="/settings/models">去配置 AI 模型</Link></>
            )}
          </div>
          <div className="qm-master-foot-actions">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            {mergedPlan.gapCount > 0 && mergedPlan.bankFilledCount > 0 && (
              <button
                type="button"
                className="btn"
                disabled={fillingAi}
                onClick={() => commitToBuilder(mergedPlan, Object.values(aiFilledMap))}
              >
                仅用题库已选 {mergedPlan.bankFilledCount} 题成套
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={fillingAi || (mergedPlan.gapCount > 0 && !profiles.length && mergedPlan.bankFilledCount === 0)}
              onClick={() => void handleAiFillAndAssemble()}
            >
              {fillingAi ? (
                <><LoaderCircle size={14} className="spin" /> 正在 AI 补题并组卷…</>
              ) : mergedPlan.gapCount > 0 && profiles.length > 0 ? (
                <><WandSparkles size={14} /> AI 补齐 {mergedPlan.gapCount} 道缺口题并一键成套</>
              ) : (
                <><Check size={14} /> 一键成套进入 A4 排版</>
              )}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
