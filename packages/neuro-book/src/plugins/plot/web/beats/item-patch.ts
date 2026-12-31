/** 一处设定变化写成条目上的小片、展开后的一行与收起前的核对行（docs/specs/plot/author-ui.md 输出 34、35）。 */

import type {ChangeValue, ChapterPatch} from "../../core/author/chapter-changes";
import type {PlotText} from "../text";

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
/** 上千的写成 k：小片只有几十像素宽，差不到一千时照写，不然改前改后看着一样。 */
const compact = (value: number, apart: number): string => (Math.abs(value) >= 1000 && apart >= 1000 ? `${NUMBER.format(Math.round(value / 100) / 10)}k` : NUMBER.format(value));
/** 小片里一段字至多这么长；全文在展开后的一行里。 */
const CHIP_TEXT_MAX = 8;
const clip = (value: string): string => ([...value].length <= CHIP_TEXT_MAX ? value : `${[...value].slice(0, CHIP_TEXT_MAX).join("")}…`);

const GOAL = {active: "goals.status.active", blocked: "goals.status.blocked", achieved: "goals.status.achieved", abandoned: "goals.status.abandoned"} as const;
const DEGREE = {knows: "cheat.learned.knows", misbelieves: "cheat.learned.misbelieves", suspects: "cheat.learned.suspects", forgot: "cheat.learned.forgot", unaware: "cheat.learned.unaware"} as const;

export function patchLook(patch: ChapterPatch, nameOf: (id: string) => string | null, text: PlotText): PatchLook {
    const written = (value: ChangeValue): string | null => {
        if (value === null || value === "") return null;
        if (typeof value === "number") return NUMBER.format(value);
        if (typeof value === "boolean") return text(value ? "cheat.yes" : "cheat.no");
        if (patch.namespace === "goal" && value in GOAL) return text(GOAL[value as keyof typeof GOAL]);
        return nameOf(value) ?? value;
    };
    const element = patch.element === null ? null : (nameOf(patch.element) ?? patch.element);
    const base = {who: nameOf(patch.entry) ?? patch.entry, field: patch.label, before: written(patch.before), after: written(patch.after), trend: null, bars: null, chip: null, warn: false} satisfies PatchLook;

    if (typeof patch.before === "number" && typeof patch.after === "number") {
        const top = Math.max(Math.abs(patch.before), Math.abs(patch.after), 1);
        const apart = Math.abs(patch.after - patch.before);
        const height = (value: number, least: number): number => Math.max(least, Math.round((Math.abs(value) / top) * 10));
        return {...base, before: compact(patch.before, apart), after: compact(patch.after, apart), trend: patch.after === patch.before ? null : patch.after < patch.before ? "down" : "up", bars: [height(patch.before, 3), height(patch.after, 2)]};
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
    if (patch.op === "note") return {...base, field, before: null, chip: base.after === null ? patch.label : text("cheat.noteChip", {field: patch.label, value: clip(base.after)}), warn: patch.path.endsWith("态度")};
    if (base.after === null) return {...base, field, before: null, chip: patch.label};
    if (base.before === null) return {...base, field, chip: text("cheat.noteChip", {field: patch.label, value: clip(base.after)})};
    return {...base, field, before: base.before, after: base.after};
}

/** 小片里的改前改后，长的截断。 */
export const chipValue = (value: string | null): string => (value === null ? "" : clip(value));
