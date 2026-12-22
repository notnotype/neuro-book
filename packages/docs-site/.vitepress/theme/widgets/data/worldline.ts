/**
 * G9“第 8 章回溯分叉”的数据：主线 main 四个变更、从切口 c1 分出的 r1，以及 r1 在不同分叉类型、带不带某个字段时
 * 每个字段的值与来历。按世界线 Spec 的规则整理成静态表（只有回溯有触发处、往回时长与 carry）；等价块逐行核对。
 */

export const MAIN_CHANGES = [
  { id: "c1", text: "第 8 章早：存款 20,000，回溯次数 1" },
  { id: "c2", text: "花掉 5,000" },
  { id: "c3", text: "妹妹腿骨折" },
  { id: "c4", text: "发动回溯" },
] as const;

export const FORK_TYPES = [
  { id: "rollback", label: "回溯（rollback）" },
  { id: "branch", label: "平行分支（branch）" },
  { id: "dream", label: "梦境（dream）" },
  { id: "if", label: "IF 线（if）" },
] as const;
export type ForkType = (typeof FORK_TYPES)[number]["id"];

export const CARRY = [
  { id: "count", path: "panel.回溯次数", label: "回溯次数" },
  { id: "know", path: "know.知情", label: "星瑕知情" },
] as const;

interface FieldValue {
  value: string;
  from: string;
}
export interface ForkField {
  label: string;
  main: string;
  /** 回溯且这个字段在 carry 里；回溯但不带；其余三种分叉 */
  carried?: FieldValue;
  kept: FieldValue;
  other: FieldValue;
  carry?: (typeof CARRY)[number]["id"];
}

export const FIELDS: readonly ForkField[] = [
  {
    label: "存款",
    main: "15,000",
    kept: { value: "20,000", from: "继承切口 c1 之前的共同过去（未发生 c2）" },
    other: { value: "20,000", from: "继承切口 c1 之前的共同过去（未发生 c2）" },
  },
  {
    label: "妹妹右腿",
    main: "骨折",
    kept: { value: "完好", from: "继承切口 c1 之前（未发生 c3）" },
    other: { value: "完好", from: "继承切口 c1 之前（未发生 c3）" },
  },
  {
    label: "回溯次数",
    main: "1",
    carry: "count",
    carried: { value: "0（带入 1 后在 r1 记一笔用掉一次）", from: "第一步来历标为“从主线 c4 带过来”" },
    kept: { value: "0（切口 c1 时是 1，在 r1 记一笔用掉一次）", from: "继承切口 c1 之前" },
    other: { value: "1", from: "继承切口 c1 之前；没有触发处，不记用掉" },
  },
  {
    label: "星瑕知情",
    main: "知道 c2/c3 发生的事",
    carry: "know",
    carried: { value: "依然知道", from: "从父线触发处 c4 带入有效知情（含在场推出），经历另带“记得原线上的”" },
    kept: { value: "不知道 c2/c3 发生的事", from: "继承切口 c1 之前" },
    other: { value: "不知道 c2/c3 发生的事", from: "继承切口 c1 之前" },
  },
];

export function r1Value(field: ForkField, type: ForkType, carry: ReadonlySet<string>): FieldValue {
  if (type !== "rollback") return field.other;
  return field.carry && carry.has(field.carry) && field.carried ? field.carried : field.kept;
}

export const definition = (type: ForkType, carry: ReadonlySet<string>) =>
  type === "rollback"
    ? `父线 main → 新线 r1（类型 rollback），切口 cut = c1（第 8 章早），触发处 trigger = c4（第 8 章末发动回溯），回溯者 who = 星瑕，带过去 carry = [${CARRY.filter((c) => carry.has(c.id)).map((c) => c.label).join(", ")}]`
    : `父线 main → 新线 r1（类型 ${type}），切口 cut = c1（第 8 章早）；只有 rollback 有触发处、往回时长与 carry`;

export const SPLIT = {
  rule: "第 8 章第 1–29 段讲 main，第 30 段起讲 r1",
  positions: [
    { id: "start", label: "第 8 章开头", line: "main" },
    { id: "end", label: "第 8 章末尾", line: "r1" },
  ],
} as const;

const cell = (v: FieldValue) => `${v.value}（${v.from}）`;

export function worldlineFacts(): string[] {
  const all = new Set(CARRY.map((c) => c.id));
  return [
    definition("rollback", all),
    ...FIELDS.map((f) => `| ${f.label} | ${f.main} | ${cell(r1Value(f, "rollback", all))} | ${cell(r1Value(f, "rollback", new Set()))} | ${cell(f.other)} |`),
    `${SPLIT.rule}：${SPLIT.positions.map((p) => `${p.label}落在 ${p.line}`).join("，")}`,
  ];
}
