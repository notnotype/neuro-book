/**
 * G7“时间约束”小组件的计算：五件事的时间说法交给真实的 nb-time（与世界引擎同一份求解），算出每件事的范围与依据。
 * 网页与 tests/widget-equivalence.test.ts 调同一个 solveTimeDemo，等价块里的范围必须与引擎算出的一字不差。
 *
 * 示例历法“王历”：一天 48 小时，四个月各 90 天，每 3 年霜月多 1 天；清晨是 8 时到 14 时。
 */
import {
  assembleNetwork,
  compileCalendar,
  DEFAULT_FUZZY,
  formatTick,
  lowerStatement,
  solveNetwork,
  type Calendar,
  type FuzzyTable,
  type Statement,
} from "@notnotype/nb-time";

export const WANGLI: Calendar = {
  version: 1,
  unit: "hour",
  hoursPerDay: 48,
  minutesPerHour: 60,
  months: [
    { id: "spring", name: "春月", days: 90 },
    { id: "summer", name: "夏月", days: 90 },
    { id: "autumn", name: "秋月", days: 90 },
    { id: "frost", name: "霜月", days: 90 },
  ],
  leap: [{ every: 3, months: { frost: 91 } }],
  eras: [{ id: "wang", name: "王历", start: 1 }],
  periods: [{ id: "dawn", name: "清晨", from: 8, to: 14 }],
};
export const CALENDAR_NOTE = "王历：一天 48 小时，四个月（春月、夏月、秋月、霜月）各 90 天，每 3 年霜月多 1 天";

const author = { kind: "author" } as const;

export interface DemoEvent {
  id: string;
  name: string;
  /** 记下的时间说法，给读者看的写法 */
  said: string;
  statements: Statement[];
  /** 第几组互不相连的事 */
  group: 1 | 2;
}

export const EVENTS: readonly DemoEvent[] = [
  { id: "A", name: "城门失火", group: 1, said: "date：王历 612 年霜月 5 日清晨", statements: [{ kind: "date", era: "wang", year: 612, month: "frost", day: 5, period: "dawn", basis: author }] },
  { id: "B", name: "收到密信", group: 1, said: "after：A 之后「几天」", statements: [{ kind: "after", of: "A", gap: { word: "几天" }, basis: author }] },
  { id: "C", name: "启程南下", group: 1, said: "after：B 之后 2 天", statements: [{ kind: "after", of: "B", gap: { min: 2, max: 2, unit: "day" }, basis: author }] },
  {
    id: "X",
    name: "星瑕出生",
    group: 2,
    said: "birth + date：王历 597 年春月 1 日",
    statements: [{ kind: "birth", who: "xingxia", basis: author }, { kind: "date", era: "wang", year: 597, month: "spring", day: 1, basis: author }],
  },
  { id: "Y", name: "十五岁那年进城", group: 2, said: "age：星瑕 15 岁", statements: [{ kind: "age", who: "xingxia", years: { min: 15, max: 15 }, basis: author }] },
];

/** 制造矛盾时加在 C 上的一句 */
export const CONFLICT_SAID = "before：C 在 A 之前";
const CONFLICT: Statement = { kind: "before", of: "A", basis: author };

/** 「几天」可以拖动的范围；默认按内置词表 2–9 天 */
export const FEW_DEFAULT = { min: DEFAULT_FUZZY.words["几天"].min ?? 2, max: DEFAULT_FUZZY.words["几天"].max ?? 9 };

export interface EventResult {
  id: string;
  name: string;
  said: string;
  group: 1 | 2;
  state: "ok" | "conflict";
  range: string;
  /** 依据：算出最早时刻用到的说法 */
  basis: string[];
}

export function solveTimeDemo(options: { conflict: boolean; few: { min: number; max: number } }): EventResult[] {
  const compiled = compileCalendar(WANGLI);
  const fuzzy: FuzzyTable = { ...DEFAULT_FUZZY, words: { ...DEFAULT_FUZZY.words, 几天: { ...options.few, unit: "day" } } };
  const said = new Map<string, string>();
  const events = EVENTS.map((e) => {
    const statements = options.conflict && e.id === "C" ? [...e.statements, CONFLICT] : e.statements;
    return {
      id: e.id,
      statements: statements.map((s, i) => {
        const ref = `${e.id}${i}`;
        said.set(ref, i < e.statements.length ? `${e.id} ${e.said}` : `C ${CONFLICT_SAID}`);
        return { ref, lowered: lowerStatement(s, compiled, fuzzy) };
      }),
    };
  });
  const assembled = assembleNetwork({ events, exists: () => true, bodyOf: (id) => id });
  const network = solveNetwork({ events: assembled.events, constraints: assembled.constraints });
  return EVENTS.map((e) => {
    const range = network.range(e.id);
    if (range.state !== "ok") return { id: e.id, name: e.name, said: e.said, group: e.group, state: "conflict", range: "不可确定（卷入冲突环 time-conflict）", basis: [] };
    const lo = formatTick(compiled, range.lo, "day");
    const hi = formatTick(compiled, range.hi, "day");
    return {
      id: e.id,
      name: e.name,
      said: e.said,
      group: e.group,
      state: "ok",
      range: lo === hi ? lo : `${lo}～${hi}`,
      basis: [...new Set(range.earliest.refs.map((ref) => said.get(ref) ?? ref))],
    };
  });
}

export function timeFacts(): string[] {
  const facts = [CALENDAR_NOTE];
  const cases = [
    { title: "正常算出", conflict: false, few: FEW_DEFAULT },
    { title: "加入矛盾「C 在 A 之前」后", conflict: true, few: FEW_DEFAULT },
    { title: "把「几天」改成 2–4 天后", conflict: false, few: { min: 2, max: 4 } },
  ];
  for (const c of cases) {
    facts.push(c.title);
    for (const r of solveTimeDemo(c)) facts.push(`| ${r.id} · ${r.name} | ${r.said} | ${r.range} |`);
  }
  for (const r of solveTimeDemo(cases[0])) facts.push(`${r.id} 的依据：${r.basis.join("；")}`);
  return facts;
}
