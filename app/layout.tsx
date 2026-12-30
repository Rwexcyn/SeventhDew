import { resolveInitialEducationScope } from "../lib/education-scope-server";
import type { Metadata } from "next";
import { headers } from "next/headers";
import "katex/dist/katex.min.css";
import { AppShell } from "../components/AppShell";
import { RuntimeDiagnostics } from "../components/RuntimeDiagnostics";
import { getTeacherMode } from "../lib/backend-data";
import { getBranding } from "../lib/branding";
import { ensureDatabase } from "../db/bootstrap";
import "./globals.css";
import "./resource-management.css";
import "./workbench.css";
import "./select-controls.css";
import "./teacher-workflow.css";
import "./theme-blue.css";
import "./teacher-polish.css";
import "./ui-refresh.css";
import "./boost-features.css";
import "./motion-fx.css";
import "./qimo-v2.css";
import { UndoDeleteProvider } from "../components/UndoDelete";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL || "http://localhost:3050"),
  title: "柒墨 · 教师题库助手",
  description: "把 PDF 试卷转换为可审核、可检索、可组卷的结构化题库。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  openGraph: {
    title: "柒墨 · 教师题库助手",
    description: "上传试卷，自动识题，审核后进入题库，一键完成组卷。",
    images: ["/og-cover.png"],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const anonymousRemote = process.env.JIANTI_DEPLOYMENT_MODE === "remote" && !requestHeaders.get("authorization") && !requestHeaders.get("cookie")?.includes("jianti-session=");
  const ownerId = requestHeaders.get("oai-authenticated-user-id") ?? "local-demo";
  const [initialMode] = await Promise.all([
    anonymousRemote ? Promise.resolve("personal" as const) : getTeacherMode(ownerId),
    ensureDatabase(),
  ]);
  const branding = getBranding(ownerId);
  const initialScope = resolveInitialEducationScope(ownerId, requestHeaders.get("cookie"));
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement.dataset,l=localStorage;var a=l.getItem("jianti-appearance");d.appearance=(a==="paper"||a==="dark")?a:"light";var v=l.getItem("qimo-visual-style");d.visualStyle=(v==="minimal"||v==="vivid")?v:"vivid";var m=l.getItem("jianti-motion-mode");d.motion=(m==="full"||m==="subtle"||m==="off")?m:(matchMedia("(prefers-reduced-motion: reduce)").matches?"off":"full");d.sidebar=l.getItem("qimo-sidebar-collapsed")==="1"?"collapsed":"expanded";}catch(e){}})();`,
          }}
        />
      </head>
      <body><RuntimeDiagnostics /><UndoDeleteProvider><AppShell initialMode={initialMode} initialScope={initialScope} branding={branding}>{children}</AppShell></UndoDeleteProvider></body>
    </html>
  );
}
