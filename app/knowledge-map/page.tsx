import { KnowledgeStarMap } from "../../components/KnowledgeStarMap";

export const metadata = {
  title: "新课讲义与知识星图 · 柒墨",
};

export default async function KnowledgeMapPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; lesson?: string }>;
}) {
  const query = await searchParams;
  const initialView =
    query.view === "mindmap" || query.view === "outline" || query.lesson
      ? "mindmap"
      : "starmap";
  return (
    <KnowledgeStarMap
      initialView={initialView}
      initialLessonParam={query.lesson ?? null}
    />
  );
}
