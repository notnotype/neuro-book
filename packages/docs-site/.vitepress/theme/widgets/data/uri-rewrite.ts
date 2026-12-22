/**
 * R1“单数地址改写与权限”的计算：按本页“单数地址改写表”的规则把 Agent 会话里的单数或短名地址改写成全局地址，
 * 判断是不是会话自有目录，以及 ask 模式下写入会怎样。教学用的重写，覆盖 project://、projects://、session://、bot://
 * 四种；产品的实现在 nbook.agent 插件。等价块的每一行都用这里的 rewriteUri 跑一遍核对（widget-equivalence.test.ts）。
 */

export interface UriContext {
  id: string;
  label: string;
  session: string;
  project?: { id: string; short: string };
  bot?: string;
  /** 子代理没有归属根（bot:// 报 no-owner-root） */
  subagent?: boolean;
}

export const CONTEXTS: readonly UriContext[] = [
  { id: "project", label: "绑定作品 p1（短名 xingxia）", session: "s1", project: { id: "p1", short: "xingxia" } },
  { id: "none", label: "无主项目会话", session: "s1" },
  { id: "bot", label: "Bot lyra 主对话", session: "bot-lyra", bot: "lyra" },
  { id: "sub", label: "Bot lyra 派出的子代理", session: "s7", bot: "lyra", subagent: true },
];

const HOST_DIRS = ["attachments", "artifacts", "jobs"];
const BOT_OWN = "memory/";
const BOT_EXCEPT = ["persona.md"];

export type RewriteResult =
  | { ok: true; uri: string; own: boolean; ownNote?: string; write: string }
  | { ok: false; code: string; write: string };

export function rewriteUri(ctx: UriContext, input: string): RewriteResult {
  const m = /^([a-z]+):\/\/(.*)$/.exec(input.trim());
  if (!m) return { ok: false, code: "invalid-uri", write: "失败（invalid-uri）" };
  const [, scheme, rest] = m;
  if (scheme === "project") {
    if (!ctx.project) return { ok: false, code: "no-project", write: "失败（no-project）" };
    return { ok: true, uri: `projects://${ctx.project.id}/${rest}`, own: false, write: "询问审批" };
  }
  if (scheme === "projects") {
    const [name, ...path] = rest.split("/");
    const id = ctx.project && (name === ctx.project.short || name === ctx.project.id) ? ctx.project.id : name;
    return { ok: true, uri: `projects://${id}/${path.join("/")}`, own: false, write: "询问审批（与 project:// 等价）" };
  }
  if (scheme === "session") {
    const first = rest.split("/")[0].toLowerCase();
    const uri = `sessions://${ctx.session}/home/${rest}`;
    if (rest.includes("/") && HOST_DIRS.includes(first)) {
      return { ok: true, uri, own: false, ownNote: "宿主子目录不分大小写", write: "执行被拒（permission-denied）" };
    }
    return { ok: true, uri, own: true, write: "免问放行（own）" };
  }
  if (scheme === "bot") {
    if (!ctx.bot || ctx.subagent) return { ok: false, code: "no-owner-root", write: "失败（no-owner-root）" };
    const uri = `bots://${ctx.bot}/${rest}`;
    if (BOT_EXCEPT.includes(rest)) return { ok: true, uri, own: false, ownNote: 'except: ["persona.md"]', write: "询问审批" };
    if (rest.startsWith(BOT_OWN)) return { ok: true, uri, own: true, ownNote: "memory/ 已在", write: "免问放行（own）" };
    return { ok: true, uri, own: false, write: "询问审批" };
  }
  return { ok: false, code: "unsupported", write: "这个演示只认 project://、projects://、session:// 与 bot://" };
}

export const PRESETS: readonly { context: string; input: string }[] = [
  { context: "project", input: "project://第1章.md" },
  { context: "project", input: "projects://xingxia/第1章.md" },
  { context: "none", input: "project://第1章.md" },
  { context: "project", input: "session://plan.md" },
  { context: "project", input: "session://Attachments/a.txt" },
  { context: "bot", input: "bot://memory/a.md" },
  { context: "bot", input: "bot://persona.md" },
  { context: "sub", input: "bot://memory/a.md" },
];

export function resultRow(ctx: UriContext, input: string): string {
  const r = rewriteUri(ctx, input);
  const uri = r.ok ? r.uri : `改写失败：${r.code}`;
  const own = r.ok && r.own ? "是" : "否";
  const note = r.ok && r.ownNote ? `（${r.ownNote}）` : "";
  return `| ${ctx.label} | ${input} | ${uri} | ${own}${note} | ${r.write} |`;
}

export function uriFacts(): string[] {
  return PRESETS.map((p) => resultRow(CONTEXTS.find((c) => c.id === p.context)!, p.input));
}
