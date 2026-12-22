/**
 * 构建结束后写出给 AI 与 Agent 读的文件（做法与取舍见 w00073 t01 的调研 04-for-ai）：
 *
 * - 每个稳定页一份 `<页面地址>.md`：去掉 frontmatter 与小组件外壳，只留正文与 AI 等价块；
 *   站内链接改写成 .md 地址，AI 顺着链接读到的也是 Markdown。
 * - `llms.txt`：按分区列出全部稳定页的 .md 地址与一句说明；`llms-full.txt`：全部稳定页正文拼在一起。
 * - `skill.md` 与 `/.well-known/agent-skills/index.json`：导航型 Skill，正文取自 A2 页里那份 SKILL.md 示例，
 *   只写“去哪里取”，内容永远现取，所以不随版本过期；index.json 带 sha256 供客户端判断有没有更新。
 *
 * 占位页没有正文，一律不写。sitemap.xml 由 VitePress 自己生成（config.ts 的 sitemap，已排除占位页），不放 .md。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { splitFrontmatter, type CatalogPage, type CatalogSection } from "./catalog";
import { scanWidgets, toAiMarkdown } from "./widgets";

export interface AiArtifactInput {
  outDir: string;
  contentDir: string;
  catalog: CatalogSection[];
  order: CatalogPage[];
  siteUrl: string;
}

const SKILL_SOURCE = "ai/docs-skill.md";
const SITE_SUMMARY =
  "NeuroBook 是本地优先的长篇写作工作区：手稿是纯文本，世界引擎顺着章节记账重算设定，AI 助手星璃的每一处改动都经作者审批。本站是它的官方文档。";

function write(outDir: string, path: string, content: string) {
  const file = join(outDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/**
 * 正文里写死的站点地址。部署到别处（例如 GitHub Pages 的项目页）时，网页版与 AI 文件里的这个前缀都换成实际的
 * SITE_URL，读者复制的命令与 Agent 顺着走的链接才指向真正在线的那一份。
 */
export const CANONICAL_SITE_URL = "https://docs.neurobook.net";

export function withSiteUrl(md: string, siteUrl: string): string {
  return siteUrl === CANONICAL_SITE_URL ? md : md.replaceAll(CANONICAL_SITE_URL, siteUrl);
}

/**
 * 站内绝对链接 `](/section/slug)` 或 `](/section/slug#x)` 改成完整地址：有 .md 的稳定页指向 .md，占位页没有 .md，
 * 指向它的网页；正文写死的站点地址换成实际的。
 */
function linkToMarkdown(md: string, input: Pick<AiTextInput, "siteUrl" | "order">): string {
  const stable = new Set(input.order.map((p) => p.link));
  const linked = md.replace(/\]\((\/[a-z-]+\/[a-z0-9-]+)(#[^)]*)?\)/g, (_m, path: string, hash = "") => {
    return `](${input.siteUrl}${path}${stable.has(path) ? ".md" : ""}${hash})`;
  });
  return withSiteUrl(linked, input.siteUrl);
}

export function pageMarkdown(page: CatalogPage, input: AiTextInput): string {
  const { body } = splitFrontmatter(readFileSync(join(input.contentDir, page.file), "utf8"));
  const text = linkToMarkdown(toAiMarkdown(body).trim(), input);
  return `${text}\n\n---\n\n网页版：${input.siteUrl}${page.link}\n`;
}

/** A2 页里 ````markdown 围栏中的 SKILL.md 示例就是线上 skill.md 的唯一来源 */
function skillMarkdown(contentDir: string): string {
  const src = readFileSync(join(contentDir, SKILL_SOURCE), "utf8");
  const m = /^````markdown\n([\s\S]*?)\n````$/m.exec(src);
  if (!m) throw new Error(`${SKILL_SOURCE} 里找不到 \`\`\`\`markdown 包着的 SKILL.md 示例`);
  return `${m[1].trim()}\n`;
}

