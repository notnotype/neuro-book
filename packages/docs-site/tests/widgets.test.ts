import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scanWidgets, toAiMarkdown, toWebMarkdown } from "../.vitepress/lib/widgets";

const pair = [
  "前文",
  ':::widget{name="Demo" book="xingxia"}',
  "- 给开发者看的说明",
  ":::",
  "",
  "<!-- ai-fallback:start -->",
  "> | 甲 | 乙 |",
  "<!-- ai-fallback:end -->",
  "后文",
].join("\n");

describe("小组件与等价块配对", () => {
  test("成对时网页版换成 DocWidget，AI 版只留等价正文", () => {
    expect(scanWidgets(pair).errors).toEqual([]);
    const web = toWebMarkdown(pair);
    expect(web).toContain('<DocWidget name="Demo"');
    expect(web).toContain("> | 甲 | 乙 |");
    expect(web).not.toContain("给开发者看的说明");
    expect(toAiMarkdown(pair)).toBe("前文\n> | 甲 | 乙 |\n后文");
  });

  test("缺等价块、等价块落单都报错", () => {
    const missing = ':::widget{name="Demo"}\n说明\n:::\n\n正文';
    expect(scanWidgets(missing).errors[0]).toContain("没有紧跟");
    const orphan = "正文\n<!-- ai-fallback:start -->\n表\n<!-- ai-fallback:end -->";
    expect(scanWidgets(orphan).errors[0]).toContain("前面没有小组件");
  });

  test("围栏代码块里的写法示例不算", () => {
    const fenced = "````markdown\n" + pair + "\n````";
    expect(scanWidgets(fenced)).toEqual({ blocks: [], errors: [] });
    expect(toAiMarkdown(fenced)).toBe(fenced);
  });

  test("站内全部正文都成对", () => {
    const root = join(import.meta.dir, "../content");
    let count = 0;
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory() || dir.name === "public") continue;
      for (const file of readdirSync(join(root, dir.name))) {
        const scan = scanWidgets(readFileSync(join(root, dir.name, file), "utf8"));
        expect({ file, errors: scan.errors }).toEqual({ file, errors: [] });
        count += scan.blocks.length;
      }
    }
    expect(count).toBe(18);
  });
});
