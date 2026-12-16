/**
 * 线表（docs/specs/canon/worldlines.md 输出 1、2、3、14、18）：从变更对象算出每条世界线的定义、两种模式下存不存在、能不能建、线树，
 * 以及一条记录在一条线的视图里看不看得到。不看引擎：线集按它建线视图，写入路径按它校验。按数据对象与章序缓存。
 *
 * 先后一律按全序（model.md 输出 40、41：全书键，再同键的变更 id，再前后侧）。继承“不晚于切口”按全序；子线自己的记录要“晚于切口、同一
 * 位置也不行”，只比键。计划线的去除在 worldlines 的后续改动里；这里把原来的“已写、计划”换成“已记账、没记账”，含义不变。
 */

import {compareIds} from "../core/ids";
import {changeRank, compareRanks, type ChapterOrder, type Rank} from "../core/position";
import type {Fork, StoryChange} from "../core/schema";
import type {WorldData} from "../engine/types";
import {isLost, pointLine, resolvePoint} from "../order/points";

/** 主线的 id（worldlines 术语：根线，总是存在）。 */
export const MAIN_LINE = "main";

/** 一条变更所在的线；不写是主线。 */
export function changeLine(change: Pick<StoryChange, "line">): string {
    return change.line ?? MAIN_LINE;
}

/**
 * 一条记录（变更或核对点）所在的线；记录不存在时为 undefined。核对点所在的线是它的 `place` 的线（model.md 的“先后上的点”）。
 */
export function recordLine(data: Pick<WorldData, "changes" | "checks">, id: string): string | undefined {
    const change = data.changes.get(id);
    if (change !== undefined) return changeLine(change);
    const check = data.checks.get(id);
    return check === undefined ? undefined : pointLine(data.changes, check.place);
}

/** 全序上的一点；没有先后键的（与点落空的核对点）没有。 */
export interface OrderPoint {
    readonly rank: Rank;
    readonly id: string;
}

export function compareOrder(a: OrderPoint, b: OrderPoint): number {
    return compareRanks(a.rank, b.rank) || compareIds(a.id, b.id);
}

/** 线不可建的原因（输出 18）。 */
export type Unbuildable = "cut-unplaced" | "cut-not-visible" | "trigger-unplaced" | "trigger-not-visible" | "trigger-not-after-cut" | "fork-before-trigger" | "cycle";

export interface LineEntry {
    readonly id: string;
    /** 定义它的分叉：有生效的已写分叉时是它（几条时取最早写下的），否则是生效、没被替代的计划分叉。 */
    readonly fork: StoryChange & {readonly fork: Fork};
    /** 只由计划分叉定义（计划线）。 */
    readonly planned: boolean;
    readonly parent: string;
    /** 两种模式下各自存不存在（输出 1；DS 14：定义在这个模式下有效、父线在这个模式下存在）。 */
    readonly exists: {readonly actual: boolean; readonly planned: boolean};
    /** 存在却不可建的原因；可建时为 null。 */
    readonly unbuildable: Unbuildable | null;
}

export interface LineTable {
    /** 主线以外的线（主线不在里面）。 */
    readonly lines: ReadonlyMap<string, LineEntry>;
    /** 线在这个模式下存不存在；主线总是存在。 */
    exists(line: string, mode: "actual" | "planned"): boolean;
    /** 从父线到主线的祖先线（主线自己是空列表）。 */
    ancestors(line: string): readonly string[];
    /** 一条变更或核对点的全序上的点；没有先后键的变更、点落空的核对点为 null。 */
    point(id: string): OrderPoint | null;
    /**
     * 一条记录在线 `line` 的视图里看不看得到（输出 2、3）：安放在这条线上、没越界的；或在父线视图里、按全序不晚于切口的；或在父线
     * 视图里、在定义这条线的分叉写下之前就有的计划。线不存在或不可建时为 false。
     */
    visible(line: string, id: string): boolean;
}

const tables = new WeakMap<WorldData, WeakMap<ChapterOrder, LineTable>>();

export function lineTable(data: WorldData, order: ChapterOrder): LineTable {
    let byOrder = tables.get(data);
    if (byOrder === undefined) {
        byOrder = new WeakMap();
        tables.set(data, byOrder);
    }
    let table = byOrder.get(order);
    if (table === undefined) {
        table = buildTable(data, order);
        byOrder.set(order, table);
    }
    return table;
}

