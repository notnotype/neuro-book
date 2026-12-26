/**
 * 打架时的试算（docs/specs/canon/time.md 输出 21）：别的说法都不动，只改这一条，改成多少能解开。
 *
 * 做法是把这一条的约束放宽成没有上下界、重新求解，再读它两端之间还剩多大的范围。放宽而不是拿掉：拿掉 `lasts` 会让这件事失去终点，
 * 别人指到终点的说法就换了意思。放宽以后分量仍然打架，说明只改这一条没有用。
 */

import type {CompiledCalendar} from "./calendar";
import type {FuzzyTable, GapUnit} from "./fuzzy";
import {gapRange} from "./fuzzy";
import {solveNetwork, type NetworkConstraint} from "./network";
import type {Statement} from "./statements";

export type StatementRepair =
    /** 间隔（`after`、`before`、`lasts`）：可行的整数个单位，闭区间；`max` 为 null 表示没有上限。 */
    | {readonly kind: "gap"; readonly unit: GapUnit; readonly min: number; readonly max: number | null}
    /** 日期：可行的绝对范围（tick，闭区间，可以是无穷）。 */
    | {readonly kind: "date"; readonly lo: number; readonly hi: number}
    /** 年龄：可行的岁数，闭区间。 */
    | {readonly kind: "age"; readonly min: number; readonly max: number | null}
    /** 只改这一条的数解不开：先后反了（另一头要在它之前），或别处还有打架。 */
    | {readonly kind: "none"};

/** 试的整数个单位的上限：再往上的写法没有意义，按没有上限报。 */
const LIMIT = 100_000;

/**
 * `constraints` 是组网时的全部约束，`ref` 是要改的那条说法的键。单位照原说法（模糊词取词表里的单位），所以“三天后”得到的是几天，
 * 不会变成几小时；不足一个单位的缝隙报 `none`。
 */
export function repairStatement(input: {readonly events: readonly string[]; readonly constraints: readonly NetworkConstraint[]; readonly virtual?: readonly string[]}, ref: string, statement: Statement, compiled: CompiledCalendar, fuzzy: FuzzyTable): StatementRepair {
    const target = input.constraints.find((constraint) => constraint.ref === ref);
    if (target === undefined) return {kind: "none"};
    const network = solveNetwork({...input, constraints: input.constraints.map((constraint) => (constraint.ref === ref ? {...constraint, lo: Number.NEGATIVE_INFINITY, hi: Number.POSITIVE_INFINITY} : constraint))});
    const allowed = network.gap(target.from, target.to);
    if (allowed.state === "conflict") return {kind: "none"};
    const {lo, hi} = allowed.state === "ok" ? allowed : {lo: Number.NEGATIVE_INFINITY, hi: Number.POSITIVE_INFINITY};
    if (statement.kind === "date") return {kind: "date", lo, hi};
    const range = (n: number) => {
        if (statement.kind === "age") return {lo: compiled.spanDays("year", n, "min") * compiled.ticksPerDay, hi: compiled.spanDays("year", n + 1, "max") * compiled.ticksPerDay - 1};
        const raw = gapRange(compiled, fuzzy, {min: n, max: n, unit});
        return "invalid" in raw ? null : raw;
    };
    const spec = statement.kind === "lasts" ? statement.lasts : statement.kind === "after" || statement.kind === "before" ? statement.gap : undefined;
    const gap = spec === undefined ? undefined : "word" in spec ? fuzzy.words[spec.word] : spec;
    const unit: GapUnit = gap?.unit ?? "day";
    if (statement.kind !== "age" && statement.kind !== "after" && statement.kind !== "before" && statement.kind !== "lasts") return {kind: "none"};
    // 单位数越大范围的两端都不减，二分找第一个够得着下界的与最后一个不越过上界的。
    const first = lowest((n) => (range(n)?.hi ?? Number.POSITIVE_INFINITY) >= lo);
    const past = lowest((n) => (range(n)?.lo ?? Number.POSITIVE_INFINITY) > hi);
    if (first === null || (past !== null && past <= first)) return {kind: "none"};
    const max = past === null ? null : past - 1;
    return statement.kind === "age" ? {kind: "age", min: first, max} : {kind: "gap", unit, min: first, max};
}

/** 单调判据第一次成立的非负整数；到 {@link LIMIT} 都不成立为 null。 */
function lowest(holds: (n: number) => boolean): number | null {
    if (!holds(LIMIT)) return null;
    let [low, high] = [0, LIMIT];
    while (low < high) {
        const middle = (low + high) >> 1;
        if (holds(middle)) high = middle;
        else low = middle + 1;
    }
    return low;
}
