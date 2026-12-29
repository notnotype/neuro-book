/**
 * 时间轴各场景的样本：拍与《雾港》其余场景同一份（`beat-sample.ts`），这里补上世界服务按整条线算的那几样。日期的起止用 nb-time 算；
 * 打架、改法与预览是照世界服务的形状写死的一份，真实的计算在 nb-canon 的测试里。
 */
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {PreviewWhen, StoryChange, TimelineBound, TimelineRow, TimePendingItem, TimeProblems, TimeRepairRow, WriteRequest} from "@notnotype/nb-canon/schema";
import {compileCalendar, dateRange, DEFAULT_FUZZY, formatRange, GREGORIAN} from "@notnotype/nb-time";
import type {Statement} from "@notnotype/nb-time";

import type {PlotAuthorClient} from "../author";
import {REWIND_LINE, sampleClient} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";

/** 并行分支世界线（供编辑分支场景实测“怎么收尾”与收束回母线）。 */
export const BRANCH_LINE = "line-branch";

const compiled = compileCalendar(GREGORIAN);
const BY = {kind: "author"} as const;
const JUST = {refs: [], total: 0} as const;
/** 阿芜生在 1916 年 3 月；别的人没写出生，问年龄时答不知道。 */
const WU_BORN = 1916;

const EXTRA_CHANGES: readonly StoryChange[] = [
    {
        id: "b-tide",
        at: "aF",
        text: "旧钟楼午夜大潮倒灌",
        told: [],
        involves: [],
        patches: [],
        status: "active",
        by: BY,
        marks: [],
        cast: [{who: "shen", role: "present"}],
        when: [{kind: "date", year: 1934, month: "m11", day: 18, basis: BY}],
        causedBy: [{change: "b-date"}],
    },
    {
        id: "b-vault",
        at: "aG",
        text: "阁楼暗格露出十二年前的潮汐底册",
        told: [],
        involves: [],
        patches: [],
        status: "active",
        by: BY,
        marks: [],
        cast: [{who: "shen", role: "present"}, {who: "wu", role: "present"}],
        when: [{kind: "date", year: 1934, month: "m11", day: 20, basis: BY}],
        causedBy: [{change: "b-tide"}],
    },
    {
        id: "b-branch-1",
        line: BRANCH_LINE,
        at: "a8B",
        text: "陆停在渡口截下那只湿皮箱",
        told: [{id: "b-branch-1-t1", source: "outline", chapter: "c3", order: 6, marks: []}],
        involves: [],
        patches: [],
        status: "active",
        by: BY,
        marks: [],
        cast: [{who: "lu", role: "present"}],
        when: [{kind: "date", year: 1934, month: "m11", day: 5, basis: BY}],
        causedBy: [{change: "b-chart"}],
    },
    {
        id: "b-branch-merge",
        line: BRANCH_LINE,
        at: "a9B",
        text: "雾散时两人在旧钟楼重逢",
        told: [{id: "b-branch-merge-t1", source: "outline", chapter: "c4", order: 4, marks: []}],
        involves: [],
        patches: [],
        status: "active",
        by: BY,
        marks: [],
        cast: [{who: "shen", role: "present"}, {who: "lu", role: "present"}],
        when: [{kind: "date", year: 1934, month: "m11", day: 7, basis: BY}],
        causedBy: [{change: "b-branch-1"}],
    },
];

