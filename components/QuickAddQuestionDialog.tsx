"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardPaste, ImagePlus, LoaderCircle, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "../lib/types";
import { difficultyLabels, difficultyOrder, typeLabels } from "../lib/question-labels";
import { gradesByStage, type EducationStage } from "../lib/education-taxonomy";
import { MathText } from "./MathText";

type QuestionOption = { key: string; content: string };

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

function readBlobAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

export function QuickAddQuestionDialog({
  subject,
  stage,
  availableTags,
  defaultGrade,
  onClose,
  onCreated,
}: {
  subject: string;
  stage: EducationStage;
  availableTags: string[];
  defaultGrade?: string;
  onClose: () => void;
  onCreated: (question: QuestionWithSource) => void;
}) {
  const stageGrades = gradesByStage[stage];
  const [grade, setGrade] = useState(defaultGrade && stageGrades.includes(defaultGrade) ? defaultGrade : stageGrades[0] ?? "高一");
  const [sourceLabel, setSourceLabel] = useState("");
  const [type, setType] = useState<QuestionType>("single");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty | "">("medium");
  const [stem, setStem] = useState("");
  const [options, setOptions] = useState<QuestionOption[]>(() => defaultChoiceKeys.map((key) => ({ key, content: "" })));
  const [answer, setAnswer] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [catalogTags, setCatalogTags] = useState<string[]>(availableTags);
  const [newTagName, setNewTagName] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [attachImage, setAttachImage] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const params = new URLSearchParams({ subject, stage });
        const response = await fetch(`/api/tag-catalog?${params}`, { signal: controller.signal });
        const result = await response.json().catch(() => ({})) as { tags?: Array<{ name: string }> };
        if (!response.ok || !Array.isArray(result.tags) || controller.signal.aborted) return;
        setCatalogTags((current) => Array.from(new Set([...result.tags!.map((item) => item.name), ...current])));
      } catch {}
    })();
    return () => controller.abort();
  }, [stage, subject]);

  // 监听全局 Ctrl+V / Cmd+V 粘贴截图
  useEffect(() => {
    const onPaste = async (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          event.preventDefault();
          try {
            const dataUrl = await readBlobAsDataUrl(blob);
            setImageDataUrl(dataUrl);
            setHint("已粘贴截图！点击「AI 识别截图」即可自动填入题干与选项");
            setError("");
          } catch {
            setError("剪贴板图片读取失败");
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const unselectedTags = useMemo(() => catalogTags.filter((tag) => !tags.includes(tag)), [catalogTags, tags]);

  function handleTypeChange(nextType: QuestionType) {
    setType(nextType);
    if (isChoiceType(nextType) && options.length === 0) {
      setOptions(defaultChoiceKeys.map((key) => ({ key, content: "" })));
    }
  }

  async function pickImageFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("请选择图片文件（PNG / JPG / WebP）");
      return;
    }
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      setImageDataUrl(dataUrl);
      setHint("已加载截图！可点击「AI 识别截图」自动识别，或勾选「附为题图」随题保存");
      setError("");
    } catch {
      setError("图片读取失败");
    }
  }

  async function recognizeImage() {
    if (!imageDataUrl || recognizing) return;
    setRecognizing(true);
    setError("");
    setHint("");
    try {
      const response = await fetch("/api/questions/recognize-image", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataUrl: imageDataUrl, subject, grade }),
      });
      const result = await response.json().catch(() => ({})) as {
        type?: QuestionType;
        stem?: string;
        options?: QuestionOption[];
        answer?: string;
        analysis?: string;
        difficulty?: QuestionDifficulty;
        tags?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "截图识别失败");
      if (result.type) setType(result.type);
      if (result.stem) setStem(result.stem);
      if (Array.isArray(result.options) && result.options.length) {
        setOptions(result.options);
      } else if (result.type && !isChoiceType(result.type)) {
        setOptions([]);
      }
      if (result.answer !== undefined) setAnswer(result.answer);
      if (result.analysis !== undefined) setAnalysis(result.analysis);
      if (result.difficulty) setDifficulty(result.difficulty);
      if (Array.isArray(result.tags) && result.tags.length) {
        setTags((current) => Array.from(new Set([...current, ...result.tags!])));
      }
      setHint("AI 已完成识别，请核对内容后点击「直接入库」");
    } catch (err) {
      setError(err instanceof Error ? err.message : "截图识别失败");
    } finally {
      setRecognizing(false);
    }
  }

  function addCustomTag() {
    const trimmed = newTagName.trim().replace(/^#/, "");
    if (!trimmed) return;
    if (!catalogTags.includes(trimmed)) setCatalogTags((items) => [trimmed, ...items]);
    if (!tags.includes(trimmed)) setTags((items) => [...items, trimmed]);
    setNewTagName("");
  }

  async function handleSubmit() {
    if (saving) return;
    if (!stem.trim()) {
      setError("请先填写或识别题干");
      return;
    }
    const normalizedOptions = isChoiceType(type)
      ? options.map((item) => ({ key: item.key.trim(), content: item.content })).filter((item) => item.key.length > 0)
      : [];
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          stem,
          options: normalizedOptions,
          answer,
          analysis,
          difficulty: difficulty || null,
          tags,
          subject,
          grade,
          sourceLabel: sourceLabel.trim() || undefined,
          imageDataUrl: attachImage && imageDataUrl ? imageDataUrl : undefined,
          imageLabel: attachImage && imageDataUrl ? "题图" : undefined,
        }),
      });
      const result = await response.json().catch(() => ({})) as { question?: QuestionWithSource; error?: string };
      if (!response.ok || !result.question) throw new Error(result.error ?? "录题失败");
      onCreated(result.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : "录题失败");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !recognizing) {
        event.preventDefault();
        onClose();
      } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !saving && !recognizing) {
        event.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div
      className="variation-dialog-backdrop bank-edit-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !recognizing) onClose();
      }}
    >
      <section className="variation-dialog bank-edit-dialog quick-add-dialog" role="dialog" aria-modal="true" aria-labelledby="quick-add-title">
        <header>
          <span className="bank-edit-icon"><ClipboardPaste size={17} /></span>
          <div>
            <h2 id="quick-add-title">随手录单题</h2>
            <p>直接按 ⌘+V / Ctrl+V 粘贴题目截图一键 AI 识别，或手打录入直接入库</p>
          </div>
          <button type="button" className="bank-edit-close" disabled={saving || recognizing} onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </header>

        <div className="bank-edit-body">
          <div
            className={`quick-paste-zone${imageDataUrl ? " has-image" : ""}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              void pickImageFile(event.dataTransfer.files?.[0]);
            }}
          >
            <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(event) => void pickImageFile(event.target.files?.[0])} />
            {!imageDataUrl ? (
              <div className="quick-paste-empty">
                <ClipboardPaste size={20} />
                <div>
                  <strong>直接按 ⌘+V / Ctrl+V 粘贴单题截图</strong>
                  <small>也支持拖入图片，或点击右侧选择本地截图（可仅识字，也可附为题图）</small>
                </div>
                <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
                  <ImagePlus size={14} /> 选择截图
                </button>
              </div>
            ) : (
              <div className="quick-paste-preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageDataUrl} alt="已粘贴题目截图" />
                <div className="quick-paste-actions">
                  <button type="button" className="btn btn-primary" disabled={recognizing} onClick={() => void recognizeImage()}>
                    {recognizing ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
                    {recognizing ? "AI 识别中…" : "AI 识别截图"}
                  </button>
                  <label className="quick-attach-check">
                    <input type="checkbox" checked={attachImage} onChange={(event) => setAttachImage(event.target.checked)} />
                    <span>把这张图作为题图随题保存</span>
                  </label>
                  <button type="button" className="btn" disabled={recognizing} onClick={() => { setImageDataUrl(""); setAttachImage(false); }}>
                    <Trash2 size={13} /> 移除截图
                  </button>
                </div>
              </div>
            )}
          </div>

          {hint && <p className="quick-add-hint">{hint}</p>}

          <div className="bank-edit-meta-row bank-edit-meta-4">
            <label className="bank-edit-type-field">
              <span>年级</span>
              <select value={grade} onChange={(event) => setGrade(event.target.value)}>
                {stageGrades.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="bank-edit-type-field">
              <span>题型</span>
              <select value={type} onChange={(event) => handleTypeChange(event.target.value as QuestionType)}>
                {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="bank-edit-type-field">
              <span>难度</span>
              <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as QuestionDifficulty | "")}>
                <option value="">未标注</option>
                {difficultyOrder.map((key) => <option key={key} value={key}>{difficultyLabels[key]}</option>)}
              </select>
            </label>
            <label className="bank-edit-type-field">
              <span>来源备注（可选）</span>
              <input
                className="bank-edit-option-content"
                maxLength={80}
                value={sourceLabel}
                onChange={(event) => setSourceLabel(event.target.value)}
                placeholder={`随手录单题 · ${grade}`}
              />
            </label>
          </div>

          <label className="bank-edit-field">
            <span>题干（支持 LaTeX，如 $f(x)=\sin x$）</span>
            <textarea rows={4} value={stem} onChange={(event) => setStem(event.target.value)} placeholder="粘贴截图点击识别，或直接输入题干…" />
          </label>
          {stem.trim() && (
            <div className="bank-edit-preview">
              <small>题干预览</small>
              <div><MathText text={stem} /></div>
            </div>
          )}

          {isChoiceType(type) && (
            <div className="bank-edit-options-block">
              <div className="bank-edit-block-head">
                <span>选项</span>
                <button type="button" className="btn" onClick={() => setOptions((items) => [...items, { key: nextOptionKey(items), content: "" }])}><Plus size={13} /> 添加选项</button>
              </div>
              <div className="bank-edit-options-list">
                {options.map((option, index) => (
                  <div key={index} className="bank-edit-option-row">
                    <input className="bank-edit-option-key" value={option.key} maxLength={8} onChange={(event) => setOptions((items) => items.map((it, i) => i === index ? { ...it, key: event.target.value } : it))} />
                    <input className="bank-edit-option-content" value={option.content} onChange={(event) => setOptions((items) => items.map((it, i) => i === index ? { ...it, content: event.target.value } : it))} placeholder="输入选项内容" />
                    <button type="button" className="bank-edit-option-remove" aria-label="删除选项" onClick={() => setOptions((items) => items.filter((_, i) => i !== index))}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="quick-add-two-col">
            <label className="bank-edit-field">
              <span>答案（可选）</span>
              <textarea rows={2} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="例如：B 或 $2\sqrt{3}$" />
            </label>
            <label className="bank-edit-field">
              <span>解析（可选）</span>
              <textarea rows={2} value={analysis} onChange={(event) => setAnalysis(event.target.value)} placeholder="输入核心思路或详解" />
            </label>
          </div>

          <div className="bank-edit-tags-block">
            <div className="bank-edit-block-head">
              <span>知识点标签</span>
              <div className="bank-edit-tag-add">
                <input
                  value={newTagName}
                  maxLength={32}
                  onChange={(event) => setNewTagName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); addCustomTag(); }
                  }}
                  placeholder="新建自定义标签…"
                />
                <button type="button" className="btn" disabled={!newTagName.trim()} onClick={addCustomTag}><Plus size={12} /> 添加</button>
              </div>
            </div>
            <div className="bank-edit-tag-list">
              {tags.map((tag) => (
                <button type="button" key={tag} className="bank-edit-tag active" onClick={() => setTags((cur) => cur.filter((item) => item !== tag))}>
                  <Check size={11} /> {tag} <X size={11} />
                </button>
              ))}
              {unselectedTags.slice(0, 20).map((tag) => (
                <button type="button" key={tag} className="bank-edit-tag" onClick={() => setTags((cur) => [...cur, tag])}>
                  + {tag}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <footer>
          <p>保存后直接进入「我的题库」，可随时编辑、生成变式或加入组卷</p>
          <div>
            <button type="button" className="btn" disabled={saving || recognizing} onClick={onClose}>取消</button>
            <button type="button" className="btn btn-primary" disabled={saving || recognizing || !stem.trim()} onClick={() => void handleSubmit()}>
              {saving ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />}
              {saving ? "入库中…" : "直接入库"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
