import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type MarkdownOptions } from "vitepress";
type MarkdownIt = Parameters<NonNullable<MarkdownOptions["config"]>>[0];
import { loadCatalog, readingOrder, type CatalogSection } from "./lib/catalog";
import { scanWidgets, toWebMarkdown } from "./lib/widgets";
import { CANONICAL_SITE_URL, llmsFull, llmsIndex, pageMarkdown, withSiteUrl, writeAiArtifacts } from "./lib/ai-artifacts";
import { writeSearchIndex } from "./lib/search-index";
import type { Plugin } from "vite";

const contentDir = fileURLToPath(new URL("../content", import.meta.url));
const REPO_URL = "https://github.com/notnotype/neuro-book";

/**
 * 站点挂在哪里：`DOCS_BASE` 是路径前缀（GitHub Pages 的项目页是 `/neuro-book/`，自定义域名或本地是 `/`），
 * `DOCS_SITE_ORIGIN` 是协议加主机。两者拼成 SITE_URL，写进 AI 文件里的绝对链接、sitemap 与“在 AI 中打开”的地址；
 * 站内的页面、静态资源与 Pagefind 索引都按 base 取。GitHub Actions 里由 configure-pages 的输出给出这两个值。
 */
function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw ?? "/").trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}/` : "/";
}
const BASE = normalizeBase(process.env.DOCS_BASE);
const SITE_ORIGIN = (process.env.DOCS_SITE_ORIGIN ?? new URL(CANONICAL_SITE_URL).origin).replace(/\/+$/, "");
const SITE_URL = `${SITE_ORIGIN}${BASE.replace(/\/$/, "")}`;

const catalog = loadCatalog(contentDir);
assertWidgetPairs(catalog);

export interface DocsThemeConfig {
  catalog: CatalogSection[];
  siteUrl: string;
  repoUrl: string;
}

/**
 * 构建门禁：每个 `:::widget` 都要紧跟一份 `<!-- ai-fallback -->` 等价块，否则 AI 读到的页面会缺内容。
 * 在加载配置时检查，dev 与 build 都会直接失败并列出位置。
 */
function assertWidgetPairs(sections: CatalogSection[]) {
  const problems = sections.flatMap((s) =>
    s.pages.flatMap((p) =>
      scanWidgets(readFileSync(join(contentDir, p.file), "utf8")).errors.map((e) => `${p.file} ${e}`),
    ),
  );
  if (problems.length) {
    throw new Error(`小组件与 AI 等价块没有一一配对：\n${problems.join("\n")}`);
  }
}

/**
 * 开发服务里也能取到 `<页面地址>.md`、llms.txt 与 llms-full.txt（构建时由 writeAiArtifacts 写成静态文件），
 * 页顶“复制 Markdown”与读这些文件的小组件在 dev 下同样可用。中间件看到的地址不带 base。
 */
function serveAiMarkdown(): Plugin {
  const input = () => ({ contentDir, catalog, order: readingOrder(catalog), siteUrl: SITE_URL });
  return {
    name: "nb-docs-ai-markdown",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const raw = req.url?.split("?")[0] ?? "";
        const path = raw.startsWith(BASE) ? `/${raw.slice(BASE.length)}` : raw;
        let text: string | undefined;
        if (path === "/llms.txt" || path === "/index.md") text = llmsIndex(input());
        else if (path === "/llms-full.txt") text = llmsFull(input());
        else if (path.endsWith(".md")) {
          const page = catalog.flatMap((s) => s.pages).find((p) => !p.placeholder && `${p.link}.md` === path);
          if (page) text = pageMarkdown(page, input());
        }
        if (text === undefined) return next();
        res.setHeader("content-type", `${path.endsWith(".md") ? "text/markdown" : "text/plain"}; charset=utf-8`);
        res.end(text);
      });
    },
  };
}

/** 把定稿原型的排印类名挂到 markdown-it 渲染出的元素上，原型的样式因此原样生效 */
function addDocClasses(md: MarkdownIt) {
  const byTag: Record<string, string> = {
    h1: "doc-h1",
    h2: "doc-h2",
    h3: "doc-h3",
    h4: "doc-h4",
    p: "doc-p",
    ul: "doc-ul",
    ol: "doc-ol",
    blockquote: "doc-quote",
    hr: "doc-hr",
  };
  md.core.ruler.push("nb-doc-classes", (state) => {
    for (const token of state.tokens) {
      const cls = token.nesting !== -1 ? byTag[token.tag] : undefined;
      if (cls) token.attrJoin("class", cls);
      for (const child of token.children ?? []) {
        if (child.type === "code_inline") child.attrJoin("class", "doc-inline-code");
      }
    }
  });
  md.renderer.rules.table_open = () => '<div class="table-scroll"><table class="doc-table">\n';
  md.renderer.rules.table_close = () => "</table></div>\n";
}

export default defineConfig<DocsThemeConfig>({
  srcDir: "content",
  base: BASE,
  lang: "zh-CN",
  title: "NeuroBook 文档",
  titleTemplate: ":title · NeuroBook 文档",
  description: "NeuroBook 官方文档：写长篇的书房，替你记住每一笔变化。教程、实战指南、插件开发与参考手册。",
  cleanUrls: true,
  // sitemap 的 <lastmod> 取各页最后一次提交的时间（CI 里要拉全历史，见 .github/workflows/docs-site.yml）
  lastUpdated: true,
  // 昼夜主题由站点自己管（html[data-theme]），不用 VitePress 的 .dark 类
  appearance: false,
  head: [
    // head 里的地址 VitePress 不加 base，自己拼
    ["link", { rel: "icon", type: "image/svg+xml", href: `${BASE}favicon.svg` }],
    ["meta", { name: "theme-color", content: "#f3ecdf" }],
    [
      "script",
      {},
      `(function(){try{var t=localStorage.getItem("nb-docs-theme");document.documentElement.setAttribute("data-theme",t==="dark"?"dark":"light")}catch(e){document.documentElement.setAttribute("data-theme","light")}})()`,
    ],
  ],
  themeConfig: {
    catalog,
    siteUrl: SITE_URL,
    repoUrl: REPO_URL,
  },
  markdown: {
    theme: { light: "github-light", dark: "github-dark" },
    config(md) {
      md.core.ruler.before("normalize", "nb-widgets", (state) => {
        state.src = toWebMarkdown(withSiteUrl(state.src, SITE_URL));
      });
      addDocClasses(md);
    },
  },
  sitemap: {
    // 条目地址是相对的（不带 base），按 hostname 解析，所以 hostname 要带上 base 并以斜杠结尾
    hostname: `${SITE_URL}/`,
    // 占位页没有正文，不进站点地图
    transformItems: (items) => {
      const placeholders = new Set(
        catalog.flatMap((s) => s.pages.filter((p) => p.placeholder).map((p) => p.link.slice(1))),
      );
      return items.filter((item) => !placeholders.has(item.url.replace(/\/$/, "")));
    },
  },
  vite: {
    plugins: [tailwindcss(), serveAiMarkdown()],
    // 世界引擎那一块约 760 KB（gzip 约 210 KB），只在挂了 canon 小组件的页面按需加载
    build: { chunkSizeWarningLimit: 900 },
  },
  async buildEnd(siteConfig) {
    await writeAiArtifacts({
      outDir: siteConfig.outDir,
      contentDir,
      catalog,
      order: readingOrder(catalog),
      siteUrl: SITE_URL,
    });
    await writeSearchIndex(siteConfig.outDir, readingOrder(catalog).length);
  },
});
