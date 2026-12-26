/**
 * 时间轴的数据（docs/specs/plot/timeline-worldlines-ui.md 输出 3、33）：起止、年龄与问题由世界服务按整条线算（canon/time.md
 * 输出 21），一拍的文字、讲在哪几章、写没写从共用的拍快照取。这里把两边合成界面要的一份，按时间状态分好组。
 */

import {MAIN_LINE, changeLine} from "@notnotype/nb-canon/schema";
import type {StoryChange, TimelineBound, TimelineRow, TimePendingItem, TimeProblems} from "@notnotype/nb-canon/schema";

import type {CanonResult} from "nbook/plugins/canon/shared/contracts";

import type {PlotAuthorClient} from "../author";
import type {PlotBeatsSharedStore} from "../beats/shared-store";
import type {WorldBeatsSnapshot, WorldLineSummary} from "../beats/canon-bridge";

/** 一条线的时间，各页接在一起。 */
export interface LineTimes {
    readonly line: string;
    readonly rows: readonly TimelineRow[];
    readonly problems: TimeProblems;
}

export interface TimelineRead {
    readonly version: number;
    /** 读的时候界面手上的历法、第 1 天与词表的键：与快照的不同就还不能画（输出 39）。 */
    readonly time?: string;
    readonly lines: Readonly<Record<string, LineTimes>>;
}

const PAGE = 500;
const NO_PROBLEMS: TimeProblems = {items: [], statements: {}};

async function fetchLine(client: Pick<PlotAuthorClient, "canonRead">, line: string, who: readonly string[]): Promise<CanonResult<LineTimes & {readonly version: number}>> {
    const rows: TimelineRow[] = [];
    let problems = NO_PROBLEMS;
    let cursor: string | undefined;
    for (;;) {
        const page = await client.canonRead("timeline", {line, mode: "planned", limit: PAGE, ...(who.length === 0 ? {} : {who: [...who]}), ...(cursor === undefined ? {} : {cursor})});
        if (!page.ok) return page;
        rows.push(...page.value.items);
        // 问题按整条线算，只随第一页来
        if (page.value.problems !== undefined) problems = page.value.problems;
        if (page.value.cursor === undefined) return {ok: true, value: {line, rows, problems, version: page.value.version}};
        cursor = page.value.cursor;
    }
}

/** 几条线一起读：版本不一致（读的中途世界变了）时从头再读一次，同一画面不混两版（输出 39）。 */
export async function fetchTimeline(client: Pick<PlotAuthorClient, "canonRead">, input: {readonly lines: readonly string[]; readonly who: readonly string[]; readonly time?: string}): Promise<CanonResult<TimelineRead>> {
    for (let attempt = 0; ; attempt += 1) {
        const read = await Promise.all(input.lines.map((line) => fetchLine(client, line, input.who)));
        const failed = read.find((item) => !item.ok);
        if (failed !== undefined && !failed.ok) {
            if (failed.failure.code === "cursor-stale" && attempt < 2) continue;
            return failed;
        }
        const values = read.flatMap((item) => (item.ok ? [item.value] : []));
        const version = values[0]?.version ?? 0;
        if (attempt < 2 && values.some((item) => item.version !== version)) continue;
        return {ok: true, value: {version, ...(input.time === undefined ? {} : {time: input.time}), lines: Object.fromEntries(values.map((item) => [item.line, item]))}};
    }
}

/**
 * 时间状态（输出 3）。`exact` 与 `range` 只差在当前刻度的一格放不放得下，由版面判；这里都记 `placed`。没落格的按原因分：
 * `unplaced` 是没排先后，`idea` 是设想（不进时间网络）。
 */
export type LooseReason = "conflict" | "relative" | "invalid" | "quote" | "none" | "unplaced" | "idea";

export interface TimelineBeat {
    readonly id: string;
    readonly text: string;
    readonly written: boolean;
    /** 讲在哪几章（章 id，按章序）。 */
    readonly chapters: readonly string[];
    readonly row: TimelineRow | null;
    readonly lo: number;
    readonly hi: number;
    /** 有持续时的终点；没写持续为 null。 */
    readonly end: {readonly lo: number; readonly hi: number} | null;
    /** 从父线来的共同过去。 */
    readonly inherited: boolean;
    /** 在这条线上被抹掉了：只在父线上，照原位画淡。 */
    readonly ghost: boolean;
    /** 同时组：组里别的拍。 */
    readonly together: readonly string[];
}

export interface LooseBeat extends Omit<TimelineBeat, "lo" | "hi" | "end"> {
    readonly reason: LooseReason;
    /** 前后最近的有日期的拍（没有时间的拍靠它说清排在哪里）。 */
    readonly between: readonly [TimelineBeat | null, TimelineBeat | null];
}

