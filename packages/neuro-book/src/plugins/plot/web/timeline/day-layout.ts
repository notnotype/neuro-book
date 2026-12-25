/**
 * 一天展开成钟点（docs/specs/plot/timeline-worldlines-ui.md 输出 1、33）。倒回去重来过的一天，每一遍一栏：共用的早上横跨几栏，
 * 一条线从触发处绕回落点。纯计算，长度的单位是小时，画布乘上每小时的像素。
 */

import {gapRange, type CompiledCalendar, type FuzzyTable, type GapSpec} from "@notnotype/nb-time";

import type {WorldLineSummary} from "../beats/canon-bridge";
import {placedBound} from "./read";
import type {TimelineRead} from "./read";

export interface DayBlock {
    readonly beat: string;
    /** 从这一天零点起的小时数，已裁进看得见的钟点。 */
    readonly from: number;
    readonly to: number;
    readonly lo: number;
    readonly hi: number;
    /** 起点可能比这一段更早、更晚。 */
    readonly openStart: boolean;
    readonly openEnd: boolean;
    /** 有重叠时并排：第几道、共几道。 */
    readonly lane: number;
    readonly lanes: number;
    /** 被这一遍抹掉的。 */
    readonly wiped: boolean;
}

/** 一遍：看的线、它的父线，或从它倒回去的线。 */
export interface DayPass {
    readonly line: string;
    readonly blocks: readonly DayBlock[];
}

/** 从触发处回到落点。 */
export interface DayLoop {
    readonly line: string;
    readonly from: number;
    /** 落点的范围。 */
    readonly landing: {readonly from: number; readonly to: number; readonly lo: number; readonly hi: number};
}

export interface DayLayout {
    readonly serial: number;
    readonly firstHour: number;
    readonly lastHour: number;
    /** 几遍共用的拍（切口以前）；只有一遍时为空，全在那一栏里。 */
    readonly shared: readonly DayBlock[];
    readonly passes: readonly DayPass[];
    readonly loops: readonly DayLoop[];
    readonly periods: readonly {readonly id: string; readonly name: string; readonly from: number; readonly to: number; readonly nested: boolean}[];
}

/** 触发处往回那么久，落在哪一段；算不出（没有日期、词表里没有这个词）为 null。 */
export function landingOf(compiled: CompiledCalendar, fuzzy: FuzzyTable, trigger: {readonly lo: number; readonly hi: number} | null, back: GapSpec | undefined): {readonly lo: number; readonly hi: number} | null {
    if (trigger === null || back === undefined) return null;
    const gap = gapRange(compiled, fuzzy, back);
    if ("invalid" in gap) return null;
    const [lo, hi] = [trigger.lo - gap.hi, trigger.hi - gap.lo];
    return Number.isFinite(lo) && Number.isFinite(hi) ? {lo, hi} : null;
}

const boundsOf = (read: TimelineRead, line: string): ReadonlyMap<string, {readonly lo: number; readonly hi: number}> => new Map((read.lines[line]?.rows ?? []).flatMap((row) => {
    const bound = placedBound(row.start);
    return bound === null ? [] : [[row.change, bound] as const];
}));

/** 这一天重来过的线：落点在这一天的回溯。 */
export function passesOn(input: {readonly compiled: CompiledCalendar; readonly fuzzy: FuzzyTable; readonly read: TimelineRead; readonly lines: readonly WorldLineSummary[]; readonly line: string; readonly serial: number}): readonly WorldLineSummary[] {
    const {compiled, fuzzy, read, lines, line, serial} = input;
    const own = lines.find((item) => item.id === line);
    const root = own !== undefined && own.type === "rollback" ? own.parent : line;
    const parent = boundsOf(read, root);
    return lines.filter((item) => {
        if (!item.exists || item.type !== "rollback" || item.parent !== root || item.trigger === undefined) return false;
        const landing = landingOf(compiled, fuzzy, parent.get(item.trigger) ?? null, item.back);
        const at = landing ?? parent.get(item.cut);
        return at !== undefined && Math.floor(at.lo / compiled.ticksPerDay) <= serial && Math.floor(at.hi / compiled.ticksPerDay) >= serial;
    });
}

