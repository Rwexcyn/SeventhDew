"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  LoaderCircle,
} from "lucide-react";
import type { ReviewSetContext, ReviewSetDocument } from "../../lib/types";

function paperProgressOf(
  paper: ReviewSetDocument,
  currentDocumentId: string,
  liveCounts?: { total: number; approved: number },
) {
  if (paper.id === currentDocumentId && liveCounts) {
    return { total: liveCounts.total, approved: liveCounts.approved };
  }
  return { total: paper.questionCount, approved: paper.approvedCount };
}

function paperStateOf(paper: ReviewSetDocument, total: number, approved: number) {
  if (total > 0 && approved >= total) {
    return { kind: "done" as const, meta: `${approved}/${total}` };
  }
  if (total > 0) {
    return { kind: "reviewing" as const, meta: `${approved}/${total}` };
  }
  if (paper.status === "failed" || paper.jobStatus === "failed") {
    return { kind: "failed" as const, meta: "异常" };
  }
  if (paper.jobStatus === "paused") {
    return { kind: "paused" as const, meta: "已暂停" };
  }
  if (
    ["extracting", "uploading"].includes(paper.status)
    || ["queued", "processing", "retry_wait"].includes(paper.jobStatus ?? "")
  ) {
    return { kind: "processing" as const, meta: "识别中" };
  }
  return { kind: "pending" as const, meta: "待处理" };
}

export function ReviewSetSwitcher({
  setContext,
  currentDocumentId,
  liveCounts,
  busy = false,
  onSwitch,
}: {
  setContext?: ReviewSetContext | null;
  currentDocumentId: string;
  liveCounts?: { total: number; approved: number };
  busy?: boolean;
  onSwitch?: (documentId: string) => void | Promise<void>;
}) {
  const router = useRouter();
  const activeTabRef = useRef<HTMLButtonElement>(null);

  const papers = setContext?.papers ?? [];
  const currentIsAnswer = Boolean(setContext?.answers.some((doc) => doc.id === currentDocumentId));
  const shouldShow = Boolean(setContext && (papers.length > 1 || (currentIsAnswer && papers.length >= 1)));

  useEffect(() => {
    if (!shouldShow) return;
    activeTabRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [shouldShow, currentDocumentId]);

  if (!shouldShow || !setContext) return null;

  const currentIndex = papers.findIndex((paper) => paper.id === currentDocumentId);
  const prevPaper = currentIndex > 0 ? papers[currentIndex - 1] : null;
  const nextPaper = currentIndex >= 0 && currentIndex < papers.length - 1 ? papers[currentIndex + 1] : null;

  const totalAcrossSet = papers.reduce(
    (sum, paper) => sum + paperProgressOf(paper, currentDocumentId, liveCounts).total,
    0,
  );
  const approvedAcrossSet = papers.reduce(
    (sum, paper) => sum + paperProgressOf(paper, currentDocumentId, liveCounts).approved,
    0,
  );

  const currentPaper = currentIndex >= 0 ? papers[currentIndex] : null;
  const currentProgress = currentPaper ? paperProgressOf(currentPaper, currentDocumentId, liveCounts) : null;
  const currentFinished = Boolean(currentProgress && currentProgress.total > 0 && currentProgress.approved >= currentProgress.total);
  const nextUnapprovedPaper = currentFinished
    ? papers.slice(currentIndex + 1).find((paper) => {
        const p = paperProgressOf(paper, currentDocumentId, liveCounts);
        return p.total > 0 && p.approved < p.total;
      }) ?? papers.slice(0, Math.max(0, currentIndex)).find((paper) => {
        const p = paperProgressOf(paper, currentDocumentId, liveCounts);
        return p.total > 0 && p.approved < p.total;
      })
    : null;

  const handleSelect = (targetId: string) => {
    if (busy || targetId === currentDocumentId) return;
    if (onSwitch) {
      void onSwitch(targetId);
      return;
    }
    router.push(`/review/${targetId}`);
  };

  return (
    <nav className="review-set-switcher no-print" aria-label="同套试卷切换">
      <div className="rss-meta">
        <span className="rss-folder" title={`所属文件夹/套：${setContext.setName}`}>
          <FolderOpen size={13} aria-hidden="true" />
          <strong>{setContext.setName}</strong>
        </span>
        <span className="rss-count">
          {papers.length} 份原卷
          {totalAcrossSet > 0 ? ` · 套总进度 ${approvedAcrossSet}/${totalAcrossSet}` : ""}
        </span>
      </div>

      <div className="rss-tabs" role="list" aria-label={`${setContext.setName} 试卷列表`}>
        {papers.map((paper) => {
          const isCurrent = paper.id === currentDocumentId;
          const progress = paperProgressOf(paper, currentDocumentId, liveCounts);
          const state = paperStateOf(paper, progress.total, progress.approved);
          return (
            <button
              key={paper.id}
              ref={isCurrent ? activeTabRef : undefined}
              type="button"
              role="listitem"
              disabled={busy}
              aria-current={isCurrent ? "page" : undefined}
              title={`${paper.name}${paper.pairedAnswerCount > 0 ? `（已配 ${paper.pairedAnswerCount} 份解析）` : ""}`}
              className={`rss-tab is-${state.kind}${isCurrent ? " is-active" : ""}`}
              onClick={() => handleSelect(paper.id)}
            >
              <span className="rss-tab-icon" aria-hidden="true">
                {state.kind === "done" ? (
                  <Check size={12} />
                ) : state.kind === "reviewing" ? (
                  <i className="rss-dot" />
                ) : state.kind === "failed" ? (
                  <AlertTriangle size={12} />
                ) : state.kind === "processing" ? (
                  <LoaderCircle size={12} className="spin" />
                ) : (
                  <FileText size={12} />
                )}
              </span>
              <span className="rss-tab-name">{paper.shortName}</span>
              <span className="rss-tab-meta">{state.meta}</span>
            </button>
          );
        })}
      </div>

      <div className="rss-nav">
        {nextUnapprovedPaper && (
          <button
            type="button"
            className="rss-next-cta"
            disabled={busy}
            onClick={() => handleSelect(nextUnapprovedPaper.id)}
          >
            <span>下一待审：{nextUnapprovedPaper.shortName}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        )}
        <div className="rss-arrows">
          <button
            type="button"
            className="rss-arrow-btn"
            aria-label="上一份同套试卷"
            title={prevPaper ? `上一份：${prevPaper.shortName}` : "已是第一份"}
            disabled={busy || !prevPaper}
            onClick={() => prevPaper && handleSelect(prevPaper.id)}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="rss-arrow-btn"
            aria-label="下一份同套试卷"
            title={nextPaper ? `下一份：${nextPaper.shortName}` : "已是最后一份"}
            disabled={busy || !nextPaper}
            onClick={() => nextPaper && handleSelect(nextPaper.id)}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </nav>
  );
}
