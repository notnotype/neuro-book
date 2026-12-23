/**
 * 按触发词挑设定（docs/specs/roleplay/rounds.md 输出 7、8）：只做不分大小写的子串匹配，不执行正则，不递归。同样的文字与设定挑出同样的
 * 结果。界面上的“这一轮会带哪些”与发给主持的是同一次计算。
 */

/** 次要词的四种关系：与任意、与所有、非任意（一个都没有）、非所有（没有凑齐）。 */
export type LoreLogic = "any" | "all" | "none" | "not-all";

export interface LoreEntry {
    readonly id: string;
    readonly name: string;
    readonly keys: readonly string[];
    readonly secondary: readonly string[];
    readonly logic: LoreLogic;
    readonly constant: boolean;
    readonly enabled: boolean;
    /** 大的先留；同级按条目的先后。 */
    readonly priority: number;
    readonly text: string;
}

export interface LoreBudget {
    /** 常驻设定合计至多多少字。 */
    readonly constant: number;
    /** 触发设定合计至多多少字。 */
    readonly triggered: number;
}

export const LORE_BUDGET: LoreBudget = {constant: 15_000, triggered: 10_000};

/** 用户对一条的临时开关：`on` 每轮都带，`off` 不带。 */
export type LoreSwitch = "on" | "off";

export interface LoreHit {
    readonly entry: LoreEntry;
    readonly reason: "constant" | "pinned" | "key";
    /** 文字里出现了的触发词，按条目里的写法。 */
    readonly matched: readonly string[];
}

export interface LoreMatch {
    readonly hits: readonly LoreHit[];
    /** 该带而超出上限、没带的。 */
    readonly dropped: readonly LoreHit[];
    /** 带上的合计字数。 */
    readonly chars: number;
}

function secondaryHolds(entry: LoreEntry, lower: string): boolean {
    if (entry.secondary.length === 0) return true;
    const present = entry.secondary.filter((word) => lower.includes(word.toLowerCase())).length;
    switch (entry.logic) {
        case "any": return present > 0;
        case "all": return present === entry.secondary.length;
        case "none": return present === 0;
        case "not-all": return present < entry.secondary.length;
    }
}

export function matchLore(entries: readonly LoreEntry[], text: string, budget: LoreBudget = LORE_BUDGET, switches: Readonly<Record<string, LoreSwitch>> = {}): LoreMatch {
    const lower = text.toLowerCase();
    const wanted: LoreHit[] = [];
    for (const entry of entries) {
        const choice = Object.hasOwn(switches, entry.id) ? switches[entry.id] : undefined;
        if (choice === "off" || (choice === undefined && !entry.enabled) || entry.text.trim() === "") continue;
        const matched = entry.keys.filter((key) => key !== "" && lower.includes(key.toLowerCase()));
        if (choice === "on") wanted.push({entry, reason: "pinned", matched});
        else if (entry.constant) wanted.push({entry, reason: "constant", matched});
        else if (matched.length > 0 && secondaryHolds(entry, lower)) wanted.push({entry, reason: "key", matched});
    }
    // sort 是稳定的：同级保持条目的先后。
    wanted.sort((a, b) => b.entry.priority - a.entry.priority);
    const left = {constant: budget.constant, triggered: budget.triggered};
    const take = (hit: LoreHit, pool: "constant" | "triggered"): boolean => {
        if (hit.entry.text.length > left[pool]) return false;
        left[pool] -= hit.entry.text.length;
        return true;
    };
    const hits: LoreHit[] = [];
    const dropped: LoreHit[] = [];
    for (const hit of wanted) {
        // 常驻的放不下时，触发到了就再按触发的试一次。
        const kept = hit.reason === "key" ? take(hit, "triggered") : take(hit, "constant") || (hit.matched.length > 0 && take(hit, "triggered"));
        (kept ? hits : dropped).push(hit);
    }
    return {hits, dropped, chars: hits.reduce((sum, hit) => sum + hit.entry.text.length, 0)};
}
