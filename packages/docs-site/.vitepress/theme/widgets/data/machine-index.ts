/**
 * A3“机器可读入口”的数据：四个入口的路径、格式、内容范围与推荐用法。小组件每个标签都从本站取真实文件
 * （单页镜像用构建时同一个 toAiMarkdown 现场转换），表里只放描述。等价块逐行核对（widget-equivalence.test.ts）。
 */

export interface MachineEntry {
  id: string;
  tab: string;
  /** 站内路径（不带 base）；单页镜像是示意写法 */
  path: string;
  format: string;
  scope: string;
  use: string;
}

export const ENTRIES: readonly MachineEntry[] = [
  {
    id: "llms",
    tab: "llms.txt（按需目录）",
    path: "/llms.txt",
    format: "Markdown 索引",
    scope: "全站全部稳定页的分区目录、一句话摘要与 .md 直链",
    use: "外部 Agent 首选入口：先读它定位目标页，再按需拉取 1–3 个单页 .md",
  },
  {
    id: "page",
    tab: "单页 .md 镜像",
    path: "/<section>/<slug>.md",
    format: "纯 UTF-8 Markdown",
    scope: "单个文档页的纯净正文（含小组件等价表，无网页导航/脚本噪音）",
    use: "按需单页精读、页顶“复制 Markdown”按钮来源",
  },
  {
    id: "full",
    tab: "llms-full.txt",
    path: "/llms-full.txt",
    format: "纯 UTF-8 Markdown",
    scope: "全部稳定页纯 Markdown 按目录顺序拼接而成的整站单文件",
    use: "一次性离线建索引、RAG 切块或全站一致性审计（日常对话不建议整份塞进上下文）",
  },
  {
    id: "sitemap",
    tab: "sitemap.xml",
    path: "/sitemap.xml",
    format: "XML（sitemaps.org 0.9）",
    scope: "全部稳定页的规范 HTML 地址与 <lastmod>",
    use: "搜索引擎收录、定时检查哪几页发生了内容更新",
  },
];

/** 单页镜像一栏拿来对照的示例页（源文件相对 content/） */
export const SAMPLE_PAGE = { file: "tutorials/overview.md", link: "/tutorials/overview" };

export function machineIndexFacts(siteUrl = "https://docs.neurobook.net"): string[] {
  return [
    ...ENTRIES.map((e) => `| ${siteUrl}${e.path} | ${e.format} | ${e.scope} | ${e.use} |`),
    `单页 .md 镜像的对照示例：${SAMPLE_PAGE.link}`,
  ];
}
