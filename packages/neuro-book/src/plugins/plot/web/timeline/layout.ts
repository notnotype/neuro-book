/**
 * 时间轴的版面（docs/specs/plot/timeline-worldlines-ui.md 输出 1、3、4、9）：时间像文字一样排，一行是一个历法单位，行里的格子是
 * 下一级；没有拍的行收成一条，写隔了多久。纯计算，给出每一行的位置与高度，画布只画看得见的几行。
 *
 * | 刻度 | 一行 | 一格 |
 * |---|---|---|
 * | era | 一个纪 | 若干年（凑到不超过 36 格） |
 * | year | 十年 | 一年 |
 * | month | 一年 | 一个月 |
 * | day | 一个月 | 一天 |
 */

import type {CompiledCalendar} from "@notnotype/nb-time";

import type {TimelineBeat} from "./read";

export type FlowScale = "era" | "year" | "month" | "day";

/** 一行里最多排几排名字；再多的写成“另 N 拍”。 */
export const MAX_LANES = 7;
export const STRIP_HEIGHT = 22;
export const BAR_HEIGHT = 10;
export const LANE_HEIGHT = 24;
const ROW_GAP = 14;
const FOLD_HEIGHT = 30;
const HEAD_HEIGHT = 46;
const MAX_ERA_CELLS = 36;

export interface FlowCell {
    /** 从 0 起；`serial` 只有日刻度有。 */
    readonly index: number;
    readonly serial?: number;
    readonly lo: number;
    readonly hi: number;
    /** 一定在这一格、可能在这一格的拍数：两个数分开，不相加（输出 9）。 */
    readonly sure: number;
    readonly maybe: number;
}

/** 拿不准的起点：从最早铺到最晚。`openStart`、`openEnd` 是接着上一行、下一行，或那一头没有界。 */
export interface FlowBar {
    readonly beat: string;
    readonly from: number;
    readonly to: number;
    readonly openStart: boolean;
    readonly openEnd: boolean;
    readonly kind: "range" | "solid" | "dashed";
    readonly lane: number;
}

export interface FlowLabel {
    readonly beat: string;
    readonly lane: number;
    readonly x: number;
    readonly width: number;
    /** 引线所在的格的中心。 */
    readonly stem: number;
    readonly alignEnd: boolean;
}

export type FlowRow =
    | {readonly kind: "head"; readonly key: string; readonly y: number; readonly height: number; readonly year: number}
    | {readonly kind: "fold"; readonly key: string; readonly y: number; readonly height: number; readonly unit: "year" | "month" | "decade"; readonly count: number; readonly crossing: readonly string[]}
    | {
        readonly kind: "unit";
        readonly key: string;
        readonly y: number;
        readonly height: number;
        /** 这一行是哪个单位：日刻度是年、月；月刻度是年；年刻度是起始年；纪刻度是纪的下标（-1 是第一纪之前）。 */
        readonly year: number;
        readonly month: number | null;
        readonly era: number | null;
        readonly lo: number;
        readonly hi: number;
        readonly cellWidth: number;
        readonly cells: readonly FlowCell[];
        readonly bars: readonly FlowBar[];
        readonly barLanes: number;
        readonly labels: readonly FlowLabel[];
        readonly labelLanes: number;
        /** 排不下的拍。 */
        readonly hidden: readonly string[];
    };
export type FlowUnitRow = Extract<FlowRow, {kind: "unit"}>;

export interface FlowLayout {
    readonly rows: readonly FlowRow[];
    readonly height: number;
    readonly stripWidth: number;
}

export interface FlowInput {
    readonly compiled: CompiledCalendar;
    readonly beats: readonly TimelineBeat[];
    readonly scale: FlowScale;
    /** 格子那一条能用的宽。 */
    readonly width: number;
    /** 一拍的名字（含旁边的年龄、钟点）画出来约多宽；格子窄得写不下日子时名字旁边要多写一个日子，所以要知道格宽。 */
    readonly measure: (beat: TimelineBeat, cellWidth: number) => number;
    /** 一定要露出来的拍：排满了也给它一排。 */
    readonly pinned?: string | null;
}

interface Unit {
    readonly key: string;
    readonly year: number;
    readonly month: number | null;
    readonly era: number | null;
    /** 单位之间差几个：相邻的两行差 1，差得多就收成一条。 */
    readonly ordinal: number;
    readonly bounds: readonly number[];
}

/** 一拍在哪些行：两头的行，加上中间已经有别的拍的行。跨很多行的不把空行都撑开。 */
const SPREAD = 3;

const floorDiv = (value: number, by: number): number => Math.floor(value / by);

