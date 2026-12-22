import { MathLabBoard } from "../../components/MathLabBoard";
import type { MathLabModule } from "../../lib/math-lab";

export const metadata = {
  title: "动态数学画板 · 拣题",
};

const VALID_MODULES = new Set<MathLabModule>([
  "function",
  "conic",
  "solid3d",
  "trig_vector",
  "hidden_circle",
  "prob_stats",
]);

export default async function MathLabPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; preset?: string }>;
}) {
  const query = await searchParams;
  const initialModule: MathLabModule =
    query.module && VALID_MODULES.has(query.module as MathLabModule)
      ? (query.module as MathLabModule)
      : "function";
  const initialSubPreset = query.preset?.trim() || undefined;
  return (
    <div className="math-lab-page">
      <MathLabBoard
        key={`${initialModule}:${initialSubPreset ?? ""}`}
        initialModule={initialModule}
        initialSubPreset={initialSubPreset}
      />
    </div>
  );
}
