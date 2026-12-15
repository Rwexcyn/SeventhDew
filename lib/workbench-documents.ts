import type { SourceDocument } from "./types";

export type DocumentGroup = "all" | "preprocessing" | "pending_review" | "reviewed";
export type DocumentSort = "newest" | "oldest" | "name";

export const documentGroups: Array<{ id: DocumentGroup; title: string; description: string; empty: string }> = [
  { id: "all", title: "全部", description: "全部试卷", empty: "还没有试卷，点击“导入试卷”开始。" },
  { id: "preprocessing", title: "待处理", description: "上传、排队、识别、暂停或异常的试卷", empty: "暂无待处理试卷" },
  { id: "pending_review", title: "待审核", description: "识别完成，等待人工确认", empty: "暂无待审核试卷" },
  { id: "reviewed", title: "已入库", description: "全部题目已确认并进入题库", empty: "暂无已入库试卷" },
];

export function documentGroup(document: SourceDocument): Exclude<DocumentGroup, "all"> {
  // 解析文档不识题，也没有独立可审核的题目：它的答案已经抄进原卷题目里了。
  // 所以只要分页/对齐完成就算「已处理完」，绝不能进「待审核」——
  // 否则每导入一份解析，待审核列表就多一条永远审不完的空记录。
  if (document.sourceRole === "answer") {
    if (document.status === "reviewing" || document.status === "complete") return "reviewed";
    return "preprocessing";
  }
  if (document.completedPageCount < document.pageCount) return "preprocessing";
  // 判断依据以「题目是否真的全部入库」为准，不能只看 status：
  // 逐题审核通过后状态字段可能还停在 reviewing，若只认 status，
  // 明明 19/19 都入库了却还挂在「待审核」里，看起来像没处理完。
  if (document.questionCount > 0 && document.approvedCount >= document.questionCount) return "reviewed";
  if (document.status === "complete") return "reviewed";
  if (document.status === "reviewing") return "pending_review";
  return "preprocessing";
}

export function filterDocuments(documents: SourceDocument[], group: DocumentGroup, search: string, sort: DocumentSort) {
  const query = search.trim().toLocaleLowerCase();
  return documents.filter(document => (group === "all" || documentGroup(document) === group) && document.name.toLocaleLowerCase().includes(query))
    .sort((a, b) => Number(b.jobStatus === "processing") - Number(a.jobStatus === "processing")
      || (sort === "name" ? a.name.localeCompare(b.name, "zh-CN", { numeric: true }) :
        (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * (sort === "oldest" ? 1 : -1)));
}
