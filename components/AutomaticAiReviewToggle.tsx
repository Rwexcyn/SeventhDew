"use client";

import { useEffect, useState } from "react";

export type SyncedAiReviewState = {
  loaded: boolean;
  enabled: boolean;
  error?: string;
};

export function AutomaticAiReviewToggle({
  syncedState,
  onEnabledChange,
}: {
  syncedState?: SyncedAiReviewState;
  onEnabledChange?: (enabled: boolean) => void;
} = {}) {
  const isControlled = syncedState !== undefined;
  const [localEnabled, setLocalEnabled] = useState(false);
  const [localLoading, setLocalLoading] = useState(!isControlled);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (isControlled) return;
    let cancelled = false;
    void fetch("/api/extraction-queue?summary=1", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("无法读取 AI 复核设置，请刷新重试");
      const data = await response.json();
      if (!cancelled) setLocalEnabled(data.automaticAiReviewEnabled === true);
    }).catch(caught => { if (!cancelled) setLocalError(caught.message); })
      .finally(() => { if (!cancelled) setLocalLoading(false); });
    return () => { cancelled = true; };
  }, [isControlled]);

  const enabled = isControlled ? syncedState.enabled : localEnabled;
  const busy = saving || (isControlled ? !syncedState.loaded : localLoading);
  const error = localError || (isControlled ? syncedState.error ?? "" : "");

  async function toggle() {
    setSaving(true);
    setLocalError("");
    try {
      const response = await fetch("/api/extraction-queue", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ automaticAiReviewEnabled: !enabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "AI 复核设置保存失败");
      const next = data.automaticAiReviewEnabled === true;
      if (isControlled) onEnabledChange?.(next);
      else setLocalEnabled(next);
    } catch (caught) { setLocalError(caught instanceof Error ? caught.message : "AI 复核设置保存失败"); }
    finally { setSaving(false); }
  }

  return <div className="wb-ai-review-setting">
    <button type="button" role="switch" aria-label="独立 AI 复核" aria-checked={enabled} disabled={busy}
      className="wb-button" title="默认关闭；关闭后已识别题目无需逐题审核，可一键全部入库。开启后新识别及编辑的题目会自动复核。"
      onClick={() => void toggle()}>
      <span className="wb-toggle-track" aria-hidden="true"><i /></span>独立 AI 复核：{enabled ? "开启" : "关闭"}
    </button>
    {error && <small className="wb-field-error" role="alert">{error}</small>}
  </div>;
}
