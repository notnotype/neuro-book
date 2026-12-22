/**
 * 小组件与 AI 等价块的“内容等价”门禁（配对门禁在 widgets.test.ts 与构建里）：
 *
 * 1. 正文里用到的每个小组件都登记了交互实现，网页上没有只剩静态等价块的小组件；
 * 2. 每个交互实现交出它在网页上显示的全部事实（表格的行、卡片上的字、引擎算出的数），这些事实必须原样出现在
 *    这个小组件紧跟的 AI 等价块里。比较前去掉引用记号、粗体、行内代码记号、转义与多余空白。
 *
 * 事实由小组件自己的数据模块（theme/widgets/data/）给出，网页与这里读的是同一份；接真实引擎的小组件在这里
 * 也跑同一份引擎。
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scanWidgets } from "../.vitepress/lib/widgets";
import { WIDGET_NAMES } from "../.vitepress/theme/widgets/names";
import { WIDGET_FACTS } from "./widget-facts";

const root = join(import.meta.dir, "../content");

function usages() {
  const found: { file: string; name: string; fallback: string }[] = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === "public") continue;
    for (const file of readdirSync(join(root, dir.name))) {
      for (const block of scanWidgets(readFileSync(join(root, dir.name, file), "utf8")).blocks) {
        found.push({ file: `${dir.name}/${file}`, name: block.name, fallback: block.fallback });
      }
    }
  }
  return found;
}

export function normalize(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^>\s?/, ""))
    .join("\n")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/\\([*_|])/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/ ?\| ?/g, " | ")
    .trim();
}

const all = usages();

test("正文里用到的小组件全部有交互实现", () => {
  const missing = [...new Set(all.map((u) => u.name))].filter((name) => !(WIDGET_NAMES as readonly string[]).includes(name));
  expect(missing).toEqual([]);
});

describe("交互版显示的内容原样出现在 AI 等价块里", () => {
  for (const usage of all) {
    test(`${usage.file} · ${usage.name}`, async () => {
      const facts = (WIDGET_FACTS as Record<string, (typeof WIDGET_FACTS)[keyof typeof WIDGET_FACTS] | undefined>)[usage.name];
      expect(facts, `${usage.name} 没有登记事实`).toBeDefined();
      const list = await facts!();
      expect(list.length).toBeGreaterThan(0);
      const text = normalize(usage.fallback);
      const missing = list.map(normalize).filter((fact) => !text.includes(fact));
      expect(missing).toEqual([]);
    }, 30000);
  }
});
