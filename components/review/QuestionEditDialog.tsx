"use client";

import { useEffect, useRef, useState } from "react";
import { X, GripHorizontal, Check } from "lucide-react";
import { FormulaEditField } from "./FormulaEditField";

type EditFields = { stem: string; answer: string; analysis: string };

/**
 * 独立可移动的题目编辑弹窗：题干 / 答案 / 解析 三个大输入框。
 * 拖动标题栏移动，确定后把三处内容回写给审核页。
 */
export function QuestionEditDialog({ open, initial, number, onClose, onConfirm }: {
  open: boolean;
  initial: EditFields;
  number: string;
  onClose: () => void;
  onConfirm: (fields: EditFields) => void;
}) {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [fields, setFields] = useState<EditFields>(initial);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  useEffect(() => {
    if (open) {
      setFields(initial);
      setPos({ x: 0, y: 0 });
    }
    // initial 变化时重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function startDrag(event: React.PointerEvent) {
    dragRef.current = { startX: event.clientX, startY: event.clientY, originX: pos.x, originY: pos.y };
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  }
  function onDrag(event: React.PointerEvent) {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;
    setPos({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy });
  }
  function endDrag() { dragRef.current = null; }

  return (
    <div className="qedit-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        className="qedit-dialog"
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        role="dialog"
        aria-label={`编辑第 ${number} 题`}
      >
        <header className="qedit-head" onPointerDown={startDrag} onPointerMove={onDrag} onPointerUp={endDrag}>
          <span className="qedit-grip"><GripHorizontal size={15} /> 编辑第 {number} 题</span>
          <button type="button" className="qedit-close" aria-label="关闭" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="qedit-body">
          <FormulaEditField label="题干" value={fields.stem} onChange={(next) => setFields((prev) => ({ ...prev, stem: next }))} rows={5} />
          <FormulaEditField label="答案" value={fields.answer} onChange={(next) => setFields((prev) => ({ ...prev, answer: next }))} rows={3} />
          <div className="qedit-field-grow">
            <FormulaEditField label="解析" value={fields.analysis} onChange={(next) => setFields((prev) => ({ ...prev, analysis: next }))} rows={12} />
          </div>
        </div>
        <footer className="qedit-foot">
          <span className="qedit-hint">拖动标题栏可移动 · Esc 关闭 · 确定后还需在页面上点「保存修改」</span>
          <div>
            <button type="button" className="btn btn-small" onClick={onClose}>取消</button>
            <button type="button" className="btn btn-primary btn-small" onClick={() => { onConfirm(fields); onClose(); }}><Check size={13} /> 确定填入</button>
          </div>
        </footer>
      </div>
    </div>
  );
}