function unitsOf(compiled: CompiledCalendar, scale: FlowScale, years: {readonly min: number; readonly max: number}) {
    const perDay = compiled.ticksPerDay;
    const yearTick = (year: number): number => compiled.daysBefore(year) * perDay;
    const months = compiled.calendar.months.length;
    if (scale === "day") return {
        at: (tick: number): number => {
            const parts = compiled.dayParts(floorDiv(tick, perDay));
            return parts.year * months + parts.month;
        },
        unit: (ordinal: number): Unit => {
            const [year, month] = [floorDiv(ordinal, months), ordinal - floorDiv(ordinal, months) * months];
            const start = compiled.monthStart(year, month);
            const days = compiled.monthDays(year)[month]!;
            return {key: `m${String(ordinal)}`, year, month, era: null, ordinal, bounds: Array.from({length: days + 1}, (_, index) => (start + index) * perDay)};
        },
    };
    if (scale === "month") return {
        at: (tick: number): number => compiled.dayParts(floorDiv(tick, perDay)).year,
        unit: (year: number): Unit => ({key: `y${String(year)}`, year, month: null, era: null, ordinal: year, bounds: [...Array.from({length: months}, (_, index) => compiled.monthStart(year, index) * perDay), yearTick(year + 1)]}),
    };
    if (scale === "year") return {
        at: (tick: number): number => floorDiv(compiled.dayParts(floorDiv(tick, perDay)).year, 10),
        unit: (decade: number): Unit => ({key: `t${String(decade)}`, year: decade * 10, month: null, era: null, ordinal: decade, bounds: Array.from({length: 11}, (_, index) => yearTick(decade * 10 + index))}),
    };
    const eras = compiled.calendar.eras ?? [];
    return {
        at: (tick: number): number => {
            const {year} = compiled.dayParts(floorDiv(tick, perDay));
            return eras.filter((era) => era.start <= year).length - 1;
        },
        unit: (index: number): Unit => {
            // 只铺有拍的那一段：一个纪可以有几千年，第一拍之前、最后一拍之后都是空的
            const first = Math.max(years.min, eras[index]?.start ?? years.min);
            const last = Math.max(first, Math.min(years.max, (eras[index + 1]?.start ?? years.max + 1) - 1));
            const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 100_000, 1_000_000].find((size) => (last - first + 1) / size <= MAX_ERA_CELLS) ?? 10_000_000;
            const count = Math.max(1, Math.ceil((last - first + 1) / step));
            return {key: `e${String(index)}`, year: first, month: null, era: index, ordinal: index, bounds: Array.from({length: count + 1}, (_, cell) => yearTick(first + cell * step))};
        },
    };
}

/** 有序的界里，`tick` 落在第几格；越界的收到两头。 */
function cellOf(bounds: readonly number[], tick: number): number {
    let [low, high] = [0, bounds.length - 2];
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (bounds[middle]! <= tick) low = middle;
        else high = middle - 1;
    }
    return low;
}

/**
 * 跨零点的时段（夜里 20 点到次日 5 点）算在它开始的那一天，与文字写的“3 日 夜里”是同一天：整段就是一个时段时，格子只看开始的
 * 那一天，不铺到第二天去。
 */
function dayBound(compiled: CompiledCalendar, beat: TimelineBeat): TimelineBeat {
    const {ticksPerDay, ticksPerHour} = compiled;
    if (!Number.isFinite(beat.lo) || beat.hi - beat.lo >= ticksPerDay) return beat;
    const midnight = (floorDiv(beat.lo, ticksPerDay) + 1) * ticksPerDay;
    if (beat.hi < midnight) return beat;
    const [from, to] = [beat.lo - (midnight - ticksPerDay), beat.hi + 1 - midnight];
    return (compiled.calendar.periods ?? []).some((period) => period.from * ticksPerHour === from && period.to * ticksPerHour === to) ? {...beat, hi: midnight - 1} : beat;
}

