import { WrongBook } from "../../components/WrongBook";

export const metadata = { title: "错题本 · 柒墨" };

export default async function WrongBookPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string }>;
}) {
  const query = await searchParams;
  return <WrongBook key={query.tag ?? "all"} initialTag={query.tag} />;
}
