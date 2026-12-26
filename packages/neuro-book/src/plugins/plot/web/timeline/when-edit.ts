/**
 * 改一拍的几条时间说法（docs/specs/plot/timeline-worldlines-ui.md 输出 16）：只说改哪一条、换成什么，写入时在最新的那一份说法上做，
 * 别处同时加的说法不会被盖掉。要改的那一条已经不在了就停下，不猜。
 */

import type {Statement} from "@notnotype/nb-time";

import {composeSetBeatWhen} from "../../core/beats/beats";
import {failCompose, getChange} from "../../core/beats/helpers";
import type {BeatComposeResult, BeatStatement, BeatWriteContext} from "../../core/beats/types";

export type WhenEdit =
    | {readonly kind: "add"; readonly statement: Statement}
    | {readonly kind: "replace"; readonly from: Statement; readonly to: Statement}
    | {readonly kind: "remove"; readonly from: Statement};

/** 两条说法内容一样：键的先后不同也算。快照重读以后对象都换了新的，认一条说法只能比内容。 */
const same = (a: unknown, b: unknown): boolean => {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    const [left, right] = [Object.entries(a).filter(([, value]) => value !== undefined), Object.entries(b).filter(([, value]) => value !== undefined)];
    return left.length === right.length && left.every(([key, value]) => same(value, (b as Record<string, unknown>)[key]));
};

/** 改好的一份说法；要改的那一条不在时为 null。 */
export function applyWhen(when: readonly Statement[], edits: readonly WhenEdit[]): readonly Statement[] | null {
    let next = [...when];
    for (const edit of edits) {
        if (edit.kind === "add") {
            if (!next.some((statement) => same(statement, edit.statement))) next.push(edit.statement);
            continue;
        }
        const index = next.findIndex((statement) => same(statement, edit.from));
        if (index < 0) return null;
        next = edit.kind === "remove" ? next.toSpliced(index, 1) : next.toSpliced(index, 1, edit.to);
    }
    return next;
}

export const sameStatement = (a: Statement, b: Statement): boolean => same(a, b);

export function composeEditWhen(ctx: BeatWriteContext, beat: string, edits: readonly WhenEdit[]): BeatComposeResult {
    const change = getChange(ctx.view, beat);
    if (change === null) return failCompose("not-found", {change: beat});
    const next = applyWhen((change.when ?? []) as readonly Statement[], edits);
    return next === null ? failCompose("version-conflict", {change: beat}) : composeSetBeatWhen(ctx, beat, next as readonly BeatStatement[], {keepSimultaneous: false});
}

/** 只留原话：约束去掉，作者写的那句话与依据还在。没有原话的说法没有东西可留。 */
export const quoteOnly = (statement: Statement): Statement | null => (statement.quote === undefined || statement.quote.trim() === "" || statement.kind === "quote" ? null : {kind: "quote", quote: statement.quote, basis: statement.basis});
