import { headers } from "next/headers";
import { WorkbenchSets } from "../components/WorkbenchSets";
import { getWorkbenchSets } from "../lib/backend-data";

export const metadata = { title: "工作台 · 拣题" };

export default async function Home({ searchParams }: { searchParams: Promise<{ import?: string }> }) {
  const query = await searchParams;
  const requestHeaders = await headers();
  const ownerId = requestHeaders.get("oai-authenticated-user-id") ?? "local-demo";
  const sets = await getWorkbenchSets(ownerId);
  return <WorkbenchSets importOpen={query.import === "1"} initialSets={sets} />;
}
