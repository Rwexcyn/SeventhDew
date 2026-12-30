import { getSqlite, prepareCached } from "../db";
import { now } from "./server";

/** 品牌区默认文案（用户未自定义时使用）。 */
export const DEFAULT_BRAND = {
  title: "柒墨",
  subtitle: "教师智能工作台",
  footnote: "从原卷到题库",
};

export type Branding = { title: string; subtitle: string; footnote: string };

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "";
}

/** 读取当前用户的品牌文案；空字符串回落到默认值。 */
export function getBranding(ownerId: string): Branding {
  const row = prepareCached(
    getSqlite(),
    "SELECT brand_title AS title, brand_subtitle AS subtitle, sidebar_footnote AS footnote FROM app_settings WHERE owner_id = ?",
  ).get(ownerId) as { title: string | null; subtitle: string | null; footnote: string | null } | undefined;
  return {
    title: (row?.title || "").trim() || DEFAULT_BRAND.title,
    subtitle: (row?.subtitle || "").trim() || DEFAULT_BRAND.subtitle,
    footnote: (row?.footnote || "").trim() || DEFAULT_BRAND.footnote,
  };
}

/** 保存品牌文案（传空字符串表示恢复默认）。 */
export function saveBranding(ownerId: string, input: { title?: unknown; subtitle?: unknown; footnote?: unknown }): Branding {
  const title = clean(input.title, 24);
  const subtitle = clean(input.subtitle, 32);
  const footnote = clean(input.footnote, 48);
  getSqlite().prepare(
    `INSERT INTO app_settings (owner_id, brand_title, brand_subtitle, sidebar_footnote, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(owner_id) DO UPDATE SET brand_title = excluded.brand_title,
       brand_subtitle = excluded.brand_subtitle, sidebar_footnote = excluded.sidebar_footnote,
       updated_at = excluded.updated_at`,
  ).run(ownerId, title, subtitle, footnote, now());
  return getBranding(ownerId);
}
