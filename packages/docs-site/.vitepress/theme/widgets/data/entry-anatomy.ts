/**
 * G8“同一个条目，三种视图”的数据：星瑕条目里一段带活标签的主文字，在两个阅读位置用真实的 nb-canon 渲染。
 * 网页与 tests/widget-equivalence.test.ts 走同一个 anatomyRows：等价块里的值与带值写法必须与引擎算出的一字不差。
 * `<Ref>` 的 id 是样书世界里星瑾的条目 id。
 */
import type { AnatomyLine, XingxiaWorld } from "../canon/xingxia-world";

export const ENTRY = { key: "xingxia", name: "星瑕" };
export const SOURCE_LINES = [
  '魔力 <V of="panel.魔力" />',
  '<StatBar of="panel.魔力" max="panel.魔力上限" />',
  '<Pips of="panel.回溯" count="3" />',
  '<If test="panel.存款 < 30000">手头偏紧<Else />还算宽裕</If>',
  '星瑾在样书里的条目：<Ref id="e4" />',
] as const;

export const POSITIONS = [
  { change: "c10", label: "第 1 章 · 餐桌" },
  { change: "c17", label: "第 2 章末尾 · 门口" },
] as const;

export const VIEWS = [
  { id: "author", label: "作者阅读态" },
  { id: "source", label: "源码（带活标签）" },
  { id: "agent", label: "AI 读到的带值写法" },
] as const;

export async function anatomyRows(world: XingxiaWorld): Promise<Record<string, AnatomyLine[]>> {
  const api = await import("../canon/xingxia-world");
  await api.registerBuiltinTags(world);
  return Object.fromEntries(POSITIONS.map((p) => [p.change, api.entryAnatomy(world, ENTRY.key, p.change, SOURCE_LINES)]));
}

export async function anatomyFacts(): Promise<string[]> {
  const api = await import("../canon/xingxia-world");
  const rows = await anatomyRows(await api.openXingxiaWorld());
  return POSITIONS.flatMap((p) => [
    `读到${p.label}`,
    ...rows[p.change].map((line) => `| ${line.source} | ${line.author.text} | ${line.agent} |`),
  ]);
}