/** 时间轴比别的场景多要几种写法：持续、只有原话、相对、打架、历法里没有的日子。 */
const WHEN: Readonly<Record<string, readonly Statement[]>> = {
    "b-fire": [{kind: "date", year: 1934, month: "m11", day: 6, basis: BY}, {kind: "lasts", lasts: {min: 1, max: 3, unit: "day"}, quote: "火烧了两三天", basis: BY}],
    "b-pass": [{kind: "quote", quote: "退潮以后的那个早上", basis: BY}],
    "b-ledger": [{kind: "date", year: 1934, month: "m11", day: 31, quote: "十一月的最后一天", basis: BY}],
    "b-meet": [{kind: "date", year: 1934, month: "m11", day: 11, basis: BY}],
    "b-confess": [{kind: "after", of: "b-meet", gap: {min: 10, max: 10, unit: "day"}, quote: "又过了十天", basis: BY}, {kind: "date", year: 1934, month: "m11", day: 15, basis: BY}],
};
const yearOf = (tick: number): number => compiled.dayParts(Math.floor(tick / compiled.ticksPerDay)).year;
const statementsOf = (change: StoryChange): readonly Statement[] => WHEN[change.id] ?? ((change.when ?? []) as readonly Statement[]);
const GAP = "b-confess|gap";
const DATE = "b-confess|date";
const MEET = "b-meet|date";
const INVALID = "b-ledger|date";

function boundOf(statements: readonly Statement[], id: string): TimelineBound {
    if (id === "b-meet" || id === "b-confess") return {state: "conflict", statements: [GAP, DATE, MEET]};
    const date = statements.find((statement) => statement.kind === "date");
    const range = date === undefined ? null : dateRange(compiled, date, date.approx === true ? DEFAULT_FUZZY.approx : undefined);
    return range === null || "invalid" in range ? {state: "unconstrained"} : {state: "ok", anchored: true, lo: range.lo, hi: range.hi, text: formatRange(compiled, range.lo, range.hi).text, basis: {earliest: JUST, latest: JUST}};
}

function timelineOf(changes: readonly StoryChange[], line: string, who: readonly string[]): {readonly rows: readonly TimelineRow[]; readonly problems: TimeProblems} {
    const sharedFromMain = line === REWIND_LINE || line === BRANCH_LINE;
    const seen = changes.filter((change) => change.certainty !== "idea" && ((change.line ?? MAIN_LINE) === line || (sharedFromMain && (change.line ?? MAIN_LINE) === MAIN_LINE && change.at !== undefined && change.at <= "a7")));
    const text = (id: string): string => changes.find((change) => change.id === id)?.text ?? id;
    const info = (key: string, change: string, index: number) => [key, {change, title: text(change), statement: WHEN[change]![index]!}] as const;
    const items: readonly TimePendingItem[] = line !== MAIN_LINE || seen.length === 0 ? [] : [
        {kind: "time-conflict", statements: [GAP, DATE, MEET], changes: ["b-meet", "b-confess"]},
        {kind: "time-invalid", change: "b-ledger", statement: INVALID, reason: "day-out-of-range"},
    ];
    const rows = seen.map((change): TimelineRow => {
        const start = boundOf(statementsOf(change), change.id);
        return {
            change: change.id,
            placed: change.at !== undefined,
            start,
            ...(change.id === "b-fire" && start.state === "ok" ? {end: {...start, lo: start.lo! + compiled.ticksPerDay, hi: start.hi! + 3 * compiled.ticksPerDay}} : {}),
            ...(who.length === 0 || start.state !== "ok" ? {} : {ages: Object.fromEntries(who.map((id) => [id, id === "wu" ? {kind: "years" as const, min: yearOf(start.lo!) - WU_BORN, max: yearOf(start.hi!) - WU_BORN} : {kind: "unknown" as const}]))}),
        };
    });
    return {rows, problems: {items, statements: items.length === 0 ? {} : Object.fromEntries([info(GAP, "b-confess", 0), info(DATE, "b-confess", 1), info(MEET, "b-meet", 0), info(INVALID, "b-ledger", 0)])}};
}

const REPAIRS = (changes: readonly StoryChange[]): readonly TimeRepairRow[] => {
    const title = (id: string): string => changes.find((change) => change.id === id)?.text ?? id;
    const day = (n: number) => dateRange(compiled, {year: 1934, month: "m11", day: n}) as {readonly lo: number; readonly hi: number};
    const dated = (n: number) => ({kind: "date" as const, ...day(n), text: formatRange(compiled, day(n).lo, day(n).hi).text});
    return [
        {key: GAP, change: "b-confess", title: title("b-confess"), statement: WHEN["b-confess"]![0]!, repair: {kind: "gap", min: 4, max: 4, unit: "day"}} as unknown as TimeRepairRow,
        {key: DATE, change: "b-confess", title: title("b-confess"), statement: WHEN["b-confess"]![1]!, repair: dated(21)},
        {key: MEET, change: "b-meet", title: title("b-meet"), statement: WHEN["b-meet"]![0]!, repair: dated(5)},
    ];
};

