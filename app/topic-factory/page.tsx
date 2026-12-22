import { TopicFactory } from "../../components/TopicFactory";

export const metadata = {
  title: "微专题讲义工厂 · 拣题",
};

export default async function TopicFactoryPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string }>;
}) {
  const query = await searchParams;
  return <TopicFactory initialTag={query.tag} />;
}