export function flowLayout(given: FlowInput): FlowLayout {
    const input: FlowInput = {...given, beats: given.scale === "day" ? given.beats.map((beat) => dayBound(given.compiled, beat)) : given.beats};
    const {compiled, beats, scale, width} = input;
    const ends = (beat: TimelineBeat): readonly number[] => [beat.lo, beat.hi, ...(beat.end === null ? [] : [beat.end.lo, beat.end.hi])].filter((tick) => Number.isFinite(tick));
    const yearOf = (tick: number): number => compiled.dayParts(floorDiv(tick, compiled.ticksPerDay)).year;
    const ticks = beats.flatMap((beat) => ends(beat));
    if (ticks.length === 0) return {rows: [], height: 0, stripWidth: width};
    let [min, max] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const tick of ticks) {
        if (tick < min) min = tick;
        if (tick > max) max = tick;
    }
    const {at, unit} = unitsOf(compiled, scale, {min: yearOf(min), max: yearOf(max)});

    // 哪些行要出现：每拍两头所在的行；不超过几行的，中间也铺满
    const wanted = new Set<number>();
    for (const beat of beats) {
        const [from, to] = [at(Number.isFinite(beat.lo) ? beat.lo : beat.hi), at(Number.isFinite(beat.hi) ? beat.hi : beat.lo)];
        wanted.add(from).add(to);
        if (to - from <= SPREAD) for (let ordinal = from; ordinal <= to; ordinal += 1) wanted.add(ordinal);
        if (beat.end !== null) for (const tick of [beat.end.lo, beat.end.hi]) if (Number.isFinite(tick)) wanted.add(at(tick));
    }
    const ordinals = [...wanted].sort((a, b) => a - b);
    const units = ordinals.map(unit);
    const position = new Map(ordinals.map((ordinal, index) => [ordinal, index] as const));

    // 每一行放哪些拍
    const here: TimelineBeat[][] = units.map(() => []);
    const lastTick = (beat: TimelineBeat): number => Math.max(...ends(beat));
    const firstTick = (beat: TimelineBeat): number => Math.min(...ends(beat));
    for (const beat of beats) {
        const [from, to] = [position.get(at(firstTick(beat)))!, position.get(at(lastTick(beat)))!];
        for (let index = from; index <= to; index += 1) here[index]!.push(beat);
    }

    const months = compiled.calendar.months.length;
    const longest = scale === "day" ? Math.max(...units.map((item) => item.bounds.length - 1), 1) : 0;
    const rows: FlowRow[] = [];
    let y = 0;
    let shownYear: number | null = null;
    units.forEach((item, index) => {
        const previous = units[index - 1];
        const newYear = scale === "day" && item.year !== shownYear;
        const crossing = (from: number, to: number): readonly string[] => here[index]!.filter((beat) => beat.end !== null && firstTick(beat) < from && lastTick(beat) >= to).map((beat) => beat.id);
        if (previous !== undefined && item.ordinal - previous.ordinal > 1) {
            const skipped = item.ordinal - previous.ordinal - 1;
            const years = scale === "day" ? item.year - previous.year - 1 : 0;
            // 隔着整年写年数，同一年或相邻两年之间写月数
            const fold = scale === "day" ? (years > 0 ? {unit: "year" as const, count: years} : {unit: "month" as const, count: skipped}) : scale === "month" ? {unit: "year" as const, count: skipped} : scale === "year" ? {unit: "decade" as const, count: skipped} : null;
            if (fold !== null) {
                rows.push({kind: "fold", key: `f${item.key}`, y, height: FOLD_HEIGHT, ...fold, crossing: crossing(previous.bounds.at(-1)!, item.bounds[0]!)});
                y += FOLD_HEIGHT;
            }
        }
        if (newYear) {
            rows.push({kind: "head", key: `h${String(item.year)}`, y, height: HEAD_HEIGHT, year: item.year});
            y += HEAD_HEIGHT;
            shownYear = item.year;
        }
        const row = unitRow(item, here[index]!, {...input, cells: scale === "day" ? longest : scale === "month" ? months : item.bounds.length - 1}, y);
        rows.push(row);
        y += row.height;
    });
    return {rows, height: y, stripWidth: width};
}