export type AiTextInput = Omit<AiArtifactInput, "outDir">;

export function llmsIndex({ catalog, siteUrl }: AiTextInput): string {
  const llms = [`# NeuroBook 文档`, "", `> ${SITE_SUMMARY}`, ""];
  for (const section of catalog) {
    const stable = section.pages.filter((p) => !p.placeholder);
    if (!stable.length) continue;
    llms.push(`## ${section.label}`, "");
    for (const p of stable) llms.push(`- [${p.code} ${p.title}](${siteUrl}${p.link}.md): ${p.description}`);
    llms.push("");
  }
  llms.push(
    "## 其它入口",
    "",
    `- [全站正文合集](${siteUrl}/llms-full.txt): 全部稳定页的 Markdown 拼成一份，只在需要通读全站时取`,
    `- [在线文档 Skill](${siteUrl}/skill.md): 给 Agent 用的导航型 Skill`,
    `- [站点地图](${siteUrl}/sitemap.xml)`,
    "",
  );
  return llms.join("\n");
}

export function llmsFull(input: AiTextInput, pages?: Map<string, string>): string {
  const { order, siteUrl } = input;
  const full = [`# NeuroBook 文档（全站正文）`, "", `> ${SITE_SUMMARY}`, ""];
  for (const p of order) full.push(`<!-- ${siteUrl}${p.link} -->`, "", pages?.get(p.link) ?? pageMarkdown(p, input), "");
  return full.join("\n");
}

/**
 * 构建门禁的后半段：每个小组件的等价块都原样落进了它那一页的 .md 与 llms-full.txt。
 * 前半段（源文件里成对）在 config.ts 加载时查；这里查的是真正写出去、AI 读到的文件，改写链接以后也要对得上。
 */
export function assertFallbacksShipped(input: AiTextInput, pages: Map<string, string>, full: string) {
  const problems: string[] = [];
  for (const page of input.order) {
    const { body } = splitFrontmatter(readFileSync(join(input.contentDir, page.file), "utf8"));
    for (const block of scanWidgets(body).blocks) {
      const expected = linkToMarkdown(block.fallback, input);
      if (!pages.get(page.link)?.includes(expected)) problems.push(`${page.file} 的 ${block.name}：等价块没有写进 ${page.link}.md`);
      if (!full.includes(expected)) problems.push(`${page.file} 的 ${block.name}：等价块没有写进 llms-full.txt`);
    }
  }
  if (problems.length) throw new Error(`小组件的 AI 等价块没有落进 AI 文件：\n${problems.join("\n")}`);
}

export async function writeAiArtifacts(input: AiArtifactInput) {
  const { outDir, contentDir, order, siteUrl } = input;
  const pages = new Map<string, string>();
  for (const page of order) {
    const md = pageMarkdown(page, input);
    pages.set(page.link, md);
    write(outDir, `${page.link}.md`, md);
  }
  write(outDir, "llms.txt", llmsIndex(input));
  // 首页没有正文，它的 .md 镜像就是全站目录（A3 页的地址对照表里写着 /index.md）
  write(outDir, "index.md", llmsIndex(input));
  const full = llmsFull(input, pages);
  write(outDir, "llms-full.txt", full);
  assertFallbacksShipped(input, pages, full);

  const skill = withSiteUrl(skillMarkdown(contentDir), siteUrl);
  write(outDir, "skill.md", skill);
  const digest = createHash("sha256").update(skill).digest("hex");
  const description = /^description:\s*(.+)$/m.exec(skill)?.[1] ?? "";
  write(
    outDir,
    ".well-known/agent-skills/index.json",
    `${JSON.stringify(
      {
        $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        skills: [
          { name: "neurobook-docs", type: "skill-md", description, url: `${siteUrl}/skill.md`, digest: `sha256:${digest}` },
        ],
      },
      null,
      2,
    )}\n`,
  );
}