function buildTable(data: WorldData, order: ChapterOrder): LineTable {
    const versionOf = (id: string) => data.createdAt.get(id) ?? 0;
    const point = (id: string): OrderPoint | null => {
        const change = data.changes.get(id);
        if (change !== undefined) return change.at === undefined ? null : {rank: changeRank(id, change.at), id};
        const check = data.checks.get(id);
        if (check === undefined) return null;
        const rank = resolvePoint(data.changes, check.place);
        return isLost(rank) ? null : {rank, id};
    };

    // 定义：生效的已记账分叉优先（几条时取最早写下的），否则是生效、没记账的分叉（设想不算）。
    const written = new Map<string, StoryChange & {fork: Fork}>();
    const planned = new Map<string, StoryChange & {fork: Fork}>();
    for (const change of data.changes.values()) {
        if (change.nature !== "fork" || change.fork === undefined || change.status !== "active") continue;
        const fork = change as StoryChange & {fork: Fork};
        if (change.certainty === "idea") continue;
        const into = change.booked === true ? written : planned;
        const existing = into.get(fork.fork.line);
        if (existing === undefined || versionOf(fork.id) < versionOf(existing.id)) into.set(fork.fork.line, fork);
    }
    const definitions = new Map<string, {fork: StoryChange & {fork: Fork}; planned: boolean}>();
    for (const [line, fork] of planned) definitions.set(line, {fork, planned: true});
    for (const [line, fork] of written) definitions.set(line, {fork, planned: false});
    definitions.delete(MAIN_LINE);

    // 父线链有环的线（改父线造成的），环上的都不可建、两种模式下都不存在。
    const inCycle = new Set<string>();
    for (const start of definitions.keys()) {
        const seen = new Set<string>();
        let line: string | undefined = start;
        while (line !== undefined && line !== MAIN_LINE && !seen.has(line)) {
            seen.add(line);
            line = definitions.get(line)?.fork.fork.parent;
        }
        if (line !== undefined && line !== MAIN_LINE && seen.has(line)) inCycle.add(start);
    }

    const existsMemo = new Map<string, {actual: boolean; planned: boolean}>();
    const existsOf = (line: string): {actual: boolean; planned: boolean} => {
        if (line === MAIN_LINE) return {actual: true, planned: true};
        const memo = existsMemo.get(line);
        if (memo !== undefined) return memo;
        const definition = definitions.get(line);
        let result = {actual: false, planned: false};
        if (definition !== undefined && !inCycle.has(line)) {
            const parent = existsOf(definition.fork.fork.parent);
            result = {actual: !definition.planned && parent.actual, planned: parent.planned};
        }
        existsMemo.set(line, result);
        return result;
    };

    const ancestorsOf = (line: string): string[] => {
        const found: string[] = [];
        let current = definitions.get(line)?.fork.fork.parent;
        while (current !== undefined && !found.includes(current)) {
            found.push(current);
            if (current === MAIN_LINE) break;
            current = definitions.get(current)?.fork.fork.parent;
        }
        return found;
    };

    // 看不看得到：按线递归，不可建的线什么都看不到。
    const unbuildableMemo = new Map<string, Unbuildable | null>();
    const visible = (line: string, id: string): boolean => {
        const recordsOn = recordLine(data, id);
        if (recordsOn === undefined) return false;
        if (line === MAIN_LINE) return recordsOn === MAIN_LINE;
        const definition = definitions.get(line);
        if (definition === undefined || unbuildableOf(line) !== null) return false;
        const {fork} = definition.fork;
        const cut = point(fork.cut)!;
        if (recordsOn === line) {
            // 计划线上只收没记账的：它上面留下的已记账记录（兑现它的已记账分叉撤销以后）不进视图（输出 1）。
            const change = data.changes.get(id);
            if (definition.planned && (change === undefined ? data.checks.has(id) : change.booked === true && change.status !== "undone")) return false;
            // 自己的记录：键严格晚于切口才进视图；没有先后的照收（输出 3）。
            const own = point(id);
            return own === null || compareRanks(own.rank, cut.rank) > 0;
        }
        if (!visible(fork.parent, id)) return false;
        const at = point(id);
        if (at !== null && compareOrder(at, cut) <= 0) return true;
        // 分叉之前写下的没记账的变更（含没有先后的）随子线走（输出 2）。
        const change = data.changes.get(id);
        return change !== undefined && change.booked !== true && versionOf(id) < versionOf(definition.fork.id);
    };
    const unbuildableOf = (line: string): Unbuildable | null => {
        if (line === MAIN_LINE) return null;
        if (unbuildableMemo.has(line)) return unbuildableMemo.get(line)!;
        const definition = definitions.get(line);
        let reason: Unbuildable | null = null;
        if (definition === undefined) reason = null;
        else if (inCycle.has(line)) reason = "cycle";
        else {
            const {fork} = definition.fork;
            const parentReason = unbuildableOf(fork.parent);
            const cut = point(fork.cut);
            const trigger = fork.trigger === undefined ? null : point(fork.trigger);
            const self = point(definition.fork.id);
            if (parentReason !== null) reason = parentReason;
            else if (cut === null) reason = "cut-unplaced";
            else if (!visible(fork.parent, fork.cut)) reason = "cut-not-visible";
            else if (fork.trigger !== undefined && trigger === null) reason = "trigger-unplaced";
            else if (fork.trigger !== undefined && !visible(fork.parent, fork.trigger)) reason = "trigger-not-visible";
            else if (trigger !== null && compareOrder(trigger, cut) <= 0) reason = "trigger-not-after-cut";
            else if (fork.type === "rollback" && trigger !== null && self !== null && compareOrder(self, trigger) < 0) reason = "fork-before-trigger";
        }
        unbuildableMemo.set(line, reason);
        return reason;
    };

    const lines = new Map<string, LineEntry>();
    for (const [id, definition] of definitions) {
        lines.set(id, {id, fork: definition.fork, planned: definition.planned, parent: definition.fork.fork.parent, exists: existsOf(id), unbuildable: unbuildableOf(id)});
    }
    return {
        lines,
        exists: (line, mode) => existsOf(line)[mode],
        ancestors: (line) => (line === MAIN_LINE ? [] : ancestorsOf(line)),
        point,
        visible,
    };
}

/**
 * 活页夹讲的线在一个模式下实际读哪条线（worldlines 输出 12、13）：定义不存在（两种模式下都没有这条线）的按主线；在这个模式下
 * 不存在的（只有计划分叉定义的计划线，读实际模式时）按它最近的、在这个模式下存在的祖先线。不可建的存在的线照原样返回，
 * 读取它得到 `line-not-found`。
 */
export function effectiveLine(table: LineTable, line: string, mode: "actual" | "planned"): string {
    let current = line;
    for (let guard = 0; guard < 64; guard += 1) {
        if (current === MAIN_LINE) return MAIN_LINE;
        const entry = table.lines.get(current);
        if (entry === undefined || (!entry.exists.actual && !entry.exists.planned)) return MAIN_LINE;
        if (entry.exists[mode]) return current;
        current = entry.parent;
    }
    return MAIN_LINE;
}
