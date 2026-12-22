/**
 * 构建结束后给全站正文建 Pagefind 全文索引，写到 `<outDir>/pagefind/`，⌘K 检索框在浏览器里按 base 取它
 * （theme/components/search/pagefind.ts）。
 *
 * 只索引带 `data-pagefind-body` 的元素：文档页的正文（DocView.vue）。首页与占位页不带它，所以不进全文索引；
 * 它们照样能在检索框的卷目一栏搜到。语言按 `<html lang="zh-CN">` 识别，Pagefind 对中文按词切分。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** `stablePages` 是稳定页数：索引到的页数对不上，说明正文的 data-pagefind-body 没挂全，检索会缺页，直接让构建失败 */
export async function writeSearchIndex(outDir: string, stablePages: number) {
  const pagefind = await import("pagefind");
  try {
    const { index, errors } = await pagefind.createIndex({});
    if (!index) throw new Error(`Pagefind 建不了索引：${errors.join("；")}`);
    const added = await index.addDirectory({ path: outDir });
    if (added.errors.length) throw new Error(`Pagefind 读页面出错：${added.errors.join("；")}`);
    const written = await index.writeFiles({ outputPath: join(outDir, "pagefind") });
    if (written.errors.length) throw new Error(`Pagefind 写索引出错：${written.errors.join("；")}`);
    // addDirectory 的 page_count 数的是扫过的全部 HTML，真正进索引的页数看写出的入口文件
    const entry = JSON.parse(readFileSync(join(outDir, "pagefind", "pagefind-entry.json"), "utf8")) as {
      languages: Record<string, { page_count: number }>;
    };
    const indexed = Object.values(entry.languages).reduce((sum, l) => sum + l.page_count, 0);
    if (indexed !== stablePages) {
      throw new Error(`Pagefind 索引到 ${indexed} 页，稳定页有 ${stablePages} 页：正文的 data-pagefind-body 没挂对`);
    }
  } finally {
    await pagefind.close();
  }
}