function unitRow(item: Unit, beats: readonly TimelineBeat[], input: FlowInput & {readonly cells: number}, y: number): FlowUnitRow {
    const {width, measure, pinned} = input;
    const {bounds} = item;
    const count = bounds.length - 1;
    const cellWidth = Math.max(1, Math.floor((width / input.cells) * 100) / 100);
    const total = cellWidth * count;
    const [lo, hi] = [bounds[0]!, bounds.at(-1)! - 1];
    const sure = new Array<number>(count).fill(0);
    const maybe = new Array<number>(count).fill(0);
    const bars: Omit<FlowBar, "lane">[] = [];
    const named: {readonly beat: TimelineBeat; readonly from: number; readonly to: number}[] = [];
    const clamp = (tick: number): number => cellOf(bounds, Math.min(hi, Math.max(lo, tick)));
    for (const beat of beats) {
        if (beat.lo <= hi && beat.hi >= lo) {
            const [from, to] = [clamp(beat.lo), clamp(beat.hi)];
            const [openStart, openEnd] = [beat.lo < lo, beat.hi > hi];
            const exact = from === to && !openStart && !openEnd;
            if (!beat.ghost) {
                if (exact) sure[from]! += 1;
                else for (let cell = from; cell <= to; cell += 1) maybe[cell]! += 1;
            }
            if (!exact) bars.push({beat: beat.id, from, to, openStart, openEnd, kind: "range"});
            // 接着上一行画下来的不再写一遍名字；没有上界、下界的写在有界的那一头
            if (!openStart || !Number.isFinite(beat.lo) && beat.hi <= hi) named.push({beat, from, to});
        }
        if (beat.end === null) continue;
        // 一定还在的画实线，可能还在的画虚线
        const solid: readonly [number, number] = [beat.hi, beat.end.lo];
        const dashed: readonly [number, number] = [Math.max(beat.end.lo, beat.hi), beat.end.hi];
        for (const [kind, [from, to]] of [["solid", solid], ["dashed", dashed]] as const) {
            if (!(from < to) || from > hi || to < lo) continue;
            bars.push({beat: beat.id, from: clamp(from), to: clamp(to), openStart: from < lo, openEnd: to > hi, kind});
        }
    }
    const lanes: number[] = [];
    const placedBars = bars.sort((a, b) => a.from - b.from || a.to - b.to).map((bar): FlowBar => {
        // 一件事的实线与虚线接在同一排
        let lane = lanes.findIndex((end) => end < bar.from || (bar.kind === "dashed" && end === bar.from));
        if (lane < 0) lane = lanes.push(-1) - 1;
        lanes[lane] = bar.to;
        return {...bar, lane};
    });

    const labels: FlowLabel[] = [];
    const taken: [number, number][][] = [];
    const hidden: string[] = [];
    const order = [...named].sort((a, b) => Number(b.beat.id === pinned) - Number(a.beat.id === pinned) || a.from - b.from || a.beat.lo - b.beat.lo);
    for (const {beat, from, to} of order) {
        const need = Math.min(total, measure(beat, cellWidth));
        const [left, right] = [from * cellWidth, (to + 1) * cellWidth];
        // 先左对齐；右边放不下就右对齐，都放不下贴着行尾
        const spots = [left, right - need].filter((x) => x >= 0 && x + need <= total + 0.5);
        const tries = spots.length > 0 ? spots : [Math.max(0, total - need)];
        let lane = 0;
        let x: number | undefined;
        for (; x === undefined; lane += 1) x = tries.find((at) => !(taken[lane] ?? []).some(([a, b]) => at < b + 10 && a < at + need + 10));
        lane -= 1;
        if (lane >= MAX_LANES && beat.id !== pinned) {
            hidden.push(beat.id);
            continue;
        }
        (taken[lane] ??= []).push([x, x + need]);
        const alignEnd = x !== left && x > 0 && Math.abs(x + need - right) < 1;
        labels.push({beat: beat.id, lane, x, width: need, stem: alignEnd ? right - cellWidth / 2 : left + cellWidth / 2, alignEnd});
    }
    const labelLanes = taken.length + (hidden.length > 0 ? 1 : 0);
    const height = STRIP_HEIGHT + (lanes.length === 0 ? 0 : lanes.length * BAR_HEIGHT + 4) + (labelLanes === 0 ? 0 : labelLanes * LANE_HEIGHT + 6) + ROW_GAP;
    return {
        kind: "unit",
        key: item.key,
        y,
        height,
        year: item.year,
        month: item.month,
        era: item.era,
        lo,
        hi,
        cellWidth,
        cells: Array.from({length: count}, (_, index) => ({index, ...(input.scale === "day" ? {serial: Math.floor(bounds[index]! / input.compiled.ticksPerDay)} : {}), lo: bounds[index]!, hi: bounds[index + 1]! - 1, sure: sure[index]!, maybe: maybe[index]!})),
        bars: placedBars,
        barLanes: lanes.length,
        labels: labels.sort((a, b) => a.stem - b.stem || a.lane - b.lane),
        labelLanes,
        hidden,
    };
}

/** 露在 `[top, bottom]` 里的行（多画半屏，滚动时不露白）。 */
export function visibleRows(rows: readonly FlowRow[], top: number, bottom: number): readonly FlowRow[] {
    const over = (bottom - top) / 2;
    const [from, to] = [top - over, bottom + over];
    let [low, high] = [0, rows.length];
    while (low < high) {
        const middle = (low + high) >> 1;
        if (rows[middle]!.y + rows[middle]!.height < from) low = middle + 1;
        else high = middle;
    }
    let end = low;
    while (end < rows.length && rows[end]!.y <= to) end += 1;
    return rows.slice(low, end);
}

/** 某一刻所在的行（没有那一行时取它后面最近的一行）。 */
export function rowAt(rows: readonly FlowRow[], tick: number): FlowUnitRow | null {
    let last: FlowUnitRow | null = null;
    for (const row of rows) {
        if (row.kind !== "unit") continue;
        last = row;
        if (row.hi >= tick) return row;
    }
    return last;
}
