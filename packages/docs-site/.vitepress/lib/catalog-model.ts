/** 卷目的数据形状与纯函数，浏览器与 Node 两边都用；读文件的部分在 catalog.ts */

export interface CatalogPage {
  code: string;
  title: string;
  /** 卷目带与目录里放不下长标题时用的短名：取全角冒号前的部分 */
  short: string;
  description: string;
  section: SectionKey;
  order: number;
  /** 站内路径，不带 .html，例如 /tutorials/world-engine */
  link: string;
  /** 源文件相对 content/ 的路径 */
  file: string;
  placeholder: boolean;
  /** 页里有可交互的小组件 */
  live: boolean;
}

export type SectionKey = "tutorials" | "guides" | "build" | "reference" | "ai";

export interface CatalogSection {
  key: SectionKey;
  /** 顶栏与目录里的分区名 */
  label: string;
  /** 目录分组标题，带中文序号 */
  heading: string;
  pages: CatalogPage[];
}

export const SECTION_META: Array<{ key: SectionKey; label: string; heading: string }> = [
  { key: "tutorials", label: "教程", heading: "一、教程" },
  { key: "guides", label: "实战指南", heading: "二、实战指南" },
  { key: "build", label: "插件开发", heading: "三、插件开发" },
  { key: "reference", label: "参考手册", heading: "四、参考手册" },
  { key: "ai", label: "AI 入口", heading: "五、AI 入口" },
];

/** 按阅读顺序排好的稳定页，用于上一篇与下一篇 */
export function readingOrder(sections: CatalogSection[]): CatalogPage[] {
  return sections.flatMap((s) => s.pages.filter((p) => !p.placeholder));
}
