/**
 * T7“谁知道什么”的数据：《星瑕》五个秘密在故事开始前的知情矩阵，以及读到第 1 章末、第 2 章末时变了的格子与出处。
 * 读者一列只按正文里的揭示（暗示 hint、明说 explicit）计算。等价块逐行核对（widget-equivalence.test.ts）。
 */

export const COLUMNS = ["彗", "星瑕", "星瑾", "读者"] as const;
export type Who = (typeof COLUMNS)[number];

export interface SecretRow {
  id: string;
  secret: string;
  tier: "保密" | "绝密";
  initial: Record<Who, string>;
  plan: string;
}

export const SECRETS: readonly SecretRow[] = [
  { id: "s1", secret: "哥哥就是星瑕", tier: "保密", initial: { 彗: "知道", 星瑕: "知道", 星瑾: "不知道", 读者: "不知道" }, plan: "第 1 章明说" },
  { id: "s2", secret: "星瑕做过魔法少女", tier: "保密", initial: { 彗: "知道", 星瑕: "知道", 星瑾: "忘了（六岁见过）", 读者: "不知道" }, plan: "第 1 章明说" },
  { id: "s3", secret: "那几年哥哥是被软禁", tier: "保密", initial: { 彗: "知道（在场推出）", 星瑕: "知道", 星瑾: "不知道", 读者: "不知道" }, plan: "第 2 章暗示；第 3 章待定决策" },
  { id: "s4", secret: "软禁处留着的是魔偶", tier: "保密", initial: { 彗: "知道", 星瑕: "知道", 星瑾: "不知道", 读者: "不知道" }, plan: "暂未安排" },
  { id: "s5", secret: "父母没有死", tier: "绝密", initial: { 彗: "不知道", 星瑕: "不知道", 星瑾: "不知道", 读者: "不知道" }, plan: "计划第 3 章明说" },
];

export interface CellChange {
  secret: string;
  who: Who;
  to: string;
  source: string;
}

export const POSITIONS: readonly { id: string; label: string; changes: readonly CellChange[] }[] = [
  { id: "initial", label: "故事开始前", changes: [] },
  {
    id: "ch01-end",
    label: "第 1 章末尾",
    changes: [
      { secret: "s1", who: "读者", to: "知道", source: "第 1 章第 8 段明说（镜子前散开认知滤镜）" },
      { secret: "s2", who: "读者", to: "知道", source: "第 1 章第 13 段明说（银行的魔法少女退役提醒）" },
    ],
  },
  {
    id: "ch02-end",
    label: "第 2 章末尾",
    changes: [
      { secret: "s3", who: "星瑾", to: "信错了", source: "第 2 章门口：以为哥哥不想回家" },
      { secret: "s3", who: "读者", to: "怀疑", source: "第 2 章第 10 段暗示" },
    ],
  },
];

export const FILTERS = [
  { id: "all", label: "全部" },
  { id: "reader-knows", label: "读者已经知道" },
  { id: "reader-not", label: "读者还不知道" },
  { id: "no-plan", label: "没打算怎么揭" },
] as const;

/** 读到某个位置时的整张矩阵：从初值起，依次叠上这个位置以前（含）各处的变化 */
export function matrixAt(positionId: string): Record<string, Record<Who, string>> {
  const index = POSITIONS.findIndex((p) => p.id === positionId);
  const matrix = Object.fromEntries(SECRETS.map((s) => [s.id, { ...s.initial }]));
  for (const pos of POSITIONS.slice(0, index + 1)) for (const c of pos.changes) matrix[c.secret][c.who] = c.to;
  return matrix;
}

const secretName = (id: string) => SECRETS.find((s) => s.id === id)!.secret;

export function changeLine(c: CellChange, from: string): string {
  return `${c.who} × ${secretName(c.secret)}：${from} → ${c.to}（${c.source}）`;
}

export function secretsFacts(): string[] {
  const facts = [
    `| 秘密（保密档） | ${COLUMNS.join(" | ")} | 打算怎么揭 |`,
    ...SECRETS.map((s) => `| ${s.secret}（${s.tier}） | ${COLUMNS.map((c) => s.initial[c]).join(" | ")} | ${s.plan} |`),
  ];
  POSITIONS.forEach((pos, i) => {
    if (!i) return;
    const before = matrixAt(POSITIONS[i - 1].id);
    facts.push(`${pos.label}变化`, ...pos.changes.map((c) => changeLine(c, before[c.secret][c.who])));
  });
  facts.push(`快捷筛选：${FILTERS.slice(1).map((f) => f.label).join(" / ")}`);
  return facts;
}
