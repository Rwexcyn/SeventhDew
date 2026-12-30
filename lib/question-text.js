/**
 * @param {string} stem
 * @param {string} number
 */
export function stripLeadingQuestionNumber(stem, number) {
  let cleaned = stem.trimStart();
  // 去掉误带进第 1 题或首题开头的大题标题行（如「一、填空题（共5小题，每小题6分，共30分）」），
  // 仅在后面紧跟独立题干内容时剥离，绝不清空整题。
  const withoutBanner = cleaned.replace(
    /^[一二三四五六七八九十]+\s*[、.．]\s*(?:单项选择题|多项选择题|不定项选择题|非选择题|单选题|多选题|选择题|填空题|解答题|计算题|证明题|判断题|简答题|应用题|综合题|实验探究题|实验题)(?:[（(][^）)\n]{1,60}[)）])?\s*(?:\n+|\s+(?=[(（]?\d+[)）]?[.．、\s]))/,
    "",
  );
  if (withoutBanner.trim()) cleaned = withoutBanner.trimStart();
  if (!/^[1-9]\d*$/.test(number)) return cleaned;
  // 剥离重复的顶层阿拉伯题号（保留「1.5 千克」「1:2」及「（1）」小问）
  cleaned = cleaned.replace(new RegExp("^\\s*" + number + "\\s*(?:[.．](?!\\d)|[、。])\\s*"), "").trimStart();
  // 若原卷用中文大题号直接引导单道大题（如「二、设 M 是…」「三、证明…」），也一并剥离重复前缀
  const chineseNumerals = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五"];
  const cn = chineseNumerals[Number(number)];
  if (cn) {
    cleaned = cleaned.replace(new RegExp("^\\s*" + cn + "\\s*[、.．]\\s*(?!单项选择题|多项选择题|不定项选择题|非选择题|填空题|选择题|单选题|多选题|解答题|计算题|证明题|判断题|简答题|应用题|综合题|实验题)"), "").trimStart();
  }
  return cleaned;
}
