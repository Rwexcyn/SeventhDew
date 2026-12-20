import { MathLabBoard } from "../../components/MathLabBoard";

export const metadata = {
  title: "动态数学画板 · 拣题",
};

export default function MathLabPage() {
  return (
    <div className="math-lab-page">
      <MathLabBoard />
    </div>
  );
}
