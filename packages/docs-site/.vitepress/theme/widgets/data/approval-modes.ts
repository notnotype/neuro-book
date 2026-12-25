/**
 * T8“六件事 × 两档审批模式”的数据：星璃主对话（不绑定作品）在两档模式下对六件事的判定，以及点开“问你”的一行
 * 看到的审批卡。判定按 Agent 权限 Spec 的顺序整理，是教学用的一张静态表，不调用产品的判定函数。
 * 页面的 AI 等价块必须逐行与 ROWS 相同，tests/widget-equivalence.test.ts 核对。
 */

export type ModeId = "yolo" | "ask";

export const MODES: readonly { id: ModeId; label: string }[] = [
  { id: "yolo", label: "都放手" },
  { id: "ask", label: "执行前先问" },
];

export interface ApprovalRow {
  id: string;
  action: string;
  /** 两档模式下的判定原文；以“直接做”开头的是放行，其余都会停下来 */
  verdicts: Record<ModeId, string>;
  /** 停下来时审批卡上的样子 */
  card?: { cause: string; target: string; del?: string; add: string };
}

export const ROWS: readonly ApprovalRow[] = [
  { id: "read", action: "读第 1 章", verdicts: { yolo: "直接做", ask: "直接做" } },
  {
    id: "own",
    action: "写自有目录（session://、tmp://、bot://memory/）",
    verdicts: { yolo: "直接做", ask: "直接做" },
  },
  {
    id: "chapter",
    action: "改第 1 章一句话",
    verdicts: { yolo: "直接做", ask: "问你" },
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
    verdicts: { yolo: "直接做", ask: "问你" },
    card: { cause: "审批模式要求", target: "世界引擎条目 星瑕 · character.样子", del: "哥哥", add: "原身" },
  },
  {
    id: "shell",
    action: "运行一条终端命令（shell）",
    verdicts: { yolo: "直接做", ask: "问你" },
    card: { cause: "审批模式要求", target: "shell", add: "git diff --stat" },
  },
  {
    id: "user",
    action: "改 NeuroBook 用户设置（user://）",
    verdicts: { yolo: "直接做", ask: "问你" },
    card: { cause: "审批模式要求", target: "user://settings.json", del: '"nbook.editor/markdown.fontSize": 17', add: '"nbook.editor/markdown.fontSize": 18' },
  },
];

export const YOLO_WARNING = "从这里开始，她做完你才知道。";

export const isDirect = (verdict: string) => verdict.startsWith("直接做");

/** AI 等价块里必须原样出现的内容（比较前去掉粗体、行内代码记号与多余空白） */
export function approvalFacts(): string[] {
  return [
    ...ROWS.map((r) => `| ${r.action} | ${MODES.map((m) => r.verdicts[m.id]).join(" | ")} |`),
    ...ROWS.filter((r) => r.card).map((r) => {
      const c = r.card!;
      return `${r.action}：${c.cause}；目标 ${c.target}；${c.del ? `删 ${c.del}，` : ""}加 ${c.add}`;
    }),
    YOLO_WARNING,
  ];
}
