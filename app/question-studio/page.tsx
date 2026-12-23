import { QuestionStudio } from "../../components/QuestionStudio";

export const metadata = {
  title: "AI 原创命题工坊 · 拣题",
};

export default async function QuestionStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; tag?: string }>;
}) {
  const query = await searchParams;
  return (
    <QuestionStudio
      initialMode={query.mode ?? ""}
      initialTag={query.tag ?? ""}
    />
  );
}
