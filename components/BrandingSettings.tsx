"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Check } from "lucide-react";

type Branding = { title: string; subtitle: string; footnote: string };

export function BrandingSettings({ initial }: { initial: Branding }) {
  const router = useRouter();
  const [form, setForm] = useState<Branding>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save() {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/branding", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => ({})) as { branding?: Branding; error?: string };
      if (!response.ok || !data.branding) throw new Error(data.error ?? "保存失败");
      setForm(data.branding);
      setMessage("已保存");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  function field(key: keyof Branding, label: string, hint: string, placeholder: string, max: number) {
    return (
      <label className="brand-field">
        <span>{label}</span>
        <input
          value={form[key]}
          maxLength={max}
          placeholder={placeholder}
          onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))}
        />
        <small>{hint}（留空则用默认）</small>
      </label>
    );
  }

  return (
    <section className="brand-settings">
      <header>
        <h2>品牌文案</h2>
        <p>自定义左上角标题、副标题，以及左下角的签名文字。改动会立即反映在侧边栏。</p>
      </header>
      {field("title", "左上角标题", "默认「柒墨」", "柒墨", 24)}
      {field("subtitle", "标题下方副标题", "默认「教师智能工作台」", "教师智能工作台", 32)}
      {field("footnote", "左下角签名", "默认「从原卷到题库」", "从原卷到题库", 48)}
      <div className="brand-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          {busy ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />} 保存
        </button>
        {message && <span className="form-note">{message}</span>}
        {error && <span className="form-error" role="alert">{error}</span>}
      </div>
    </section>
  );
}
