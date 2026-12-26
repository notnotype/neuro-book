/**
 * 作者界面的时间读取（docs/specs/canon/time.md 输出 21 到 24）：整条线的时间、改一拍的说法会怎样、打架的几条各改成多少解得开、
 * 换一份历法会怎样。全部只读：预览在临时换上的说法或设置上重新组网，不碰世界。
 *
 * 待处理项里只有说法的键；这里另给每条键对应的变更、标题与说法本身，界面不必自己解析键。
 */

import {ageAt, dayOneProblem, formatRange, formatSpan, GREGORIAN, repairStatement, resolveFuzzy, validateCalendar, validateStatements, type AgeAnswer, type Calendar, type CalendarProblem, type DayOne, type FuzzyProblem, type RangeBasis, type Statement, type StatementRepair} from "@notnotype/nb-time";

import {compareRanks, changeRank} from "../core/position";
import type {StoryChange} from "../core/schema";
import {isMember} from "../engine/events";
import type {Mode} from "../engine/types";
import type {World} from "../world/world";
import {compiledOf, DEFAULT_TIME, keyedStatements, type TimeSettings} from "./network";
import {describe} from "./queries";
import {ROLLBACK_POINT} from "./rollback";
import {timeItemChanges, timeItemKey, timeState, type TimePendingItem, type TimeState} from "./state";

/** 待处理项里的一条说法：所在的变更、它的标题与说法。 */
export interface StatementInfo {
    readonly change: string;
    readonly title: string;
    readonly statement: Statement;
}

/** 几项时间的待处理，与它们提到的说法。回溯分叉给的约束没有对应的说法，不在 `statements` 里。 */
export interface TimeProblems {
    readonly items: readonly TimePendingItem[];
    readonly statements: Readonly<Record<string, StatementInfo>>;
}

/** 一件事起点或终点的时间；无穷的一端写 null（经远程链路时 JSON 没有无穷）。 */
export type TimelineBound =
    | {readonly state: "unconstrained"}
    | {readonly state: "conflict"; readonly statements: readonly string[]}
    | {readonly state: "ok"; readonly anchored: boolean; readonly relativeTo?: string; readonly lo: number | null; readonly hi: number | null; readonly text: string; readonly days?: {readonly first: number; readonly last: number | null; readonly text: string}; readonly basis: {readonly earliest: RangeBasis; readonly latest: RangeBasis}};

export interface TimelineRow {
    readonly change: string;
    /** 有先后键（进了网络）；没有的排在最后，`start` 一律 `unconstrained`。 */
    readonly placed: boolean;
    readonly start: TimelineBound;
    /** 只在写了持续（终点与起点不同）时给。 */
    readonly end?: TimelineBound;
    /** 请求里点名的人在这件事发生时几岁，键是条目 id；没有出生事件的是 `unknown`，几件出生事件的是 `ambiguous`。 */
    readonly ages?: Readonly<Record<string, AgeAnswer | {readonly kind: "ambiguous"}>>;
    /** 涉及这一拍的待处理的键（`TimeProblems.items` 里的下标）。 */
    readonly problems?: readonly number[];
}

function bound(state: TimeState, settings: TimeSettings, change: string, edge: "start" | "end"): TimelineBound {
    const compiled = compiledOf(settings.calendar);
    const range = state.built.network.range(change, edge);
    const written = describe(settings, state.built.network, range) as {readonly statements?: readonly string[]; readonly text?: string; readonly days?: {readonly first: number; readonly last: number | null; readonly text: string}};
    if (range.state === "unconstrained") return {state: "unconstrained"};
    if (range.state === "conflict") return {state: "conflict", statements: written.statements ?? []};
    const finite = (value: number) => (Number.isFinite(value) ? value : null);
    return {
        state: "ok",
        anchored: range.anchored,
        ...(range.relativeTo === undefined ? {} : {relativeTo: range.relativeTo}),
        lo: finite(range.lo),
        hi: finite(range.hi),
        text: range.anchored ? formatRange(compiled, range.lo, range.hi).text : `${formatSpan(compiled, range.lo)} 到 ${formatSpan(compiled, range.hi)}`,
        ...(written.days === undefined ? {} : {days: written.days}),
        basis: {earliest: range.earliest, latest: range.latest},
    };
}

