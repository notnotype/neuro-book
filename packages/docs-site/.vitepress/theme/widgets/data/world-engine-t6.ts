/**
 * T6 两个小组件（边读边变、蛋糕账本）的句子与核对：数字全由真实 nb-canon 重放样书算出。
 * 网页与 tests/widget-equivalence.test.ts 用同一份 SENTENCES 与同一个引擎，等价表里的每一格都要与引擎一致。
 */
import type { CharacterSnapshot } from "../canon/xingxia-world";

/** 六句正文与它们对应的样本变更（canon 样本里的变更编号） */
export const SENTENCES = [
  { pos: "第 1 章 · 餐桌", text: "“吃完再走，今天降温。”", change: "c10" },
  { pos: "第 2 章 · 巷口", text: "松开了维持一早上的认知滤镜。", change: "c11" },
  { pos: "第 2 章 · 银行", text: "办了一张卡，存进两万联邦币。", change: "c14" },
  { pos: "第 2 章 · 甜品店", text: "订了一个草莓蛋糕。", change: "c15" },
  { pos: "第 2 章 · 归途", text: "哥哥的样子回来了。", change: "c16" },
  { pos: "第 2 章 · 门口", text: "“你走的那几年，一个电话都没有。”", change: "c17" },
] as const;

export const CAKE_PRESETS = [300, 500, 2000];
export const LATER_LINE = "她这才想起来，蛋糕店的价目表，她根本没看。";

export const fmt = (n: number) => n.toLocaleString("en-US");
export const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("en-US")}`;
/** 态度一栏引擎给的是“状态：原因”，卡片上只放状态，原因放在悬停提示里 */
export const sisterParts = (sister: string) => {
  const [state, ...why] = sister.split("：");
  return { state, why: why.join("：") };
};

export function replayRow(text: string, s: CharacterSnapshot): string {
  const { state, why } = sisterParts(s.sister);
  return `| ${text} | ${s.form} | ${fmt(s.mana)} | ${fmt(s.deposit)} | ${state}（${why}） |`;
}

export function ledgerRow(price: number, balance: number, check: { computed: number; written: number } | undefined): string {
  const verdict = check ? `对不上，相差 ${signed(check.computed - check.written)}，给出核对提醒` : "对上了，提醒消失";
  return `| ${fmt(price)} | ${fmt(balance)} | ${verdict} |`;
}

export async function replayFacts(): Promise<string[]> {
  const api = await import("../canon/xingxia-world");
  const world = await api.openXingxiaWorld();
  return SENTENCES.map((s) => replayRow(s.text, api.characterAfter(world, s.change)));
}

export async function ledgerFacts(): Promise<string[]> {
  const api = await import("../canon/xingxia-world");
  const world = await api.openXingxiaWorld();
  const rows: string[] = [];
  for (const price of CAKE_PRESETS) {
    await api.editChangeAmount(world, "c15", price);
    rows.push(ledgerRow(price, api.characterAfter(world, "c15").deposit, api.depositChecks(world)[0]));
  }
  return [...rows, LATER_LINE];
}