export interface TimelineModel {
    readonly line: string;
    /** 落得了格的，按起点最早的一头排。 */
    readonly placed: readonly TimelineBeat[];
    readonly loose: readonly LooseBeat[];
    readonly problems: TimeProblems;
    readonly byId: ReadonlyMap<string, TimelineBeat | LooseBeat>;
    /** 这条线上按先后排的拍（含继承来的）。 */
    readonly sequence: readonly string[];
}

const finite = (value: number | null, open: number): number => value ?? open;

/** 落得了格：连到了元年，至少一头是有限的。 */
export function placedBound(bound: TimelineBound | undefined): {readonly lo: number; readonly hi: number} | null {
    if (bound?.state !== "ok" || !bound.anchored || (bound.lo === null && bound.hi === null)) return null;
    return {lo: finite(bound.lo, Number.NEGATIVE_INFINITY), hi: finite(bound.hi, Number.POSITIVE_INFINITY)};
}

/** 一条线视图里按先后排的拍（共同的过去加自己的），不含叙述与分叉。 */
export function sequenceOf(store: Pick<PlotBeatsSharedStore, "canonView">, line: string): readonly StoryChange[] {
    const view = store.canonView(line);
    if (view === null) return [];
    return view.changes({inView: line, discarded: false})
        .filter((change) => change.at !== undefined && change.status !== "undone" && change.nature !== "narration" && change.nature !== "fork")
        .sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : a.id < b.id ? -1 : 1));
}

/** 回溯线抹掉的那段：父线上切口之后、到触发处为止（含触发处）。别的种类没有。 */
export function wipedBeats(store: Pick<PlotBeatsSharedStore, "canonView">, line: WorldLineSummary | undefined): readonly string[] {
    if (line === undefined || line.type !== "rollback" || line.trigger === undefined) return [];
    const ids = sequenceOf(store, line.parent).map((change) => change.id);
    const [cut, trigger] = [ids.indexOf(line.cut), ids.indexOf(line.trigger)];
    return cut < 0 || trigger < 0 ? [] : ids.slice(cut + 1, trigger + 1);
}

/** 同时的拍：互相以“同时”连着的一组。 */
function togetherOf(changes: readonly StoryChange[]): ReadonlyMap<string, readonly string[]> {
    const parent = new Map<string, string>();
    const root = (id: string): string => {
        const up = parent.get(id) ?? id;
        return up === id ? id : root(up);
    };
    for (const change of changes) for (const statement of change.when ?? []) {
        if (statement.kind !== "after" || statement.gap === undefined || "word" in statement.gap || statement.gap.min !== 0 || statement.gap.max !== 0) continue;
        parent.set(root(change.id), root(statement.of));
    }
    const groups = new Map<string, string[]>();
    for (const change of changes) {
        const key = root(change.id);
        groups.set(key, [...(groups.get(key) ?? []), change.id]);
    }
    const found = new Map<string, readonly string[]>();
    for (const group of groups.values()) if (group.length > 1) for (const id of group) found.set(id, group.filter((other) => other !== id));
    return found;
}

function reasonOf(change: StoryChange, row: TimelineRow, invalid: ReadonlySet<string>): LooseReason {
    if (!row.placed) return "unplaced";
    if (row.start.state === "conflict") return "conflict";
    if (row.start.state === "ok") return "relative";
    const own = change.when ?? [];
    if (invalid.has(change.id)) return "invalid";
    return own.length > 0 && own.every((statement) => statement.kind === "quote") ? "quote" : "none";
}

