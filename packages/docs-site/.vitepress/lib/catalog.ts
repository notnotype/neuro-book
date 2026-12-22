/**
 * 全站卷目：从 content/ 下各分区目录的 frontmatter 读出来，供顶栏、左侧目录、首页卷目带、
 * 上一篇与下一篇、llms.txt 与 sitemap 共用。只在 Node 侧（config 与构建钩子）调用，
 * 结果经 themeConfig 交给浏览器。
 *
 * 页面分两类：`stable: true` 的稳定页有正文；`placeholder: true` 的是还没实装或界面仍在重构的功能，
 * 只留标题占位，不进 llms.txt、sitemap 与 AI 版 Markdown。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

import { SECTION_META, type CatalogPage, type CatalogSection } from "./catalog-model";

export type { CatalogPage, CatalogSection, SectionKey } from "./catalog-model";
export { readingOrder } from "./catalog-model";

export function splitFrontmatter(src: string): { data: Record<string, unknown>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) return { data: {}, body: src };
  return { data: (parseYaml(m[1]) ?? {}) as Record<string, unknown>, body: src.slice(m[0].length) };
}

export function loadCatalog(contentDir: string): CatalogSection[] {
  return SECTION_META.map((meta) => {
    const pages = readdirSync(join(contentDir, meta.key))
      .filter((f) => f.endsWith(".md"))
      .map((f): CatalogPage => {
        const file = `${meta.key}/${f}`;
        const src = readFileSync(join(contentDir, file), "utf8");
        const { data } = splitFrontmatter(src);
        const title = String(data.title ?? f);
        return {
          code: String(data.code ?? ""),
          title,
          short: title.split("：")[0],
          description: String(data.description ?? ""),
          section: meta.key,
          order: Number(data.order ?? 99),
          link: `/${meta.key}/${f.replace(/\.md$/, "")}`,
          file,
          placeholder: data.placeholder === true,
          live: src.includes(":::widget{"),
        };
      })
      .sort((a, b) => a.order - b.order);
    return { ...meta, pages };
  });
}