/** 说法的键到说法：键以变更的 id 开头。 */
function statementsOf(changes: ReadonlyMap<string, StoryChange>, keys: Iterable<string>): Record<string, StatementInfo> {
    const found: Record<string, StatementInfo> = {};
    for (const key of keys) {
        const change = changes.get(key.slice(0, key.indexOf("|")));
        const keyed = change === undefined ? undefined : keyedStatements(change).find((item) => item.key === key);
        if (change !== undefined && keyed !== undefined) found[key] = {change: change.id, title: change.text, statement: keyed.statement};
    }
    return found;
}

/** 待处理项提到的全部说法；对不上的那一种没有说法的键，由调用方看两件事自己的说法。 */
function withStatements(items: readonly TimePendingItem[], changes: ReadonlyMap<string, StoryChange>): TimeProblems {
    return {items, statements: statementsOf(changes, new Set(items.flatMap((item) => (item.kind === "time-conflict" ? item.statements : item.kind === "time-invalid" ? [item.statement] : []))))};
}

const settingsOf = (world: World): TimeSettings => world.options.time ?? DEFAULT_TIME;

/**
 * 整条线的时间：这条线视图里、这个模式的每一拍（叙述与分叉记录不算），按先后排，没有先后的在后。`who` 点名要算年龄的人。
 */
export function timelineRows(world: World, line: string, mode: Mode, who: readonly string[]): {readonly rows: () => readonly TimelineRow[]; readonly changes: readonly string[]; readonly row: (change: string) => TimelineRow; readonly problems: TimeProblems} {
    const settings = settingsOf(world);
    const state = world.time(mode, line);
    const {records} = world.line(line)!;
    const network = state.built.network;
    // 带过去的合成事件（worldlines 的 `carry`）只在这条线的引擎里，世界的变更表里没有它。
    const listed = [...records.changes.values()].filter((change) => world.data.changes.has(change.id) && isMember(change, mode) && change.nature !== "narration" && change.nature !== "fork");
    const placed = listed.filter((change) => change.at !== undefined).sort((a, b) => compareRanks(changeRank(a.id, a.at!), changeRank(b.id, b.at!)));
    const loose = listed.filter((change) => change.at === undefined).sort((a, b) => (a.id < b.id ? -1 : 1));
    const byChange = new Map<string, number[]>();
    for (const [index, item] of state.items.entries()) for (const change of new Set(timeItemChanges(item))) byChange.set(change, [...(byChange.get(change) ?? []), index]);
    const bodyOf = (entry: string) => world.data.entries.get(entry)?.sameAs ?? entry;
    const people = who.filter((id) => world.data.entries.has(id));
    const row = (id: string): TimelineRow => {
        const change = records.changes.get(id)!;
        const problems = byChange.get(id);
        const start = change.at === undefined ? {state: "unconstrained" as const} : bound(state, settings, id, "start");
        const lasts = change.at !== undefined && (change.when ?? []).some((statement) => statement.kind === "lasts");
        const ages = Object.fromEntries(people.map((person) => {
            const births = state.built.assembled.births.get(bodyOf(person)) ?? [];
            if (births.length > 1) return [person, {kind: "ambiguous" as const}];
            const own = (change.when ?? []).flatMap((statement) => (statement.kind === "age" && bodyOf(statement.who) === bodyOf(person) ? [statement.years] : []));
            return [person, network.component(id) === undefined ? {kind: "unknown" as const} : ageAt(network, compiledOf(settings.calendar), id, own, births)];
        }));
        return {change: id, placed: change.at !== undefined, start, ...(lasts ? {end: bound(state, settings, id, "end")} : {}), ...(people.length === 0 ? {} : {ages: ages as TimelineRow["ages"] & {}}), ...(problems === undefined ? {} : {problems})};
    };
    const changes = [...placed, ...loose].map((change) => change.id);
    return {rows: () => changes.map(row), changes, row, problems: withStatements(state.items, world.data.changes)};
}

