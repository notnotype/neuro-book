/**
 * 内置的进度条与次数点（docs/specs/canon/tags.md 输出 7）画什么：只看组件收到的值项，算比例、亮几个、该不该退成文字。两边的
 * 越界规则与给 Agent 的描述同一条（次数点亮着的取整、限在 0 到总数之间，`shared/tags.ts` 的声明里写着同一个式子）。
 */

import type {TagFieldValue} from "../../tag-kit";

/** 值项里的数：原值是有限的数才算；未知、读不到、不是数的都不算。 */
export function numberOf(value: TagFieldValue | undefined): number | null {
    if (value === undefined || value.unknown === true) return null;
    return typeof value.raw === "number" && Number.isFinite(value.raw) ? value.raw : null;
}

/** 值项有值、却不是数（字段被改成了文字）：组件退成显示那段文字。 */
export const isText = (value: TagFieldValue | undefined): boolean => value !== undefined && value.unknown !== true && value.raw !== null && typeof value.raw !== "number";

export type BarShape =
    /** 有比例：`ratio` 已限在 0 到 1；`over` 是当前值超过了上限（画满，数字照实写）。 */
    | {readonly kind: "ratio"; readonly ratio: number; readonly over: boolean}
    /** 只有当前值、没写上限：不画比例。 */
    | {readonly kind: "no-max"}
    /** 当前值或上限读不到、上限不是正数：比例算不出，轨道画虚线。 */
    | {readonly kind: "unknown"}
    /** 当前值是文字：整条退成文字。 */
    | {readonly kind: "text"};

/** 进度条的样子。`max` 为 null 是没写上限这个属性；写了、值项却没有（还没回来）是 undefined，与读不到同样算不出比例。 */
export function barShape(current: TagFieldValue | undefined, max: TagFieldValue | undefined | null): BarShape {
    if (isText(current)) return {kind: "text"};
    const now = numberOf(current);
    if (max === null) return now === null ? {kind: "unknown"} : {kind: "no-max"};
    const top = numberOf(max);
    if (now === null || top === null || top <= 0) return {kind: "unknown"};
    return {kind: "ratio", ratio: Math.min(Math.max(now / top, 0), 1), over: now > top};
}

/** 次数点亮几个（取整、限在 0 到总数之间）；值读不到或不是数时为 null。 */
export function litPips(value: TagFieldValue | undefined, count: number): number | null {
    const now = numberOf(value);
    return now === null ? null : Math.min(Math.max(Math.floor(now), 0), count);
}

/** 次数点的总数：写了且合规就用写的，否则用声明的缺省 3（属性只交写了的）。 */
export function pipCount(written: string | undefined): number {
    const parsed = written === undefined ? Number.NaN : Number(written);
    return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 12 ? parsed : 3;
}

/** 一排点在这个画法下放不下、要折成“一个点加 亮/总”的个数上限（行内 5、块级 10）。 */
export const PIPS_FOLD_AT = {inline: 5, block: 10} as const;
