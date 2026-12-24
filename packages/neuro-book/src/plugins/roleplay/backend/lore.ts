/**
 * 一轮带哪些设定（docs/specs/roleplay/trial.md 输出 7、19）：分成“固定”与“本轮”两堆。固定的进请求最前面，只看卡、开关与上限，不看
 * 正文，所以换一轮、换版本、换走向都一字不差；其余的都随本轮走。
 */

import {matchLore} from "@notnotype/nb-tavern-card";
import type {LoreBudget, LoreHit, LoreSwitch, TavernCard} from "@notnotype/nb-tavern-card";

export interface LoreChoice {
    readonly steady: readonly LoreHit[];
    readonly moving: readonly LoreHit[];
    readonly dropped: readonly LoreHit[];
    /** 两堆合计的字数。 */
    readonly chars: number;
}

export function chooseLore(card: TavernCard, text: string, budget: LoreBudget, switches: Readonly<Record<string, LoreSwitch>>): LoreChoice {
    // 不给正文：放不下的常驻设定若按触发词补进来，会随正文进出，不能算固定的。
    const constant = card.entries.filter((entry) => entry.constant && entry.enabled && switches[entry.id] !== "off");
    const steady = matchLore(constant, "", {constant: budget.constant, triggered: 0});
    const fixed = new Set(steady.hits.map((hit) => hit.entry.id));
    // 临时启用的用常驻剩下的份额，挤不掉固定的。
    const rest = matchLore(card.entries.filter((entry) => !fixed.has(entry.id)), text, {constant: budget.constant - steady.chars, triggered: budget.triggered}, switches);
    return {steady: steady.hits, moving: rest.hits, dropped: rest.dropped, chars: steady.chars + rest.chars};
}