/** 一条线换上另一份变更表后的时间状态；父线也用同一份，回溯到的那一刻随之重算。 */
function stateWith(world: World, line: string, mode: Mode, replaced: StoryChange): TimeState {
    const view = world.line(line)!;
    const swap = (changes: ReadonlyMap<string, StoryChange>) => (changes.has(replaced.id) ? new Map(changes).set(replaced.id, replaced) : changes);
    const changes = swap(view.records.changes);
    const rollback = world.rollbackOf(line, (parent) => stateWith(world, parent, mode, replaced));
    // 身份用新的变更表：预览的状态只在这次调用里用，不进世界的缓存。
    return timeState({}, {changes, entries: world.data.entries, known: swap(world.data.changes)}, settingsOf(world), mode, rollback);
}

export type PreviewWhen =
    | {readonly ok: false; readonly problems: readonly {readonly index: number; readonly code: "invalid-time"; readonly message: string}[]}
    | {readonly ok: true; readonly start: TimelineBound; readonly end?: TimelineBound; readonly added: TimeProblems; readonly removed: TimeProblems; readonly remaining: TimeProblems};

/**
 * 某一拍的说法换成 `when` 会怎样：它的范围，多出来、消失与仍然涉及它的待处理。换过文字的说法键也变了，仍在打架时新旧两项各在
 * `added`、`removed` 里，调用方看 `remaining` 判断还有没有问题。
 */
export function previewWhen(world: World, line: string, mode: Mode, id: string, when: readonly Statement[]): PreviewWhen | "not-found" {
    const change = world.line(line)!.records.changes.get(id);
    if (change === undefined) return "not-found";
    const settings = settingsOf(world);
    const problems = validateStatements(when, settings.calendar, id).map((problem) => ({...problem}));
    for (const [index, statement] of when.entries()) {
        if ((statement.kind === "after" || statement.kind === "before") && !world.data.changes.has(statement.of)) problems.push({index, code: "invalid-time", message: "of names a change that does not exist"});
        if ((statement.kind === "age" || statement.kind === "birth") && !world.data.entries.has(statement.who)) problems.push({index, code: "invalid-time", message: "who names an entry that does not exist"});
    }
    if (problems.length > 0) return {ok: false, problems};
    const replaced: StoryChange = {...change, when: when as NonNullable<StoryChange["when"]>};
    const before = world.time(mode, line);
    const after = stateWith(world, line, mode, replaced);
    const changes = new Map(world.data.changes).set(id, replaced);
    const [was, now] = [new Set(before.items.map(timeItemKey)), new Set(after.items.map(timeItemKey))];
    const inNetwork = after.built.network.component(id) !== undefined;
    return {
        ok: true,
        start: inNetwork ? bound(after, settings, id, "start") : {state: "unconstrained"},
        ...(inNetwork && when.some((statement) => statement.kind === "lasts") ? {end: bound(after, settings, id, "end")} : {}),
        added: withStatements(after.items.filter((item) => !was.has(timeItemKey(item))), changes),
        removed: withStatements(before.items.filter((item) => !now.has(timeItemKey(item))), world.data.changes),
        remaining: withStatements(after.items.filter((item) => timeItemChanges(item).includes(id)), changes),
    };
}

/** 对账的一行：一条说法，与别的都不动时它改成多少解得开。 */
export interface TimeRepairRow extends StatementInfo {
    readonly key: string;
    /** 日期的范围另写成文字；无穷的一端为 null。 */
    readonly repair: Exclude<StatementRepair, {readonly kind: "date"}> | {readonly kind: "date"; readonly lo: number | null; readonly hi: number | null; readonly text: string};
}

