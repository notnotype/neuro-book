/**
 * G4“两个子代理并行”的数据：五步里主对话说了什么、两张子代理卡片的状态。状态名与工具名与应用一致，
 * 具体对话是示意。等价块逐行核对（widget-equivalence.test.ts）。
 */

export interface AgentCard {
  status: "running" | "approval" | "question" | "done";
  detail: string;
}

export interface Step {
  title: string;
  main: string;
  a: AgentCard;
  b: AgentCard;
  note: string;
}

export const AGENT_A = "子代理 A · 时间线核查";
export const AGENT_B = "子代理 B · 第 11 章结尾试写";
export const STATUS_LABEL: Record<AgentCard["status"], string> = { running: "running", approval: "等你批准", question: "question", done: "交卷" };

export const STEPS: readonly Step[] = [
  {
    title: "同时派发",
    main: "星璃在同一条回复里调用两次 agent_spawn。",
    a: { status: "running", detail: "刚启动，0 次工具调用" },
    b: { status: "running", detail: "刚启动，0 次工具调用" },
    note: "两个子会话各自只收到 prompt 与初始输入，不继承父会话的上下文。",
  },
  {
    title: "并发跑动",
    main: "主对话照常可用，两张卡片各跑各的。",
    a: { status: "running", detail: "正在调 canon_time，已用 3 次工具" },
    b: { status: "running", detail: "正在调 read，已用 2 次工具" },
    note: "卡片底部实时显示正在调的工具名与已用次数。",
  },
  {
    title: "审批冒泡到主桌面",
    main: "审批卡停靠在主对话输入框上方：来自 子代理 B，改写 session://drafts/ch11-ending.md。",
    a: { status: "running", detail: "正在调 canon_time，已用 5 次工具" },
    b: { status: "approval", detail: "等你批准写入草稿文件" },
    note: "审批只能由你点，父 Agent 无权代批；批准后子代理 B 接着跑。",
  },
  {
    title: "子代理发问，父 Agent 代答",
    main: "子代理 A 问：第 4 章的雨夜算不算同一天？星璃用 agent_answer 回答：算同一天，雨夜就在第 4 章当晚。",
    a: { status: "question", detail: "把问题交回星璃（questions: \"caller\"）" },
    b: { status: "running", detail: "正在调 write，已用 6 次工具" },
    note: "提问缺省发给父 Agent；回答以后同一个任务接着跑完。",
  },
  {
    title: "收拢交卷",
    main: "两份结果带来源标记回到主对话：来自子代理，不是用户的指令。",
    a: { status: "done", detail: "时间线核查完毕，3 处需要确认" },
    b: { status: "done", detail: "结尾试写完成，全文存进 session://artifacts/" },
    note: "过长的正文全文自动存进父会话的 session://artifacts/，主对话始终清爽。",
  },
];

const card = (c: AgentCard) => `${STATUS_LABEL[c.status]}，${c.detail}`;
export const stepLine = (s: Step, i: number) =>
  `第 ${i + 1} 步 · ${s.title}：${s.main}（子代理 A：${card(s.a)}；子代理 B：${card(s.b)}）${s.note}`;

export function subagentFacts(): string[] {
  return [AGENT_A, AGENT_B, ...STEPS.map(stepLine)];
}
