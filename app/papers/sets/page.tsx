import { redirect } from "next/navigation";

// 试卷套已经合并进试卷库：旧链接和书签统一跳回 /papers，避免出现两个入口。
export default function PaperSetsRedirect() {
  redirect("/papers");
}
