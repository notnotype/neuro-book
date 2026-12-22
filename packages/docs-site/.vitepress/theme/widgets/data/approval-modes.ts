/**
 * T8“六件事 × 四档审批模式”的数据：星璃主对话（不绑定作品）在四档模式下对六件事的判定，以及点开“问你”的一行
 * 看到的审批卡。判定按 Agent 权限 Spec 的顺序整理（拒绝规则最先；写 user:// 只有 yolo 放行；allow-writes 放行
 * 写入但不放行 shell；auto 交审批模型），是教学用的一张静态表，不调用产品的判定函数。
 * 页面的 AI 等价块必须逐行与 ROWS 相同，tests/widget-equivalence.test.ts 核对。
 */

export type ModeId = "ask" | "allow-writes" | "auto" | "yolo";

export const MODES: readonly { id: ModeId; label: string }[] = [
  { id: "ask", label: "每次询问" },
  { id: "allow-writes", label: "放行写入" },
  { id: "auto", label: "自动判断" },
  { id: "yolo", label: "全部放行" },
];

export interface ApprovalRow {
  id: string;
  action: string;
  /** 四档模式下的判定原文；以“直接做”开头的是放行，其余都会停下来 */
  verdicts: Record<ModeId, string>;
  /** 判定里特意加粗的那几格：放行写入、自动判断也不放过的事 */
  stressed?: ModeId[];
  /** 停下来时审批卡上的样子 */
  card?: { cause: string; target: string; del?: string; add: string };
}

export const ROWS: readonly ApprovalRow[] = [
  { id: "read", action: "读第 1 章", verdicts: { ask: "直接做", "allow-writes": "直接做", auto: "直接做", yolo: "直接做" } },
  {
    id: "own",
    action: "写自有目录（session://、tmp://、bot://memory/）",
    verdicts: { ask: "直接做", "allow-writes": "直接做", auto: "直接做", yolo: "直接做" },
  },
  {
    id: "chapter",
    action: "改第 1 章一句话",
    verdicts: { ask: "问你", "allow-writes": "直接做", auto: "交审批模型判断，拿不准才问你*", yolo: "直接做" },
    card: {
      cause: "审批模式要求",
      target: "projects://星瑕/manuscripts.binder/ch01.md",
      del: "银白的长发垂到腰际",
      add: "淡金色的长发垂到腰际",
    },
  },
  {
    id: "canon",
    action: "改星瑕的设定",
    verdicts: { ask: "问你", "allow-writes": "直接做", auto: "交审批模型判断，拿不准才问你", yolo: "直接做" },
    card: { cause: "审批模式要求", target: "世界引擎条目 星瑕 · character.样子", del: "哥哥", add: "原身" },
  },
  {
    id: "shell",
    action: "运行一条终端命令（shell）",
    verdicts: { ask: "问你", "allow-writes": "问你", auto: "交审批模型判断，拿不准才问你", yolo: "直接做" },
    stressed: ["allow-writes"],
    card: { cause: "审批模式要求（放行写入不放行终端命令）", target: "shell", add: "git diff --stat" },
  },
  {
    id: "user",
    action: "改 NeuroBook 用户设置（user://）",
    verdicts: { ask: "问你", "allow-writes": "还是问你", auto: "还是问你", yolo: "直接做" },
    stressed: ["allow-writes", "auto"],
    card: { cause: "改用户设置必须确认", target: "user://settings.json", del: '"approvalMode": "ask"', add: '"approvalMode": "yolo"' },
  },
];

export const YOLO_WARNING = "从这里开始，她做完你才知道。";
export const AUTO_NOTE =
  "* 在绑定了某部作品的专属对话里，切到 auto（自动判断）时，修改这本书自身（project://）的文件会像“放行写入”一样直接放行；星璃主对话不绑定作品，改任何书在 auto 下都先过审批模型。";

export const isDirect = (verdict: string) => verdict.startsWith("直接做");

export const AUTO_CAUSE = "审批模型拿不准";

/** 审批卡第一行“为什么会问”：自动判断下停下来的都是审批模型拿不准，改用户设置不论哪档都是必须确认 */
export function causeFor(row: ApprovalRow, mode: ModeId): string {
  if (!row.card) return "";
  return mode === "auto" && row.id !== "user" ? AUTO_CAUSE : row.card.cause;
}

/** AI 等价块里必须原样出现的内容（比较前去掉粗体、行内代码记号与多余空白） */
export function approvalFacts(): string[] {
  return [
    ...ROWS.map((r) => `| ${r.action} | ${MODES.map((m) => r.verdicts[m.id]).join(" | ")} |`),
    ...ROWS.filter((r) => r.card).map((r) => {
      const c = r.card!;
      return `${r.action}：${c.cause}；目标 ${c.target}；${c.del ? `删 ${c.del}，` : ""}加 ${c.add}`;
    }),
    `自动判断下停下来的事，卡上写“${AUTO_CAUSE}”`,
    YOLO_WARNING,
    AUTO_NOTE,
  ];
}