export function timelineClient(kind: BeatSampleKind): PlotAuthorClient {
    return sampleClient(kind, (baseChanges, stamp) => {
        const changes = kind === "empty" ? [] : [...baseChanges, ...EXTRA_CHANGES];
        return {
            lines: () => ({
                ...stamp,
                lines: kind === "empty" ? [] : [
                    {
                        id: REWIND_LINE,
                        name: "重来的那一晚",
                        parent: MAIN_LINE,
                        fork: "fork-rewind",
                        type: "rollback",
                        cut: "b-chart",
                        trigger: "b-name",
                        who: "shen",
                        back: {min: 2, max: 2, unit: "day"},
                        carry: [{entry: "shen", path: "nbook.plot.memory"}, {entry: "shen", path: "nbook.plot.ledger"}],
                        exists: true,
                        unbuildable: null,
                        built: true,
                        resident: false,
                    },
                    {
                        id: BRANCH_LINE,
                        name: "码头另择他途",
                        parent: MAIN_LINE,
                        fork: "fork-branch",
                        type: "branch",
                        cut: "b-chart",
                        end: "return",
                        endAt: "b-branch-merge",
                        exists: true,
                        unbuildable: null,
                        built: true,
                        resident: false,
                    },
                ],
            }),
            changes: () => ({...stamp, items: changes.map((change) => ({change: {...change, ...(WHEN[change.id] === undefined ? {} : {when: WHEN[change.id]})}, written: change.told.some((telling) => telling.source === "chapter")}))}),
            timeline: (input) => {
                const {rows, problems} = timelineOf(changes, String(input.line), (input.who ?? []) as readonly string[]);
                return {...stamp, line: input.line, items: rows, total: rows.length, problems};
            },
            timeRepairs: () => ({...stamp, items: REPAIRS(changes)}),
            previewWhen: (input): PreviewWhen & typeof stamp => {
                const none: TimeProblems = {items: [], statements: {}};
                return {...stamp, ok: true, start: boundOf(input.when as readonly Statement[], "preview"), added: none, removed: none, remaining: none};
            },
            preview: (input) => {
                const request = input.request as WriteRequest | undefined;
                const forkPut = (request?.puts ?? []).find((put) => put.ref.kind === "change" && put.after !== null && (put.after as {nature?: string}).nature === "fork");
                const fork = (forkPut?.after as {fork?: {line?: string; parent?: string; cut?: string; trigger?: string; type?: string}} | undefined)?.fork;
                const parent = fork?.parent ?? MAIN_LINE;
                const cut = changes.find((item) => item.id === fork?.cut && (item.line ?? MAIN_LINE) === parent && item.at !== undefined);
                const tmpLine = fork?.line ?? "tmp:line";
                const untold = cut === undefined
                    ? []
                    : changes
                        .filter((item) => (item.line ?? MAIN_LINE) === parent && item.at !== undefined && item.at > cut.at! && item.nature !== "fork" && item.certainty !== "idea" && !item.told.some((telling) => telling.chapter !== undefined))
                        .sort((a, b) => (a.at! < b.at! ? -1 : 1))
                        .map((item) => item.id);
                return {
                    ...stamp,
                    revision: {id: "rev-lab-preview", version: stamp.version + 1, by: BY, what: "edit", title: request?.title ?? "预览分叉", at: 0, ops: []},
                    ids: {[tmpLine]: "line-preview"},
                    blast: {
                        outOfBounds: [],
                        sharedPast: [],
                        unreachable: [],
                        untold: [{line: "line-preview", changes: untold}],
                        chapters: [],
                    },
                };
            },
        };
    });
}
