/**
 * 线表（docs/specs/canon/worldlines.md 输出 1、2、3、14、18）：从变更对象算出每条世界线的定义、两种模式下存不存在、能不能建、线树，
 * 以及一条记录在一条线的视图里看不看得到。不看引擎：线集按它建线视图，写入路径按它校验。按数据对象与章序缓存。
 *
 * 先后一律按全序（model.md 输出 40、41：全书键，再同键的变更 id，再前后侧）。继承“不晚于切口”按全序；子线自己的记录要“晚于切口、同一
 * 位置也不行”，只比键。线只由定了、生效的分叉定义，存在不分模式、不看记没记账（worldlines 输出 1）；子线只继承切口之前，切口之后的
 * 拍不论定没定、记没记账都不进子线，没有先后的父线变更也不进（输出 2、4）。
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
    /** 定义它的分叉：定了、生效的分叉（几条用同一个线 id 时取最早写下的）。设想的分叉不定义线。 */
    readonly fork: StoryChange & {readonly fork: Fork};
    readonly parent: string;
    /** 线存不存在（输出 1）：有定义它的分叉、父线存在、父线链没有环。两种模式相同。 */
    readonly exists: boolean;
    /** 存在却不可建的原因；可建时为 null。 */
    readonly unbuildable: Unbuildable | null;
}

export interface LineTable {
    /** 主线以外的线（主线不在里面）。 */
    readonly lines: ReadonlyMap<string, LineEntry>;
    /** 线存不存在；主线总是存在。 */
    exists(line: string): boolean;
    /** 从父线到主线的祖先线（主线自己是空列表）。 */
    ancestors(line: string): readonly string[];
    /** 一条变更或核对点的全序上的点；没有先后键的变更、点落空的核对点为 null。 */
    point(id: string): OrderPoint | null;
    /**
     * 一条记录在线 `line` 的视图里看不看得到（输出 2、3）：安放在这条线上、没越界的或没有先后的；或在父线视图里、有先后、按全序不晚于
     * 切口的变更，与点不晚于切口的核对点（点落空的核对点留在自己的线上）。线不存在或不可建时为 false。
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

    // 定义：定了、生效的分叉（设想不算，记没记账不管）；几条用同一个线 id 时取最早写下的。
    const definitions = new Map<string, StoryChange & {fork: Fork}>();
    for (const change of data.changes.values()) {
        if (change.nature !== "fork" || change.fork === undefined || change.status !== "active" || change.certainty === "idea") continue;
        const fork = change as StoryChange & {fork: Fork};
        const existing = definitions.get(fork.fork.line);
        if (existing === undefined || versionOf(fork.id) < versionOf(existing.id)) definitions.set(fork.fork.line, fork);
    }
    definitions.delete(MAIN_LINE);

    // 父线链有环的线（改父线造成的），环上的都不可建、不存在。
    const inCycle = new Set<string>();
    for (const start of definitions.keys()) {
        const seen = new Set<string>();
        let line: string | undefined = start;
        while (line !== undefined && line !== MAIN_LINE && !seen.has(line)) {
            seen.add(line);
            line = definitions.get(line)?.fork.parent;
        }
        if (line !== undefined && line !== MAIN_LINE && seen.has(line)) inCycle.add(start);
    }

    const existsMemo = new Map<string, boolean>();
    const existsOf = (line: string): boolean => {
        if (line === MAIN_LINE) return true;
        const memo = existsMemo.get(line);
        if (memo !== undefined) return memo;
        const definition = definitions.get(line);
        const result = definition !== undefined && !inCycle.has(line) && existsOf(definition.fork.parent);
        existsMemo.set(line, result);
        return result;
    };

    const ancestorsOf = (line: string): string[] => {
        const found: string[] = [];
        let current = definitions.get(line)?.fork.parent;
        while (current !== undefined && !found.includes(current)) {
            found.push(current);
            if (current === MAIN_LINE) break;
            current = definitions.get(current)?.fork.parent;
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
        const {fork} = definition;
        const cut = point(fork.cut)!;
        const own = point(id);
        // 自己的记录：键严格晚于切口才进视图；没有先后的照收，越界与否到给它排先后时才查（输出 3）。
        if (recordsOn === line) return own === null || compareRanks(own.rank, cut.rank) > 0;
        // 父线视图里的：只有先后不晚于切口的继承；没有先后的父线变更、点落空的核对点与切口之后的拍都不进（输出 2、4）。
        return visible(fork.parent, id) && own !== null && compareOrder(own, cut) <= 0;
    };
    const unbuildableOf = (line: string): Unbuildable | null => {
        if (line === MAIN_LINE) return null;
        if (unbuildableMemo.has(line)) return unbuildableMemo.get(line)!;
        const definition = definitions.get(line);
        let reason: Unbuildable | null = null;
        if (definition === undefined) reason = null;
        else if (inCycle.has(line)) reason = "cycle";
        else {
            const {fork} = definition;
            const parentReason = unbuildableOf(fork.parent);
            const cut = point(fork.cut);
            const trigger = fork.trigger === undefined ? null : point(fork.trigger);
            const self = point(definition.id);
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
    for (const [id, fork] of definitions) {
        lines.set(id, {id, fork, parent: fork.fork.parent, exists: existsOf(id), unbuildable: unbuildableOf(id)});
    }
    return {
        lines,
        exists: existsOf,
        ancestors: (line) => (line === MAIN_LINE ? [] : ancestorsOf(line)),
        point,
        visible,
    };
}

/**
 * 一条前因对后果够不着（model.md 输出 39）：前因不在后果所在那条线的视图里、也不在它的某条祖先线上，也就是在子孙线或旁支线上。
 * 在祖先线上的是跨世界线的前因，不算。后果所在的线不存在时不判。
 */
export function unreachableCause(table: LineTable, effectLine: string, causeLine: string, cause: string): boolean {
    return causeLine !== effectLine && table.exists(effectLine) && !table.visible(effectLine, cause) && !table.ancestors(effectLine).includes(causeLine);
}

/**
 * 活页夹讲的线实际读哪条线（worldlines 输出 12、13）：定义它的分叉不存在（待定、撤销、设想或从来没有）、父线不存在的线按主线算，
 * 调用方另给 `binder-line-unknown`；存在的线照原样返回，不可建的读取它得到 `line-not-found`。
 */
export function effectiveLine(table: LineTable, line: string): string {
    return line === MAIN_LINE || !table.exists(line) ? MAIN_LINE : line;
}
