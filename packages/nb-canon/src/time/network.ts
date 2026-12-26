/**
 * 内核的时间层（docs/specs/canon/time.md）：从世界的数据取事件与说法，交给 nb-time 组网与求解。
 *
 * 事件集按模式（输出 1）：这条线视图里、这个模式的成员（model.md 输出 40）中有先后、不是叙述的变更；没有先后键的不进网络。
 * 事件按全书键排（对不上与没有锚的分量的原点要用）。
 */

import {assembleNetwork, compileCalendar, DEFAULT_FUZZY, GREGORIAN, lowerStatement, solveNetwork, type AssembledNetwork, type Calendar, type CompiledCalendar, type DayOne, type FuzzyTable, type Lowered, type NetworkConstraint, type Statement, type TimeNetwork} from "@notnotype/nb-time";

import {changeRank, compareRanks} from "../core/position";
import type {Entry, StoryChange} from "../core/schema";
import {canonicalJson} from "../core/stable-json";
import {isMember} from "../engine/events";
import {changeLine} from "../lines/table";
import {rollbackConstraints, ROLLBACK_POINT, type RollbackMismatch, type RollbackSpec} from "./rollback";

/** 时间的设置：生效的历法、词表与第 1 天（宿主从作品设置给，见 WorldOptions.time；输出 20 的第 1 天不合历法时没有它）。 */
export interface TimeSettings {
    readonly calendar: Calendar;
    readonly fuzzy: FuzzyTable;
    readonly dayOne?: DayOne;
    /** 生效的历法从哪来（输出 13、16）：作品设置、最近一次合法的、内置公历；没给按 `builtin`。 */
    readonly source?: CalendarSource;
}
export type CalendarSource = "settings" | "previous" | "builtin";

export const DEFAULT_TIME: TimeSettings = {calendar: GREGORIAN, fuzzy: DEFAULT_FUZZY};

const compiledCalendars = new WeakMap<Calendar, CompiledCalendar>();
/** 编译好的历法，按历法对象缓存（历法换了就是新对象）。 */
export function compiledOf(calendar: Calendar): CompiledCalendar {
    let compiled = compiledCalendars.get(calendar);
    if (compiled === undefined) {
        compiled = compileCalendar(calendar);
        compiledCalendars.set(calendar, compiled);
    }
    return compiled;
}

interface KeyedStatement {
    /** 说法的键（待处理项与依据里用）。 */
    readonly key: string;
    /** 说法的规范 JSON（降约束的缓存键）。 */
    readonly json: string;
    readonly statement: Statement;
}

const keyedCache = new WeakMap<StoryChange, readonly KeyedStatement[]>();
/**
 * 一条变更的全部说法与它们的键：所在的变更与说法的规范 JSON，不按它在列表里的下标（输出 14）。同一变更里写了几条完全相同的说法
 * 时，从第二条起带出现的序号（`#1`、`#2`）：插进别的说法不扰动它们，删掉一条重复的也只少一个键。
 *
 * 按变更对象缓存：世界里的变更写入时就冻结了（world.ts），没改的变更跨版本是同一个对象，每次发布只给改了的变更算规范 JSON
 * （七千条说法每次全算要三十毫秒左右）。
 */
export function keyedStatements(change: StoryChange): readonly KeyedStatement[] {
    const cached = keyedCache.get(change);
    if (cached !== undefined) return cached;
    const seen = new Map<string, number>();
    const keyed = ((change.when ?? []) as Statement[]).map((statement) => {
        const json = canonicalJson(statement);
        const occurrence = seen.get(json) ?? 0;
        seen.set(json, occurrence + 1);
        return {key: `${change.id}|${json}${occurrence === 0 ? "" : `#${String(occurrence)}`}`, json, statement};
    });
    keyedCache.set(change, keyed);
    return keyed;
}

const loweredCache = new WeakMap<TimeSettings, Map<string, Lowered>>();
/** 降成约束只看说法、历法与词表：按（设置对象、说法的规范 JSON）缓存，别的变更变了不会用到旧结果。 */
function lowered(settings: TimeSettings, {json, statement}: KeyedStatement): Lowered {
    let cache = loweredCache.get(settings);
    if (cache === undefined) {
        cache = new Map();
        loweredCache.set(settings, cache);
    }
    let result = cache.get(json);
    if (result === undefined) {
        result = lowerStatement(statement, compiledOf(settings.calendar), settings.fuzzy);
        cache.set(json, result);
    }
    return result;
}

export interface TimeInput {
    readonly changes: ReadonlyMap<string, StoryChange>;
    /** 全世界的变更（缺省同 `changes`）：`of` 指到不在这份网络里、但还存在的变更时不进网络、不报，真的不存在才算 `target-missing`（输出 17）。 */
    readonly known?: ReadonlyMap<string, StoryChange>;
    readonly entries: ReadonlyMap<string, Entry>;
}

export interface BuiltNetwork {
    readonly assembled: AssembledNetwork;
    readonly network: TimeNetwork;
    /** 求解用的全部约束：`assembled` 里的，加回溯到的那一刻的（输出 6）。试算改一条说法时在它上面重新求解。 */
    readonly constraints: readonly NetworkConstraint[];
}

/**
 * 按事件集组网并求解。`mode` 决定哪些变更是成员。`rollback` 是回溯线接上父线的时间（输出 6），只有这条线
 * 上有回溯分叉、分叉写了 `back` 时给；`line` 是这份事件集所在的线，子线自己的事件取在它上面的。
 */
export function buildNetwork(input: TimeInput, settings: TimeSettings, mode: "actual" | "planned", rollback?: {readonly spec: RollbackSpec; readonly line: string}): BuiltNetwork & {readonly mismatch: RollbackMismatch | null} {
    // 没有先后键的成员不进网络（输出 1）；指向它的说法按“不是事件”跳过（输出 17）。
    const ranked: Array<{change: StoryChange; rank: ReturnType<typeof changeRank>}> = [];
    for (const change of input.changes.values()) if (isMember(change, mode) && change.nature !== "narration" && change.at !== undefined) ranked.push({change, rank: changeRank(change.id, change.at)});
    // 全序：先比键，再比同键的变更 id（canon.model 输出 40）。
    ranked.sort((a, b) => compareRanks(a.rank, b.rank));
    const assembled = assembleNetwork({
        events: ranked.map(({change}) => ({id: change.id, statements: keyedStatements(change).map((keyed) => ({ref: keyed.key, lowered: lowered(settings, keyed)}))})),
        exists: (id) => (input.known ?? input.changes).has(id),
        bodyOf: (id) => input.entries.get(id)?.sameAs ?? id,
    });
    if (rollback === undefined) return {assembled, network: solveNetwork(assembled), constraints: assembled.constraints, mismatch: null};
    const own = ranked.filter(({change}) => changeLine(change) === rollback.line).map(({change}) => change.id);
    const point = rollbackConstraints(rollback.spec, settings, own);
    const constraints = [...assembled.constraints, ...point.constraints];
    const network = solveNetwork({events: point.constraints.length === 0 ? assembled.events : [...assembled.events, ROLLBACK_POINT], constraints, virtual: [ROLLBACK_POINT]});
    return {assembled, network, constraints, mismatch: point.mismatch};
}
