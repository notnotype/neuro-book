/** 先后与时间对不上的两拍（docs/specs/plot/timeline-worldlines-ui.md 输出 10）：谁排在后面、时间却早了多少。 */

import type {TimePendingItem} from "@notnotype/nb-canon/schema";

import type {TimelineFrame} from "./desk";
import {placedBound} from "./read";

type Mismatch = Extract<TimePendingItem, {kind: "time-placement-mismatch"}>;

export interface OrderMismatch {
    /** 排在后面、时间却更早的那一拍。 */
    readonly early: string;
    /** 排在前面、时间却更晚的那一拍。 */
    readonly after: string;
    /** 早了多久（tick）；不知道多久时为 null。 */
    readonly lo: number;
    readonly hi: number;
}

export function lateOf(frame: Pick<TimelineFrame, "model" | "read" | "line">, item: Mismatch): OrderMismatch | null {
    const order = frame.model.sequence;
    const [first, second] = order.indexOf(item.change) < order.indexOf(item.partner) ? [item.change, item.partner] : [item.partner, item.change];
    const boundOf = (id: string) => placedBound(frame.read.lines[frame.line]?.rows.find((row) => row.change === id)?.start);
    const [before, late] = [boundOf(first), boundOf(second)];
    if (before === null || late === null || !(before.lo >= late.lo)) return null;
    return {early: second, after: first, lo: Math.max(0, before.lo - late.hi), hi: before.hi - late.lo};
}
