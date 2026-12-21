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
import { toAiMarkdown } from "./widgets";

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

/** 站内绝对链接 `](/section/slug)` 或 `](/section/slug#x)` 改成完整的 .md 地址 */
function linkToMarkdown(md: string, siteUrl: string): string {
  return md.replace(/\]\((\/[a-z-]+\/[a-z0-9-]+)(#[^)]*)?\)/g, (_m, path: string, hash = "") => {
    return `](${siteUrl}${path}.md${hash})`;
  });
}

export function pageMarkdown(page: CatalogPage, contentDir: string, siteUrl: string): string {
  const { body } = splitFrontmatter(readFileSync(join(contentDir, page.file), "utf8"));
  const text = linkToMarkdown(toAiMarkdown(body).trim(), siteUrl);
  return `${text}\n\n---\n\n网页版：${siteUrl}${page.link}\n`;
}

/** A2 页里 ````markdown 围栏中的 SKILL.md 示例就是线上 skill.md 的唯一来源 */
function skillMarkdown(contentDir: string): string {
  const src = readFileSync(join(contentDir, SKILL_SOURCE), "utf8");
  const m = /^````markdown\n([\s\S]*?)\n````$/m.exec(src);
  if (!m) throw new Error(`${SKILL_SOURCE} 里找不到 \`\`\`\`markdown 包着的 SKILL.md 示例`);
  return `${m[1].trim()}\n`;
}

export async function writeAiArtifacts(input: AiArtifactInput) {
  const { outDir, contentDir, catalog, order, siteUrl } = input;
  const pages = new Map<string, string>();
  for (const page of order) {
    const md = pageMarkdown(page, contentDir, siteUrl);
    pages.set(page.link, md);
    write(outDir, `${page.link}.md`, md);
  }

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
  write(outDir, "llms.txt", llms.join("\n"));

  const full = [`# NeuroBook 文档（全站正文）`, "", `> ${SITE_SUMMARY}`, ""];
  for (const p of order) full.push(`<!-- ${siteUrl}${p.link} -->`, "", pages.get(p.link) ?? "", "");
  write(outDir, "llms-full.txt", full.join("\n"));

  const skill = skillMarkdown(contentDir);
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
