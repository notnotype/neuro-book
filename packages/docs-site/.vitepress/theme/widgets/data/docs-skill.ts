/**
 * A2“安装文档 Skill”的数据：四种工具的 Skill 目录、生效方式与安装命令，以及 Agent 读文档的三步。
 * 命令里的站点地址取部署时的 SITE_URL（网页里来自 themeConfig）；等价块按正文写死的地址核对，
 * 部署到别处时两边经同一个替换（lib/ai-artifacts.ts 的 withSiteUrl）一起换。
 */

export interface SkillTool {
  id: string;
  label: string;
  name: string;
  /** 用户级 Skill 目录；NeuroBook 内置的不是磁盘路径 */
  dir: string;
  path: string;
  effect: string;
}

export const TOOLS: readonly SkillTool[] = [
  {
    id: "generic",
    label: "Antigravity / 通用",
    name: "Antigravity / 通用 Agent Skills",
    dir: "~/.agents/skills",
    path: "~/.agents/skills/neurobook-docs/SKILL.md（或项目内 .agents/skills/neurobook-docs/SKILL.md）",
    effect: "保存即可被支持通用标准目录的 Agent 自动发现",
  },
  {
    id: "claude",
    label: "Claude Code",
    name: "Claude Code",
    dir: "~/.claude/skills",
    path: "~/.claude/skills/neurobook-docs/SKILL.md（或项目内 .claude/skills/neurobook-docs/SKILL.md）",
    effect: "保存后新会话即可触发或在指令里点名使用",
  },
  {
    id: "codex",
    label: "Codex",
    name: "Codex",
    dir: "~/.codex/skills",
    path: "~/.codex/skills/neurobook-docs/SKILL.md（或 ~/.agents/skills/neurobook-docs/SKILL.md）",
    effect: "保存后按 Skill 规范发现与加载",
  },
  {
    id: "neurobook",
    label: "NeuroBook 内置",
    name: "NeuroBook 内置对话（$ 标签）",
    dir: "user://skills",
    path: "user://skills/neurobook-docs/SKILL.md（在 设置 → AI → Skill 点“打开 Skill 文件夹”进入）",
    effect: "无需重启，目录热刷新立即可用，在对话里打 $neurobook-docs 带上",
  },
];

export function installCommand(tool: SkillTool, siteUrl: string): string {
  if (tool.id === "neurobook") return `在 设置 → AI → Skill 点“打开 Skill 文件夹”，新建 neurobook-docs/SKILL.md，粘进 ${siteUrl}/skill.md 的内容`;
  const dir = `${tool.dir}/neurobook-docs`;
  return `mkdir -p ${dir} && curl -fsSL ${siteUrl}/skill.md -o ${dir}/SKILL.md`;
}

export const STEPS = (siteUrl: string) => [
  { title: "拉目录", text: `Agent 请求 ${siteUrl}/llms.txt，拿到当前最新的全部稳定页目录与 .md 直链` },
  { title: "按需读单页", text: "按问题命中 1–2 个页面，直接拉取对应 /<section>/<slug>.md 纯 Markdown 原文" },
  { title: "零噪音消费", text: "互动小组件在 .md 里已换成结构化的等价表格，直接产出准确代码与排错步骤" },
];

export const PREVIEWS = [
  { code: "T8", link: "/tutorials/safe-workspace" },
  { code: "G9", link: "/guides/worldlines" },
];

export function docsSkillFacts(siteUrl = "https://docs.neurobook.net"): string[] {
  return [
    ...TOOLS.map((t) => `| ${t.name} | ${t.path} | ${t.effect} |`),
    ...TOOLS.map((t) => `${t.label}：${installCommand(t, siteUrl)}`),
    ...STEPS(siteUrl).map((s, i) => `${i + 1}. ${s.title}：${s.text}`),
    `预览 Agent 实际拉到的纯 Markdown：${PREVIEWS.map((p) => `${p.code}（${p.link}.md）`).join("、")}`,
  ];
}
