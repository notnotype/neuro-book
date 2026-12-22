/**
 * T7“一句话三个人听”的数据：同一句台词，说话的星瑾、对面的星瑕与读者对“那几年哥哥是被软禁”的知情程度。
 * 张力说明是教学演示的文字，不是引擎生成的。等价块逐行核对（widget-equivalence.test.ts）。
 */

export const QUOTE = "你走的那几年，一个电话都没有。";
export const SECRET = "那几年哥哥是被软禁";

export interface Mind {
  id: string;
  who: string;
  role: string;
  level: string;
  label: string;
  thought: string;
  source?: string;
}

export const MINDS: readonly Mind[] = [
  { id: "jin", who: "星瑾", role: "说话人", level: "misbelieves", label: "信错了", thought: "哥哥那几年不想回家，也不想管她。" },
  { id: "xia", who: "星瑕", role: "对面坐着", level: "knows", label: "知道", thought: "那几年她是被软禁着，根本出不来。（坐在对面，没说出口）" },
  { id: "reader", who: "读者", role: "读到这里", level: "suspects", label: "怀疑", thought: "她好像有苦衷……", source: "第 2 章第 10 段暗示（hint）" },
];

/** 打开“如果让读者一开始就知道真相”以后读者那一格 */
export const READER_KNOWS: Mind = { id: "reader", who: "读者", role: "读到这里", level: "knows", label: "知道", thought: "她当时是被软禁的，妹妹却以为她不要这个家。" };
export const TWIST_LABEL = "如果让读者一开始就知道真相";
export const TWIST_EFFECT = "台词一个字不变，这场戏的张力从“哥哥好可疑”，立刻变成了“别再刺她了，以后你会后悔的”。";

const row = (m: Mind) => `| ${m.who}（${m.role}） | ${m.level}（${m.label}） | ${m.thought}${m.source ? `（${m.source}）` : ""} |`;

export function threeMindsFacts(): string[] {
  return [QUOTE, ...MINDS.map(row), TWIST_LABEL, row(READER_KNOWS), TWIST_EFFECT];
}
