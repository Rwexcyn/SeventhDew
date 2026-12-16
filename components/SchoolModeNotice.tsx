"use client";

import Link from "next/link";
import { GraduationCap, LoaderCircle } from "lucide-react";
import { useTeacherMode } from "./AppShell";

/** Friendly landing for school-only pages while the app is in personal mode. */
export function SchoolModeNotice({ feature }: { feature: string }) {
  const { setMode, changing } = useTeacherMode();
  return <div className="page-shell school-mode-notice">
    <div className="school-mode-card">
      <span className="school-mode-icon"><GraduationCap size={30} /></span>
      <h1>「{feature}」属于学校模式</h1>
      <p>当前是个人模式，只显示题库、组卷等个人刷题功能。<br />开启学校模式后，就可以管理班级学生、布置作业并逐题批改，错题也会自动汇总到错题本。</p>
      <div className="school-mode-actions">
        <button type="button" className="btn btn-primary" disabled={changing} onClick={() => void setMode("school")}>
          {changing ? <LoaderCircle size={15} className="spin" /> : <GraduationCap size={15} />} 开启学校模式
        </button>
        <Link className="btn" href="/">返回工作台</Link>
      </div>
      <small>随时可以在「设置」里切回个人模式，数据不会丢失。</small>
    </div>
  </div>;
}
