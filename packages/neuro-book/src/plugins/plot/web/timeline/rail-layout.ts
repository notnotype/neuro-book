/**
 * 底下那条世界线轨（docs/specs/plot/timeline-worldlines-ui.md 输出 32）：主线一行，子线从切口处往下引出来。拍太密时点收掉，只留线、
 * 切口、触发处与选中的那一拍。纯计算。
 */

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import type {WorldLineSummary} from "../beats/canon-bridge";

export interface RailLine {
    readonly id: string;
    readonly row: number;
    /** 这条线自己的那一段。 */
    readonly from: number;
    readonly to: number;
    /** 点：太密时只剩关键的几个。 */
    readonly dots: readonly {readonly beat: string; readonly x: number; readonly written: boolean; readonly key: boolean}[];
    /** 从父线哪里引出来；主线为 null，不可建又找不到切口的也为 null。 */
    readonly branch: {readonly parentRow: number; readonly x: number} | null;
    /** 回溯：从触发处绕回切口。 */
    readonly loop: {readonly row: number; readonly from: number; readonly to: number} | null;
    readonly ended: boolean;
}

export interface RailLayout {
    readonly lines: readonly RailLine[];
    readonly rows: number;
}

/** 点之间少于这么多像素就不逐个画。 */
const MIN_STEP = 9;

export function railLayout(input: {
    readonly lines: readonly WorldLineSummary[];
    /** 每条线自己的拍（不含继承来的），按先后。 */
    readonly own: (line: string) => readonly {readonly id: string; readonly written: boolean}[];
    readonly width: number;
    readonly selected: string | null;
}): RailLayout {
    const {lines, own, width, selected} = input;
    const children = new Map<string, WorldLineSummary[]>();
    for (const line of lines) children.set(line.parent, [...(children.get(line.parent) ?? []), line]);
    const main = own(MAIN_LINE);
    // 横向按“第几拍”等分：子线从切口接着往右数，所以整张图的格数是最长的一条
    const starts = new Map<string, number>([[MAIN_LINE, 0]]);
    const indexOf = new Map<string, number>(main.map((beat, index) => [beat.id, index] as const));
    let longest = main.length;
    const order: WorldLineSummary[] = [];
    const visit = (parent: string): void => {
        for (const line of [...(children.get(parent) ?? [])].sort((a, b) => (indexOf.get(b.cut) ?? 0) - (indexOf.get(a.cut) ?? 0) || (a.id < b.id ? -1 : 1))) {
            if (starts.has(line.id)) continue;
            const start = (indexOf.get(line.cut) ?? 0) + 1;
            starts.set(line.id, start);
            own(line.id).forEach((beat, index) => indexOf.set(beat.id, start + index));
            longest = Math.max(longest, start + own(line.id).length);
            order.push(line);
            visit(line.id);
        }
    };
    visit(MAIN_LINE);
    const step = Math.min(26, width / Math.max(1, longest));
    const x = (index: number): number => (index + 0.5) * step;
    const key = new Set(lines.flatMap((line) => [line.cut, line.trigger, line.endAt]).filter((id): id is string => id !== undefined));
    if (selected !== null) key.add(selected);
    const rowOf = new Map<string, number>([[MAIN_LINE, 0], ...order.map((line, index) => [line.id, index + 1] as const)]);
    const make = (id: string, line: WorldLineSummary | null): RailLine => {
        const beats = own(id);
        const start = starts.get(id) ?? 0;
        const last = start + Math.max(0, beats.length - 1);
        const cut = line === null ? undefined : indexOf.get(line.cut);
        const trigger = line?.trigger === undefined ? undefined : indexOf.get(line.trigger);
        const parentRow = line === null ? 0 : (rowOf.get(line.parent) ?? 0);
        return {
            id,
            row: rowOf.get(id) ?? 0,
            from: x(start),
            to: x(last),
            dots: beats.flatMap((beat, index) => (step >= MIN_STEP || key.has(beat.id) ? [{beat: beat.id, x: x(start + index), written: beat.written, key: key.has(beat.id)}] : [])),
            branch: line === null || cut === undefined ? null : {parentRow, x: x(cut)},
            loop: cut === undefined || trigger === undefined ? null : {row: parentRow, from: x(trigger), to: x(cut)},
            ended: line?.end === "stop",
        };
    };
    return {lines: [make(MAIN_LINE, null), ...order.map((line) => make(line.id, line))], rows: order.length + 1};
}
