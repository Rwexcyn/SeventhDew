"use client";
import { useMemo, useState } from "react";
import { chooseTeachingDraft } from "../lib/teaching-draft";
import type { QuestionType, QuestionWithSource } from "../lib/types";

const TYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: "single", label: "单选题" },
  { value: "multiple", label: "多选题" },
  { value: "fill", label: "填空题" },
  { value: "answer", label: "解答题" },
];

export function TeachingDraft({ subject, stage, tags, onCreate }: { subject: string; stage: string; tags: string[]; onCreate: (questions: QuestionWithSource[], title: string, message: string) => void }) {
  const [topic, setTopic] = useState("");
  // 多选知识点：专项训练常常要「集合 + 函数 + 导数」一起练
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState("");
  // 空数组 = 不限题型
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>([]);
  const [count, setCount] = useState(12);
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const visibleTags = useMemo(() => {
    const keyword = tagFilter.trim().toLowerCase();
    const list = keyword ? tags.filter((name) => name.toLowerCase().includes(keyword)) : tags;
    // 已选中的始终排在最前，避免筛掉后看不到自己选了什么
    return [...list].sort((a, b) => Number(selectedTags.includes(b)) - Number(selectedTags.includes(a)));
  }, [tags, tagFilter, selectedTags]);

  function toggleTag(name: string) {
    setSelectedTags((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  }

  function toggleType(type: QuestionType) {
    setSelectedTypes((current) => current.includes(type) ? current.filter((item) => item !== type) : [...current, type]);
  }

  async function create() {
    setBusy(true); setMessage("");
    try {
      const params = new URLSearchParams({ subject, stage, pageSize: "100", page: "1", excludeRecentDays: days });
      if (topic.trim()) params.set("q", topic.trim());
      // 后端按 tag 过滤时通常是单值，这里对多个知识点分别拉取再合并去重
      const tagList = selectedTags.length ? selectedTags : [""];
      const seen = new Map<string, QuestionWithSource>();
      for (const tag of tagList) {
        const scoped = new URLSearchParams(params);
        if (tag) scoped.set("tag", tag);
        for (let page = 1; page <= 6; page++) {
          scoped.set("page", String(page));
          const response = await fetch(`/api/questions?${scoped}`, { cache: "no-store" });
          const data = await response.json();
          if (!response.ok || !Array.isArray(data.questions)) throw new Error("暂时没能找到题目，请重试。");
          for (const question of data.questions as QuestionWithSource[]) seen.set(question.id, question);
          if (page >= (data.pagination?.pageCount ?? 1)) break;
        }
      }
      let candidates = [...seen.values()];
      // 题型专项：勾了哪种就只留哪种
      if (selectedTypes.length) candidates = candidates.filter((question) => selectedTypes.includes(question.type));
      if (!candidates.length) { setMessage("没有符合条件的题目，试试更换知识点、题型或放宽近期使用限制。"); return; }
      const chosen = chooseTeachingDraft(candidates, count);
      if (!chosen.length) { setMessage("没有符合条件的题目，试试更换知识点、题型或放宽近期使用限制。"); return; }
      const typeLabel = selectedTypes.length ? selectedTypes.map((type) => TYPE_OPTIONS.find((item) => item.value === type)?.label).join("·") : "";
      const tagLabel = selectedTags.length ? selectedTags.slice(0, 2).join("·") + (selectedTags.length > 2 ? "等" : "") : (topic.trim() || subject);
      const label = [tagLabel, typeLabel].filter(Boolean).join(" ");
      const shortfall = chosen.length < count ? `已选 ${chosen.length} 道，符合条件的题目不足 ${count} 道。` : "";
      onCreate(chosen, `${label}专项卷`, shortfall);
    } catch { setMessage("暂时没能生成草稿，请重试。"); }
    finally { setBusy(false); }
  }

  return <section className="teaching-draft card">
    <h2>智能组卷</h2>
    <label>章节或关键词<input value={topic} onChange={e => setTopic(e.target.value)} placeholder="例如：平面向量" /></label>

    <div className="draft-field">
      <span>知识点<small>{selectedTags.length ? `已选 ${selectedTags.length} 个` : "可多选，不选=全部"}</small></span>
      {tags.length > 8 && <input className="draft-tag-search" value={tagFilter} onChange={e => setTagFilter(e.target.value)} placeholder="筛选知识点…" />}
      <div className="draft-chips">
        {visibleTags.slice(0, 60).map(name => (
          <button
            type="button"
            key={name}
            className={`draft-chip${selectedTags.includes(name) ? " on" : ""}`}
            aria-pressed={selectedTags.includes(name)}
            onClick={() => toggleTag(name)}
          >{name}</button>
        ))}
        {!visibleTags.length && <p className="draft-empty">没有匹配的知识点</p>}
      </div>
      {selectedTags.length > 0 && <button type="button" className="draft-clear" onClick={() => setSelectedTags([])}>清空已选</button>}
    </div>

    <div className="draft-field">
      <span>题型<small>{selectedTypes.length ? `已选 ${selectedTypes.length} 种` : "不选=全部题型"}</small></span>
      <div className="draft-chips">
        {TYPE_OPTIONS.map(option => (
          <button
            type="button"
            key={option.value}
            className={`draft-chip${selectedTypes.includes(option.value) ? " on" : ""}`}
            aria-pressed={selectedTypes.includes(option.value)}
            onClick={() => toggleType(option.value)}
          >{option.label}</button>
        ))}
      </div>
      {selectedTypes.length > 0 && <button type="button" className="draft-clear" onClick={() => setSelectedTypes([])}>不限题型</button>}
    </div>

    <div className="draft-field-row">
      <label>题量<input type="number" min={1} max={50} value={count} onChange={e => setCount(Number(e.target.value))} /></label>
      <label>近期使用<select value={days} onChange={e => setDays(e.target.value)}><option value="0">不限</option><option value="7">排除近 7 天</option><option value="30">排除近 30 天</option><option value="90">排除近 90 天</option></select></label>
    </div>

    <button className="btn btn-primary" disabled={busy || count < 1 || count > 50} onClick={() => void create()}>{busy ? "正在选题…" : "生成试卷草稿"}</button>
    {message && <p role="status">{message}</p>}
  </section>;
}