/** 几条说法（一项打架里的全部，或对不上时两件事自己的）逐条试算；键不在这条线的网络里的跳过。 */
export function timeRepairs(world: World, line: string, mode: Mode, keys: readonly string[]): TimeRepairRow[] {
    const settings = settingsOf(world);
    const compiled = compiledOf(settings.calendar);
    const {built} = world.time(mode, line);
    const input = {events: built.constraints.some((constraint) => (constraint.from.kind === "event" && constraint.from.id === ROLLBACK_POINT) || (constraint.to.kind === "event" && constraint.to.id === ROLLBACK_POINT)) ? [...built.assembled.events, ROLLBACK_POINT] : built.assembled.events, constraints: built.constraints, virtual: [ROLLBACK_POINT]};
    const known = statementsOf(world.data.changes, keys);
    return Object.entries(known).map(([key, info]) => {
        const repair = repairStatement(input, key, info.statement, compiled, settings.fuzzy);
        if (repair.kind !== "date") return {key, ...info, repair};
        return {key, ...info, repair: {kind: "date", lo: Number.isFinite(repair.lo) ? repair.lo : null, hi: Number.isFinite(repair.hi) ? repair.hi : null, text: formatRange(compiled, repair.lo, repair.hi).text}};
    });
}

/** 时间的三项设置，按作品设置里的写法（还没校验）；没给的按缺省。 */
export interface RawTime {
    readonly calendar?: unknown;
    readonly fuzzy?: unknown;
    readonly dayOne?: unknown;
}

export type TimeSettingProblem = {readonly setting: "calendar" | "fuzzy" | "dayOne"} & (CalendarProblem | FuzzyProblem);

/** 三项一起校验：历法不合法时另两项没有依据，只报历法。 */
export function checkTime(raw: RawTime): {readonly settings: TimeSettings; readonly problems: readonly []} | {readonly problems: readonly TimeSettingProblem[]} {
    const checked = raw.calendar === undefined || raw.calendar === null ? {ok: true as const, calendar: GREGORIAN} : validateCalendar(raw.calendar);
    if (!checked.ok) return {problems: checked.problems.map((problem) => ({setting: "calendar", ...problem}))};
    const calendar: Calendar = checked.calendar;
    const fuzzy = resolveFuzzy(raw.fuzzy, calendar);
    const day = raw.dayOne === undefined || raw.dayOne === null ? null : dayOneProblem(compiledOf(calendar), raw.dayOne);
    const problems: TimeSettingProblem[] = [...(day === null ? [] : [{setting: "dayOne" as const, ...day}]), ...fuzzy.problems.map((problem) => ({setting: "fuzzy" as const, ...problem}))];
    if (problems.length > 0) return {problems};
    return {settings: {calendar, fuzzy: fuzzy.table, ...(raw.dayOne === undefined || raw.dayOne === null ? {} : {dayOne: raw.dayOne as DayOne})}, problems: []};
}

export type PreviewTime =
    | {readonly ok: false; readonly problems: readonly TimeSettingProblem[]}
    | {readonly ok: true; readonly lines: readonly {readonly line: string; readonly added: TimeProblems; readonly removed: TimeProblems}[]};

/** 换上这份历法、词表与第 1 天，各条线会多出、消失哪些待处理；没有变化的线不列。 */
export function previewTime(world: World, mode: Mode, raw: RawTime, lines: readonly string[]): PreviewTime {
    const checked = checkTime(raw);
    if (!("settings" in checked)) return {ok: false, problems: checked.problems};
    const after = world.withOptions({...world.options, time: checked.settings});
    const found = lines.flatMap((line) => {
        const [was, now] = [world.time(mode, line).items, after.time(mode, line).items];
        const [wasKeys, nowKeys] = [new Set(was.map(timeItemKey)), new Set(now.map(timeItemKey))];
        const added = now.filter((item) => !wasKeys.has(timeItemKey(item)));
        const removed = was.filter((item) => !nowKeys.has(timeItemKey(item)));
        return added.length === 0 && removed.length === 0 ? [] : [{line, added: withStatements(added, world.data.changes), removed: withStatements(removed, world.data.changes)}];
    });
    return {ok: true, lines: found};
}
