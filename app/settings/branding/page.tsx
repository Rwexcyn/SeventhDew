import { headers } from "next/headers";
import { ensureDatabase } from "../../../db/bootstrap";
import { getBranding } from "../../../lib/branding";
import { BrandingSettings } from "../../../components/BrandingSettings";

export const metadata = { title: "品牌文案 · 拣题" };
export const dynamic = "force-dynamic";

export default async function BrandingPage() {
  await ensureDatabase();
  const ownerId = (await headers()).get("oai-authenticated-user-id") ?? "local-demo";
  return <main className="settings-page"><BrandingSettings initial={getBranding(ownerId)} /></main>;
}
