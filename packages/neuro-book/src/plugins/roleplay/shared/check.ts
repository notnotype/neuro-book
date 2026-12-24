/** 推演要的一次检定（docs/specs/roleplay/trial.md 输出 34、35）：写法已经核对过，界面与服务端共用。 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {parseDice} from "./dice";
import {VisibilitySchema} from "./rules";

const strict = {additionalProperties: false} as const;
export const CHECK_LABEL_MAX = 40;
export const CHECK_STAKES_MAX = 200;

export const CheckSchema = Type.Object({
    /** 检定什么，例如“撬锁”。 */
    label: Type.String(),
    /** 谁来做。 */
    who: Type.String(),
    /** 骰子的写法，一定认得出。 */
    expr: Type.String(),
    /** 成败各会怎样的一句；没有是空串。 */
    stakes: Type.String(),
    visibility: VisibilitySchema,
}, strict);
export type Check = Static<typeof CheckSchema>;

export interface CheckFacts {
    /** 掷什么，不含难度。 */
    readonly dice: string;
    readonly target: {readonly by: string; readonly value: number} | null;
    readonly against: string | null;
    /** 1 有利（多掷取好的），-1 不利，0 平常。 */
    readonly edge: 1 | 0 | -1;
}

/** 从写法里读出难度、对手与奖惩，卡片照它画。 */
export function checkFacts(expr: string): CheckFacts {
    const plan = parseDice(expr);
    if (plan === null) return {dice: expr, target: null, against: null, edge: 0};
    const sum = plan.side.terms.reduce((now, term) => now + (term.kind !== "dice" ? 0 : term.extra !== 0 ? Math.sign(term.extra) : term.keep === null || term.keep.count >= term.count ? 0 : term.keep.high ? 1 : -1), 0);
    return {dice: plan.side.text, target: plan.target === null ? null : {by: plan.target.by, value: plan.target.value}, against: plan.against?.text ?? null, edge: sum > 0 ? 1 : sum < 0 ? -1 : 0};
}
