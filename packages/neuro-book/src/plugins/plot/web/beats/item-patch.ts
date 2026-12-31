/** 一处设定变化写成条目上的小片、展开后的一行与收起前的核对行（docs/specs/plot/author-ui.md 输出 34、35）。 */

import type {ChangeValue, ChapterPatch} from "../../core/author/chapter-changes";
import type {PlotText} from "../text";
import {beatLocale} from "./beat-text";

export interface PatchLook {
    /** 谁的哪一项。 */
    readonly who: string;
    readonly field: string;
    /** 改前、改后写成字；读不出来的为 null。 */
    readonly before: string | null;
    readonly after: string | null;
    /** 数变大还是变小；不是数、读不出改前时为 null。 */
    readonly trend: "up" | "down" | null;
    /** 两根小柱的高（像素），只有数有。 */
    readonly bars: readonly [number, number] | null;
    /** 小片上的字；为 null 时写“项 改前 改后”。 */
    readonly chip: string | null;
    readonly warn: boolean;
}

const NUMBER = new Intl.NumberFormat("en-US", {useGrouping: false, maximumFractionDigits: 2});
const TEN_THOUSAND = 10_000;
/** 小数至多取到个位（万的四位小数）。 */
const DIGITS_MAX = 4;
/**
 * 改前改后写成字：一万以上写“4.18 万”，一万以下写全数。小数先取两位，两边看着一样时再多取，两边同样多；末尾两边都是 0 的去掉。
 * 差得比个位还小时两边都写全数。英文没有“万”，照写全数。
 */
function numberPair(before: number, after: number, text: PlotText): readonly [string, string] {
    const large = (value: number): boolean => Math.abs(value) >= TEN_THOUSAND;
    const full = [NUMBER.format(before), NUMBER.format(after)] as const;
    if (!beatLocale().startsWith("zh") || (!large(before) && !large(after))) return full;
    const at = (digits: number): readonly string[] => [before, after].filter(large).map((value) => (value / TEN_THOUSAND).toFixed(digits));
    const alike = (digits: number): boolean => large(before) && large(after) && before !== after && at(digits)[0] === at(digits)[1];
    let digits = 2;
    while (digits < DIGITS_MAX && alike(digits)) digits += 1;
    if (alike(digits)) return full;
    while (digits > 0 && at(digits).every((value) => value.endsWith("0"))) digits -= 1;
    const write = (value: number): string => (large(value) ? text("cheat.tenThousand", {value: (value / TEN_THOUSAND).toFixed(digits)}) : NUMBER.format(value));
    return [write(before), write(after)];
}
/** 小片里一段字至多这么长；全文在展开后的一行里。 */
const CHIP_TEXT_MAX = 8;
/** 短到能整个写进小片、又不是一句话。 */
const isShort = (value: string): boolean => [...value].length <= CHIP_TEXT_MAX && !/[，。！？；：“”…,.!?;:]/u.test(value);
const clip = (value: string): string => ([...value].length <= CHIP_TEXT_MAX ? value : `${[...value].slice(0, CHIP_TEXT_MAX).join("")}…`);

const GOAL = {active: "goals.status.active", blocked: "goals.status.blocked", achieved: "goals.status.achieved", abandoned: "goals.status.abandoned"} as const;
const DEGREE = {knows: "cheat.learned.knows", misbelieves: "cheat.learned.misbelieves", suspects: "cheat.learned.suspects", forgot: "cheat.learned.forgot", unaware: "cheat.learned.unaware"} as const;

/** 写的是态度：对某个人的（关系里的一行），或作品自己在人物上声明的“现在的态度”这类字段。 */
export const isAttitude = (patch: ChapterPatch): boolean => patch.path.endsWith("态度");

export function patchLook(patch: ChapterPatch, nameOf: (id: string) => string | null, text: PlotText): PatchLook {
    const written = (value: ChangeValue): string | null => {
        if (value === null || value === "") return null;
        if (typeof value === "number") return NUMBER.format(value);
        if (typeof value === "boolean") return text(value ? "cheat.yes" : "cheat.no");
        if (patch.namespace === "goal" && value in GOAL) return text(GOAL[value as keyof typeof GOAL]);
        return nameOf(value) ?? value;
    };
    // 认不出名字时当作没有这一行，只写哪一项：不露内部编号。
    const element = patch.element === null ? null : (nameOf(patch.element) ?? patch.elementName);
    const base = {who: nameOf(patch.entry) ?? patch.entry, field: patch.label, before: written(patch.before), after: written(patch.after), trend: null, bars: null, chip: null, warn: false} satisfies PatchLook;

    if (typeof patch.before === "number" && typeof patch.after === "number") {
        const top = Math.max(Math.abs(patch.before), Math.abs(patch.after), 1);
        const [before, after] = numberPair(patch.before, patch.after, text);
        const height = (value: number, least: number): number => Math.max(least, Math.round((Math.abs(value) / top) * 10));
        return {...base, before, after, trend: patch.after === patch.before ? null : patch.after < patch.before ? "down" : "up", bars: [height(patch.before, 3), height(patch.after, 2)]};
    }
    // 改前读不出来的数只写哪一项：单写改后的数，看不出是涨是跌。
    if (typeof patch.after === "number") return {...base, after: null, chip: patch.label};
    if (patch.namespace === "know") {
        const degree = patch.degree !== null && patch.degree in DEGREE ? text(DEGREE[patch.degree as keyof typeof DEGREE]) : text("cheat.learned.changed");
        const said = patch.degree === "misbelieves" && patch.belief !== null ? text("fmt.note", {text: patch.belief}) : "";
        return {...base, field: element ?? patch.label, before: null, after: `${degree}${said}`, chip: text("cheat.learned.chip", {degree}), warn: patch.degree === "misbelieves"};
    }
    if (patch.namespace === "goal" && patch.field === "状态") {
        return {...base, chip: text("cheat.goalChip", {status: base.after ?? patch.label}), warn: patch.after === "blocked"};
    }
    if (patch.op === "listAdd" || patch.op === "listRemove") {
        const item = element ?? patch.label;
        return {...base, before: null, after: text(patch.op === "listAdd" ? "cheat.listAdd" : "cheat.listRemove", {item}), chip: text(patch.op === "listAdd" ? "cheat.listAdd" : "cheat.listRemove", {item: clip(item)})};
    }
    const field = element === null ? patch.label : text("cheat.elementField", {item: element, field: patch.label});
    if (isAttitude(patch)) {
        const said = base.after;
        // 整句截断了读不出意思：只说变了，全文在悬停与展开里。
        return {...base, field, before: patch.op === "note" ? null : base.before, chip: said !== null && isShort(said) ? text("cheat.attitudeChip", {value: said}) : text("cheat.attitudeChanged"), warn: patch.op === "note"};
    }
    if (patch.op === "note") return {...base, field, before: null, chip: base.after === null ? patch.label : text("cheat.noteChip", {field: patch.label, value: clip(base.after)})};
    if (base.after === null) return {...base, field, before: null, chip: patch.label};
    if (base.before === null) return {...base, field, chip: text("cheat.noteChip", {field: patch.label, value: clip(base.after)})};
    return {...base, field, before: base.before, after: base.after};
}

/** 小片里的改前改后，长的截断。 */
export const chipValue = (value: string | null): string => (value === null ? "" : clip(value));

/** 改成和原来一样的：再拆时照写着（它可能正是上一次写的那一处），没有变化就不画、不数。 */
export const changesNothing = (patch: ChapterPatch): boolean => patch.op === "set" && patch.before !== null && patch.before === patch.after;
