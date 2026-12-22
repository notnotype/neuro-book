/**
 * T5“让星璃审校发色矛盾”的数据：两章原文、星璃的对话、两张审批卡与两条路径的结局。对话是示意（真实模型的措辞会变），
 * 审批卡的格式与流程和应用一致。等价块逐行核对（widget-equivalence.test.ts）。
 */

export const CH01 = { label: "第 1 章", path: "projects://星瑕/manuscripts.binder/ch01.md" };
export const CH02 = { label: "第 2 章", path: "projects://星瑕/manuscripts.binder/ch02.md" };

export const SILVER_CH01 = "银白的长发垂到腰际";
export const GOLD_CH01 = "淡金色的长发垂到腰际";
export const GOLD_CH02 = "淡金色的长发拢进帽子";
export const SILVER_CH02 = "银白的长发拢进帽子";

export const ASK = "帮我看看第 1、2 章星瑕的发色有没有对不上。";
export const FOUND = "第 1 章写的是银白，第 2 章写的是淡金色，两处对不上。我想把第 1 章改成淡金色，你看行吗？";
export const QUICK_REASON = "第 1 章是对的，改第 2 章";
export const RETRY = "明白，第 1 章不动。我改第 2 章，让她在镜子里也是银白的长发。";
export const DONE_GOLD = "改好了，两章的发色统一为淡金色。";
export const DONE_SILVER = "改好了，两章的发色统一为银白。";

export interface Card {
  file: string;
  del: string;
  add: string;
}
export const CARD_A: Card = { file: CH01.path, del: SILVER_CH01, add: GOLD_CH01 };
export const CARD_B: Card = { file: CH02.path, del: GOLD_CH02, add: SILVER_CH02 };

export function lyraFacts(): string[] {
  return [
    `第 1 章：${SILVER_CH01}`,
    `第 2 章：${GOLD_CH02}`,
    `作者：${ASK}`,
    `星璃：${FOUND}`,
    `要改的文件：${CARD_A.file}`,
    `删除（红）：${CARD_A.del}`,
    `新增（绿）：${CARD_A.add}`,
    `路径 A（点「批准」）：修改写入第 1 章，星璃回复“${DONE_GOLD}”`,
    `路径 B（输入理由「${QUICK_REASON}」并点「拒绝」）：第 1 章一字未动；星璃回复“${RETRY}”，递出第二张审批卡`,
    `第二张审批卡：${CARD_B.file}，删除 ${CARD_B.del}，新增 ${CARD_B.add}；批准后星璃回复“${DONE_SILVER}”`,
  ];
}
