import { QuestionBank } from "../../components/QuestionBank";
import { getBankData } from "../../lib/backend-data";
import { headers } from "next/headers";

export const metadata = { title: "我的题库 · 柒墨" };

export default async function BankPage({ searchParams }: { searchParams: Promise<{ documentId?: string; tag?: string }> }) {
  const query = await searchParams;
  const requestHeaders = await headers();
  const ownerId = requestHeaders.get("oai-authenticated-user-id") ?? "local-demo";
  const requestedDocumentId = query.documentId?.trim().slice(0, 200) || undefined;
  const requestedTag = query.tag?.trim().slice(0, 500) || undefined;
  const data = await getBankData(ownerId, {
    pageSize: 50,
    documentId: requestedDocumentId,
    tag: requestedTag,
  });
  return <QuestionBank key={`${requestedDocumentId ?? "all"}::${requestedTag ?? "all"}`}
    ownerId={ownerId}
    requestedDocumentId={requestedDocumentId}
    requestedTag={requestedTag}
    initialQuestions={data.questions}
    initialPagination={data.pagination}
    stats={data.stats}
    availableTags={data.tags}
    tagCounts={data.tagCounts}
    sources={data.sources}
    folders={data.folders}
    facets={data.facets}
    initialProfile={data.profile}
  />;
}
