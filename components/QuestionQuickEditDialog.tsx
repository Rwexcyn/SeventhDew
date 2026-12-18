"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Check, ExternalLink, LoaderCircle, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "../lib/types";
import { difficultyLabels, difficultyOrder, typeLabels } from "../lib/question-labels";
import { stageFromGrade } from "../lib/education-taxonomy";
import { MathText } from "./MathText";

type QuestionOption = { key: string; content: string };

export type PatchedQuestionFields = {
  id: string;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answer: string;
  analysis: string;
  difficulty: QuestionDifficulty | null;
  teacherNote?: string;
  tags: string[];
};

const defaultChoiceKeys = ["A", "B", "C", "D"];

function isChoiceType(type: QuestionType) {
  return type === "single" || type === "multiple";
}

function nextOptionKey(options: QuestionOption[]) {
  const used = new Set(options.map((item) => item.key.trim().toUpperCase()));
  for (let code = 65; code <= 90; code += 1) {
    const letter = String.fromCharCode(code);
    if (!used.has(letter)) return letter;
  }
  return String(options.length + 1);
}

export function QuestionQuickEditDialog({
  question,
  availableTags,
  onClose,
  onSaved,
}: {
  question: QuestionWithSource;
  availableTags: string[];
  onClose: () => void;
  onSaved: (updated: PatchedQuestionFields) => void;
}) {
  const [type, setType] = useState<QuestionType>(question.type);
  const [difficulty, setDifficulty] = useState<QuestionDifficulty | "">(question.difficulty ?? "");
  const [stem, setStem] = useState(question.stem);
  const [options, setOptions] = useState<QuestionOption[]>(() =>
    question.options?.length
      ? question.options.map((item) => ({ key: item.key, content: item.content }))
      : isChoiceType(question.type)
        ? defaultChoiceKeys.map((key) => ({ key, content: "" }))
        : [],
  );
  const [answer, setAnswer] = useState(question.answer);
  const [analysis, setAnalysis] = useState(question.analysis);
  const [teacherNote, setTeacherNote] = useState(question.teacherNote ?? "");
  const [tags, setTags] = useState<string[]>(question.tags);
  const [catalogTags, setCatalogTags] = useState<string[]>(() =>
    Array.from(new Set([...question.tags, ...availableTags])),
  );
  const [newTagName, setNewTagName] = useState("");
  const [addingTag, setAddingTag] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const subject = question.source.subject && question.source.subject !== "未设置学科" ? question.source.subject : "数学";
  const stage = stageFromGrade(question.source.grade);
  const canOpenReview = question.source.origin === "original" && !question.source.sourceRemoved;

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const params = new URLSearchParams({ subject, stage });
        const response = await fetch(`/api/tag-catalog?${params}`, { signal: controller.signal });
        const result = await response.json().catch(() => ({})) as { tags?: Array<{ name: string }> };
        if (!response.ok || !Array.isArray(result.tags) || controller.signal.aborted) return;
        const names = result.tags.map((item) => item.name);
        setCatalogTags((current) => Array.from(new Set([...names, ...current])));
      } catch {
        // 忽略标签库预取失败，仍可使用已有标签列表
      }
    })();
    return () => controller.abort();
  }, [stage, subject]);

  const unselectedTags = useMemo(
    () => catalogTags.filter((tag) => !tags.includes(tag)),
    [catalogTags, tags],
  );

  function handleTypeChange(nextType: QuestionType) {
    setType(nextType);
    if (isChoiceType(nextType) && options.length === 0) {
      setOptions(defaultChoiceKeys.map((key) => ({ key, content: "" })));
    }
  }

  function updateOption(index: number, patch: Partial<QuestionOption>) {
    setOptions((items) => items.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  }

  function addOption() {
    setOptions((items) => [...items, { key: nextOptionKey(items), content: "" }]);
  }

  function removeOption(index: number) {
    setOptions((items) => items.filter((_, idx) => idx !== index));
  }

  function toggleTag(name: string) {
    setTags((current) => (current.includes(name) ? current.filter((item) => item !== name) : [...current, name]));
  }

  async function createAndAddTag() {
    const trimmed = newTagName.trim().replace(/^#/, "");
    if (!trimmed || addingTag) return;
    if (catalogTags.includes(trimmed)) {
      if (!tags.includes(trimmed)) setTags((current) => [...current, trimmed]);
      setNewTagName("");
      return;
    }
    setAddingTag(true);
    setError("");
    try {
      const response = await fetch("/api/tag-catalog", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, stage, name: trimmed }),
      });
      const result = await response.json().catch(() => ({})) as { tags?: Array<{ name: string }>; error?: string };
      if (!response.ok) throw new Error(result.error ?? "新建标签失败");
      if (Array.isArray(result.tags)) {
        setCatalogTags((current) => Array.from(new Set([...result.tags!.map((item) => item.name), ...current])));
      } else {
        setCatalogTags((current) => Array.from(new Set([trimmed, ...current])));
      }
      setTags((current) => (current.includes(trimmed) ? current : [...current, trimmed]));
      setNewTagName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建标签失败");
    } finally {
      setAddingTag(false);
    }
  }

  async function handleSave() {
    if (saving) return;
    if (!stem.trim()) {
      setError("题干不能为空");
      return;
    }
    const normalizedOptions = isChoiceType(type)
      ? options
          .map((item) => ({ key: item.key.trim(), content: item.content }))
          .filter((item) => item.key.length > 0)
      : [];
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/questions/${encodeURIComponent(question.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          difficulty: difficulty || null,
          stem,
          options: normalizedOptions,
          answer,
          analysis,
          teacherNote,
          tags,
        }),
      });
      const result = await response.json().catch(() => ({})) as { question?: PatchedQuestionFields; error?: string };
      if (!response.ok || !result.question) throw new Error(result.error ?? "题目保存失败");
      onSaved(result.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : "题目保存失败");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        onClose();
      } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !saving) {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const subtitle = question.source.sourceRemoved
    ? "原卷文件已删除，可直接修改题目内容与答案解析（原有题图自动保留）"
    : question.source.origin === "generated"
      ? "AI 变式题，可直接修改题目内容与答案解析（原有题图自动保留）"
      : question.source.origin === "imported"
        ? "共享包导入题，可直接修改题目内容与答案解析（原有题图自动保留）"
        : "快速订正题目文字、选项、答案、解析与标签";

  return (
    <div
      className="variation-dialog-backdrop bank-edit-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section className="variation-dialog bank-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="bank-edit-title">
        <header>
          <span className="bank-edit-icon"><Pencil size={17} /></span>
          <div>
            <h2 id="bank-edit-title">编辑题目 · 第 {question.number} 题</h2>
            <p>{subtitle}</p>
          </div>
          <div className="bank-edit-header-tools">
            {canOpenReview && (
              <Link className="btn bank-edit-review-link" href={`/review/${question.source.documentId}?question=${encodeURIComponent(question.id)}`}>
                <ExternalLink size={13} /> 对照原卷
              </Link>
            )}
            <button type="button" className="bank-edit-close" disabled={saving} onClick={onClose} aria-label="关闭">
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="bank-edit-body">
          <div className="bank-edit-meta-row bank-edit-meta-4">
            <label className="bank-edit-type-field">
              <span>题型</span>
              <select value={type} onChange={(event) => handleTypeChange(event.target.value as QuestionType)}>
                {Object.entries(typeLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="bank-edit-type-field">
              <span>难度</span>
              <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as QuestionDifficulty | "")}>
                <option value="">未标注</option>
                {difficultyOrder.map((key) => (
                  <option key={key} value={key}>{difficultyLabels[key]}</option>
                ))}
              </select>
            </label>
            <div className="bank-edit-source-chip" title={question.source.documentName}>
              <span>来源</span>
              <strong>{question.source.documentName}</strong>
            </div>
            <button type="button" className="btn bank-edit-preview-toggle" onClick={() => setShowPreview((value) => !value)}>
              {showPreview ? "隐藏公式预览" : "显示公式预览"}
            </button>
          </div>

          {question.assets.length > 0 && (
            <div className="bank-edit-assets-note">
              <span>已关联 {question.assets.length} 张图片（保存时自动保留）</span>
              <div className="bank-edit-asset-thumbs">
                {question.assets.filter((asset) => asset.url).map((asset) => (
                  <Image key={asset.id} src={asset.url!} width={120} height={80} alt={asset.label || "题图"} unoptimized />
                ))}
              </div>
            </div>
          )}

          <label className="bank-edit-field">
            <span>题干（支持 LaTeX，如 $x^2+1$）</span>
            <textarea rows={4} value={stem} onChange={(event) => setStem(event.target.value)} placeholder="输入题干内容" />
          </label>
          {showPreview && stem.trim() && (
            <div className="bank-edit-preview" aria-label="题干预览">
              <small>题干预览</small>
              <div><MathText text={stem} /></div>
            </div>
          )}

          {isChoiceType(type) && (
            <div className="bank-edit-options-block">
              <div className="bank-edit-block-head">
                <span>选项</span>
                <button type="button" className="btn" onClick={addOption}><Plus size={13} /> 添加选项</button>
              </div>
              <div className="bank-edit-options-list">
                {options.map((option, index) => (
                  <div key={index} className="bank-edit-option-row">
                    <input
                      className="bank-edit-option-key"
                      aria-label={`选项 ${index + 1} 标识`}
                      value={option.key}
                      maxLength={8}
                      onChange={(event) => updateOption(index, { key: event.target.value })}
                    />
                    <input
                      className="bank-edit-option-content"
                      aria-label={`选项 ${option.key || index + 1} 内容`}
                      value={option.content}
                      onChange={(event) => updateOption(index, { content: event.target.value })}
                      placeholder="输入选项内容"
                    />
                    <button type="button" className="bank-edit-option-remove" title="删除选项" aria-label={`删除选项 ${option.key}`} onClick={() => removeOption(index)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
              {showPreview && options.some((item) => item.content.trim()) && (
                <div className="bank-edit-preview bank-edit-options-preview">
                  <small>选项预览</small>
                  <div className="bank-options">
                    {options.map((option, index) => (
                      <span key={index}><b>{option.key}</b><MathText text={option.content} /></span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <label className="bank-edit-field">
            <span>答案</span>
            <textarea rows={2} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="输入答案" />
          </label>
          {showPreview && answer.trim() && (
            <div className="bank-edit-preview" aria-label="答案预览">
              <small>答案预览</small>
              <div><MathText text={answer} /></div>
            </div>
          )}

          <label className="bank-edit-field">
            <span>解析</span>
            <textarea rows={4} value={analysis} onChange={(event) => setAnalysis(event.target.value)} placeholder="输入解析过程" />
          </label>
          {showPreview && analysis.trim() && (
            <div className="bank-edit-preview" aria-label="解析预览">
              <small>解析预览</small>
              <div><MathText text={analysis} /></div>
            </div>
          )}

          <label className="bank-edit-field bank-edit-teacher-note">
            <span>教学私房批注（仅老师可见：易错点、秒杀口诀、预计讲解时长等）</span>
            <textarea
              rows={2}
              value={teacherNote}
              maxLength={4000}
              onChange={(event) => setTeacherNote(event.target.value)}
              placeholder="例：学生易漏讨论 a=0；第(2)问可用特殊值验证；课堂讲透约 8 分钟"
            />
          </label>

          <div className="bank-edit-tags-block">
            <div className="bank-edit-block-head">
              <span>知识点标签</span>
              <div className="bank-edit-tag-add">
                <input
                  value={newTagName}
                  maxLength={32}
                  onChange={(event) => setNewTagName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void createAndAddTag();
                    }
                  }}
                  placeholder="新建自定义标签…"
                />
                <button type="button" className="btn" disabled={addingTag || !newTagName.trim()} onClick={() => void createAndAddTag()}>
                  <Plus size={12} /> 添加
                </button>
              </div>
            </div>
            <div className="bank-edit-tag-list">
              {tags.map((tag) => (
                <button type="button" key={tag} className="bank-edit-tag active" onClick={() => toggleTag(tag)}>
                  <Check size={11} /> {tag} <X size={11} />
                </button>
              ))}
              {unselectedTags.slice(0, 24).map((tag) => (
                <button type="button" key={tag} className="bank-edit-tag" onClick={() => toggleTag(tag)}>
                  + {tag}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <footer>
          <p>按 ⌘+Enter / Ctrl+Enter 可快捷保存，Esc 关闭</p>
          <div>
            <button type="button" className="btn" disabled={saving} onClick={onClose}>取消</button>
            <button type="button" className="btn btn-primary" disabled={saving || !stem.trim()} onClick={() => void handleSave()}>
              {saving ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />}
              {saving ? "保存中…" : "保存修改"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
