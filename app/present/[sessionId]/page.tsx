import { PresenterPad } from "../../../components/PresenterPad";

export const dynamic = "force-dynamic";

export default async function PresentPadPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { sessionId } = await params;
  const { t = "" } = await searchParams;
  return <PresenterPad sessionId={sessionId} token={t} />;
}