export function dayLayout(input: {
    readonly compiled: CompiledCalendar;
    readonly fuzzy: FuzzyTable;
    readonly read: TimelineRead;
    readonly lines: readonly WorldLineSummary[];
    readonly line: string;
    readonly serial: number;
    /** 每条回溯线抹掉的拍。 */
    readonly wiped: (line: string) => readonly string[];
    /** 至少铺这么多小时，免得只有一拍的一天缩成一小截。 */
    readonly minHours?: number;
}): DayLayout | null {
    const {compiled, serial, line, read, lines} = input;
    const perHour = compiled.ticksPerHour;
    if (perHour === 0) return null;
    const base = serial * compiled.ticksPerDay;
    const hours = compiled.calendar.hoursPerDay;
    const again = passesOn(input);
    const own = lines.find((item) => item.id === line);
    const root = own !== undefined && own.type === "rollback" ? own.parent : line;
    const columns = again.length === 0 ? [line] : [root, ...again.map((item) => item.id)];
    const onDay = (bound: {readonly lo: number; readonly hi: number}): boolean => Number.isFinite(bound.lo) && Number.isFinite(bound.hi) && bound.lo < base + compiled.ticksPerDay && bound.hi >= base;
    const bounds = columns.map((id) => new Map([...boundsOf(read, id)].filter(([, bound]) => onDay(bound))));
    const shared = again.length === 0 ? [] : [...bounds[0]!.keys()].filter((beat) => bounds.every((column) => column.has(beat)));
    const loops = again.flatMap((item) => {
        const trigger = boundsOf(read, root).get(item.trigger!) ?? null;
        const landing = landingOf(compiled, input.fuzzy, trigger, item.back);
        return trigger === null || landing === null ? [] : [{line: item.id, trigger, landing}];
    });

    // 只铺有事的钟点，前后各留一小时；深夜跨到第二天的接着往下排
    const seen = [...bounds.flatMap((column) => [...column.values()]), ...loops.map((loop) => loop.landing)];
    if (seen.length === 0) return {serial, firstHour: 0, lastHour: hours, shared: [], passes: columns.map((id) => ({line: id, blocks: []})), loops: [], periods: periodsIn(compiled, 0, hours)};
    let first = Math.max(0, Math.floor((Math.min(...seen.map((bound) => bound.lo)) - base) / perHour) - 1);
    let last = Math.min(hours * 2, Math.ceil((Math.max(...seen.map((bound) => bound.hi)) + 1 - base) / perHour) + 1);
    const least = Math.min(hours, input.minHours ?? 12);
    while (last - first < least) {
        if (last < hours) last += 1;
        else if (first > 0) first -= 1;
        else break;
        if (last - first < least && first > 0) first -= 1;
    }
    const at = (tick: number): number => Math.min(last, Math.max(first, (tick - base) / perHour));
    const stack = (entries: readonly (readonly [string, {readonly lo: number; readonly hi: number}])[], gone: ReadonlySet<string>): readonly DayBlock[] => {
        const sorted = [...entries].sort((a, b) => a[1].lo - b[1].lo || a[1].hi - b[1].hi);
        const found: DayBlock[] = [];
        // 互相挨着的一串并排，串与串之间各自占满整栏
        for (let index = 0; index < sorted.length;) {
            const group: {readonly entry: (typeof sorted)[number]; readonly lane: number}[] = [];
            const lanes: number[] = [];
            let reach = Number.NEGATIVE_INFINITY;
            while (index < sorted.length && (group.length === 0 || sorted[index]![1].lo <= reach)) {
                const entry = sorted[index]!;
                let lane = lanes.findIndex((end) => end < entry[1].lo);
                if (lane < 0) lane = lanes.push(0) - 1;
                lanes[lane] = entry[1].hi;
                reach = Math.max(reach, entry[1].hi);
                group.push({entry, lane});
                index += 1;
            }
            for (const {entry: [beat, bound], lane} of group) found.push({beat, from: at(bound.lo), to: at(bound.hi + 1), ...bound, openStart: bound.lo < base + first * perHour, openEnd: bound.hi >= base + last * perHour, lane, lanes: lanes.length, wiped: gone.has(beat)});
        }
        return found;
    };
    const common = new Set(shared);
    // 看着哪条回溯线，第一遍里就划掉它抹掉的那几拍；看父线时都不划
    const wiped = new Set(again.some((item) => item.id === line) ? input.wiped(line) : []);
    return {
        serial,
        firstHour: first,
        lastHour: last,
        shared: stack([...bounds[0]!].filter(([beat]) => common.has(beat)), new Set()),
        passes: columns.map((id, index) => ({line: id, blocks: stack([...bounds[index]!].filter(([beat]) => !common.has(beat)), index === 0 ? wiped : new Set())})),
        loops: loops.map((loop) => ({line: loop.line, from: at(loop.trigger.hi + 1), landing: {from: at(loop.landing.lo), to: at(loop.landing.hi + 1), ...loop.landing}})),
        periods: periodsIn(compiled, first, last),
    };
}

/** 看得见的钟点里有哪些时段；套在别的时段里的（深夜在夜里里面）标出来，缩一格画。 */
function periodsIn(compiled: CompiledCalendar, first: number, last: number): DayLayout["periods"] {
    const {hoursPerDay, periods = []} = compiled.calendar;
    const spans = periods.flatMap((period) => [-hoursPerDay, 0, hoursPerDay].map((shift) => ({id: period.id, name: period.name, from: period.from + shift, to: (period.to > period.from ? period.to : period.to + hoursPerDay) + shift})));
    return spans.filter((span) => Math.min(span.to, last) - Math.max(span.from, first) >= 1).map((span) => ({
        id: span.id,
        name: span.name,
        from: Math.max(span.from, first),
        to: Math.min(span.to, last),
        nested: spans.some((other) => other.id !== span.id && other.from <= span.from && other.to >= span.to && other.to - other.from > span.to - span.from),
    }));
}

/** 有事的日子（日序号，去重升序）：前一天、后一天按它跳，不在空着的日子上停。 */
export function busyDays(compiled: CompiledCalendar, beats: readonly {readonly lo: number; readonly hi: number}[]): readonly number[] {
    const days = new Set<number>();
    for (const beat of beats) {
        if (!Number.isFinite(beat.lo) || !Number.isFinite(beat.hi)) continue;
        const [a, b] = [Math.floor(beat.lo / compiled.ticksPerDay), Math.floor(beat.hi / compiled.ticksPerDay)];
        // 范围跨很多天的拍不说明那些天有事
        if (b - a <= 1) days.add(a);
    }
    return [...days].sort((a, b) => a - b);
}
