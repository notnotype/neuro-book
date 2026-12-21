import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type MarkdownOptions } from "vitepress";
type MarkdownIt = Parameters<NonNullable<MarkdownOptions["config"]>>[0];
import { loadCatalog, readingOrder, type CatalogSection } from "./lib/catalog";
import { scanWidgets, toWebMarkdown } from "./lib/widgets";
import { pageMarkdown, writeAiArtifacts } from "./lib/ai-artifacts";
import type { Plugin } from "vite";

const contentDir = fileURLToPath(new URL("../content", import.meta.url));
const SITE_URL = "https://docs.neurobook.net";
const REPO_URL = "https://github.com/notnotype/neuro-book";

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

/** 开发服务里也能取到 `<页面地址>.md`（构建时由 writeAiArtifacts 写成静态文件），页顶“复制 Markdown”在 dev 下同样可用 */
function serveAiMarkdown(): Plugin {
  return {
    name: "nb-docs-ai-markdown",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        const page = path.endsWith(".md")
          ? catalog.flatMap((s) => s.pages).find((p) => !p.placeholder && `${p.link}.md` === path)
          : undefined;
        if (!page) return next();
        res.setHeader("content-type", "text/markdown; charset=utf-8");
        res.end(pageMarkdown(page, contentDir, SITE_URL));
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
  lang: "zh-CN",
  title: "NeuroBook 文档",
  titleTemplate: ":title · NeuroBook 文档",
  description: "NeuroBook 官方文档：写长篇的书房，替你记住每一笔变化。教程、实战指南、插件开发与参考手册。",
  cleanUrls: true,
  // 昼夜主题由站点自己管（html[data-theme]），不用 VitePress 的 .dark 类
  appearance: false,
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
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
        state.src = toWebMarkdown(state.src);
      });
      addDocClasses(md);
    },
  },
  sitemap: {
    hostname: SITE_URL,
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
    resolve: {
      // 小组件在浏览器里跑真实的世界服务：它不在 nb-canon 的浏览器入口里，按源码路径引入；所依赖的 node:path 换成浏览器版
      alias: [
        { find: "#nb-canon-service", replacement: fileURLToPath(new URL("../../nb-canon/src/service/service.ts", import.meta.url)) },
        { find: "node:path", replacement: "path-browserify" },
      ],
    },
  },
  async buildEnd(siteConfig) {
    await writeAiArtifacts({
      outDir: siteConfig.outDir,
      contentDir,
      catalog,
      order: readingOrder(catalog),
      siteUrl: SITE_URL,
    });
  },
});
