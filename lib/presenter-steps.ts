/**
 * 将数学题解析智能拆分为适合课堂投屏「分步揭示」的步骤数组。
 * 优先按空行 / 换行段落与小题编号（如（1）（2）、方法一/方法二、第一步/第二步）拆分，
 * 避免把公式块拆断，同时把过短碎片合并，保证每一步讲起来节奏舒服。
 */
export function splitAnalysisSteps(analysis?: string | null): string[] {
  const text = (analysis ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  // 先按双换行或显式小题/步骤前缀切分
  const rawParagraphs = text
    .split(/\n{2,}/)
    .flatMap((block) => {
      const trimmed = block.trim();
      if (!trimmed) return [];
      // 保留含 $$...$$ 块级公式的段落不被拆散
      if (trimmed.includes("$$")) return [trimmed];
      return trimmed
        .split(/\n(?=(?:[（(]\s*[1-9]\s*[）)]|第[一二三四五六七八九十]+步|步骤\s*\d+|解法[一二三\d]|方法[一二三\d]|思路|【[^】]{1,12}】|解[:：]|证明[:：]|故|综上|因此))/)
        .map((part) => part.trim())
        .filter(Boolean);
    });

  // 如果原本是一整段很长的单行解析，按句号/分号（不在 $...$ 内）适度分段
  let candidates = rawParagraphs;
  if (candidates.length === 1 && candidates[0].length > 90) {
    const single = candidates[0];
    const pieces: string[] = [];
    let start = 0;
    let inMath = false;
    for (let i = 0; i < single.length; i += 1) {
      const ch = single[i];
      if (ch === "$" && single[i - 1] !== "\\") {
        inMath = !inMath;
        continue;
      }
      if (!inMath && (ch === "。" || ch === "；") && i - start >= 28) {
        pieces.push(single.slice(start, i + 1).trim());
        start = i + 1;
      }
    }
    const tail = single.slice(start).trim();
    if (tail) pieces.push(tail);
    if (pieces.length > 1) candidates = pieces;
  }

  // 合并过短的碎片，限制最多 6 步（太多步反而要一直按空格）
  const merged: string[] = [];
  for (const part of candidates) {
    if (!part) continue;
    if (merged.length > 0 && part.length < 18 && !/^(?:[（(]\s*[1-9]\s*[）)]|第[一二三四五六七八九十]+步|步骤|解法|方法|综上|因此|故|【)/.test(part)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}\n${part}`;
    } else {
      merged.push(part);
    }
  }
  while (merged.length > 6) {
    const tail = merged.pop()!;
    merged[merged.length - 1] = `${merged[merged.length - 1]}\n${tail}`;
  }
  return merged;
}