/** 合成一条线的时间轴。`times` 缺父线那一份时（还没读到）被抹掉的拍先不画。 */
export function timelineModel(input: {readonly store: Pick<PlotBeatsSharedStore, "canonView">; readonly snapshot: WorldBeatsSnapshot; readonly read: TimelineRead; readonly line: string}): TimelineModel | null {
    const {store, snapshot, read, line} = input;
    const times = read.lines[line];
    if (times === undefined) return null;
    const changes = new Map(snapshot.changes.map((change) => [change.id, change] as const));
    const chapterIndex = new Map(snapshot.chapters.map((chapter, index) => [chapter.id, index] as const));
    const chaptersOf = (change: StoryChange): readonly string[] => [...new Set(change.told.flatMap((telling) => (telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline") && telling.chapter !== undefined && chapterIndex.has(telling.chapter) ? [telling.chapter] : [])))].sort((a, b) => chapterIndex.get(a)! - chapterIndex.get(b)!);
    const invalid = new Set(times.problems.items.flatMap((item) => (item.kind === "time-invalid" ? [item.change] : [])));
    const sequence = sequenceOf(store, line);
    const together = togetherOf(sequence);
    const base = (change: StoryChange, row: TimelineRow | null, ghost: boolean) => ({
        id: change.id,
        text: change.text,
        written: snapshot.writtenBeatIds.has(change.id) || change.booked === true,
        chapters: chaptersOf(change),
        row,
        inherited: !ghost && changeLine(change) !== line,
        ghost,
        together: together.get(change.id) ?? [],
    });
    const placed: TimelineBeat[] = [];
    const add = (row: TimelineRow, ghost: boolean): boolean => {
        const change = changes.get(row.change);
        const start = placedBound(row.start);
        if (change === undefined || start === null) return false;
        placed.push({...base(change, row, ghost), ...start, end: placedBound(row.end)});
        return true;
    };
    const rest: TimelineRow[] = [];
    for (const row of times.rows) if (!add(row, false)) rest.push(row);
    const summary = snapshot.lines.find((item) => item.id === line);
    const wiped = new Set(wipedBeats(store, summary));
    for (const row of summary === undefined ? [] : (read.lines[summary.parent]?.rows ?? [])) if (wiped.has(row.change)) add(row, true);
    placed.sort((a, b) => (a.lo === b.lo ? a.hi - b.hi : a.lo - b.lo));

    const placedById = new Map(placed.filter((beat) => !beat.ghost).map((beat) => [beat.id, beat] as const));
    const order = sequence.map((change) => change.id);
    const neighbour = (id: string, step: 1 | -1): TimelineBeat | null => {
        for (let index = order.indexOf(id) + step; index >= 0 && index < order.length; index += step) {
            const beat = placedById.get(order[index]!);
            if (beat !== undefined) return beat;
        }
        return null;
    };
    const loose: LooseBeat[] = [];
    for (const row of rest) {
        const change = changes.get(row.change);
        if (change === undefined) continue;
        const reason = reasonOf(change, row, invalid);
        loose.push({...base(change, row, false), reason, between: reason === "none" && order.includes(change.id) ? [neighbour(change.id, -1), neighbour(change.id, 1)] : [null, null]});
    }
    // 设想不进时间网络，也就不在读到的行里：建分叉时带过来的拍就是这种，列出来才找得到
    for (const change of snapshot.changes) {
        if (change.certainty !== "idea" || change.status === "undone" || change.nature === "fork" || change.nature === "narration" || changeLine(change) !== line) continue;
        loose.push({...base(change, null, false), reason: "idea", between: [null, null]});
    }
    return {line, placed, loose, problems: times.problems, sequence: order, byId: new Map<string, TimelineBeat | LooseBeat>([...loose, ...placed].map((beat) => [beat.id, beat]))};
}

/** 一项问题的键：界面记“正在看哪一项”，重读以后还找得到同一项。 */
export function problemKey(item: TimePendingItem): string {
    switch (item.kind) {
        case "time-conflict": return `conflict:${item.changes.join(",")}`;
        case "time-invalid": return `invalid:${item.change}:${item.statement}`;
        case "time-placement-mismatch": return `order:${item.change}:${item.partner}`;
        case "fork-time-mismatch": return `fork:${item.fork}`;
    }
}

/** 一项问题牵涉的拍。 */
export function problemBeats(item: TimePendingItem): readonly string[] {
    switch (item.kind) {
        case "time-conflict": return item.changes;
        case "time-invalid": return [item.change];
        case "time-placement-mismatch": return [item.change, item.partner];
        case "fork-time-mismatch": return [item.change];
    }
}

/** 要一起读哪几条线：看的那条、它的父线（画被抹掉的那段），与从它分出去的回溯（画同一天的第二遍）。 */
export function linesToRead(lines: readonly WorldLineSummary[], line: string): readonly string[] {
    const own = lines.find((item) => item.id === line);
    const siblings = own === undefined || own.type !== "rollback" ? [] : lines.filter((item) => item.exists && item.type === "rollback" && item.parent === own.parent).map((item) => item.id);
    const children = lines.filter((item) => item.exists && item.type === "rollback" && item.parent === line).map((item) => item.id);
    return [...new Set([line, ...(own === undefined ? [] : [own.parent]), ...siblings, ...children])];
}

/** 线还在不在：删掉或不可建的线看不了，回到主线。 */
export const lineExists = (lines: readonly WorldLineSummary[], line: string): boolean => line === MAIN_LINE || lines.some((item) => item.id === line && item.exists);
