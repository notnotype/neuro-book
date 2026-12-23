/**
 * 双章对比（docs/specs/canon/author-ui.md 的“双章对比”）的纯逻辑：两个锚怎么移、两侧的值怎么写。差别本身由 `diffEntryBetweenChapters`
 * 算（`shared/entry-diff.ts`），这里只把它写成给作者看的行。
 */

import {displayText} from "@notnotype/nb-canon/schema";

import type {EntryDiff, EntryDiffCell, EntryDiffRow} from "../shared/entry-diff";
import type {BandNode} from "./components/entry-page/timeline-band";
import {fallbackFieldName} from "./field-names";
import {INITIAL_POSITION, positionFromValue} from "./positions";
import type {CanonBoundText, ChapterRef} from "./positions";
import {fieldValueText, shownValue} from "./rows";

/** 两个锚：都是 `positionValue` 的写法；基准总在对照之前。 */
export interface CompareAnchors {
    readonly base: string;
    readonly target: string;
}

/** 一处位置的先后：“最初”最前，一章的开头在它的末尾之前；认不出的位置当作最前。 */
export function positionOrder(value: string, chapters: readonly ChapterRef[]): number {
    const picked = positionFromValue(value);
    if (picked === null || picked.kind === "initial") return -1;
    const index = chapters.findIndex((chapter) => chapter.id === picked.chapter);
    return index < 0 ? -1 : index * 2 + (picked.edge === "start" ? 0 : 1);
}

/** 缺省的基准：对照之前最近一章有变动的，没有就是“最初”。打开对比先看到的就是最近那一次变了什么。 */
export function defaultBase(target: string, nodes: readonly BandNode[], chapters: readonly ChapterRef[]): string {
    const at = positionOrder(target, chapters);
    return nodes.filter((node) => node.count > 0 && positionOrder(node.value, chapters) < at).at(-1)?.value ?? INITIAL_POSITION;
}

/**
 * 在时光带上点了一处：在基准之前移基准，在对照之后移对照，落在中间移离它近的那个（一样近移对照，看到的是更早的样子）。
 * 点在锚自己身上不动。
 */
export function moveAnchor(anchors: CompareAnchors, value: string, chapters: readonly ChapterRef[]): CompareAnchors {
    const at = positionOrder(value, chapters);
    const base = positionOrder(anchors.base, chapters);
    const target = positionOrder(anchors.target, chapters);
    if (at === base || at === target) return anchors;
    if (at < base) return {...anchors, base: value};
    if (at > target) return {...anchors, target: value};
    return at - base < target - at ? {...anchors, base: value} : {...anchors, target: value};
}

/** 在下拉里直接选两处：选反了就对调，选成同一处不动。 */
export function chooseAnchors(anchors: CompareAnchors, next: Partial<CompareAnchors>, chapters: readonly ChapterRef[]): CompareAnchors {
    const chosen = {...anchors, ...next};
    const base = positionOrder(chosen.base, chapters);
    const target = positionOrder(chosen.target, chapters);
    if (base === target) return anchors;
    return base < target ? chosen : {base: chosen.target, target: chosen.base};
}

/** 一侧的一格：一句话，或列表的各项（与另一侧相比多出、少了、改了的那几项另标）。 */
export interface CompareCell {
    readonly text: string;
    /** 没有值：未知、那时还没有这一项。写成淡色。 */
    readonly empty: boolean;
    readonly items?: readonly {readonly key: string; readonly text: string; readonly mark: "same" | "gone" | "added" | "changed"}[];
}

export interface CompareRow {
    readonly path: string;
    readonly label: string;
    readonly before: CompareCell;
    readonly after: CompareCell;
    readonly changed: boolean;
    /** 差别的一句：数的加减、列表多了少了几项，或“变了”；没变时为空串。 */
    readonly note: string;
    /** 数变大、变小；别的差别是 `none`。 */
    readonly trend: "up" | "down" | "none";
}

export interface CompareGroup {
    readonly namespace: string;
    /** 模块类型 id；名字与简介那一组是空串。 */
    readonly type: string;
    readonly label: string;
    readonly changed: number;
    readonly rows: readonly CompareRow[];
}

export interface CompareNames {
    /** 模块类型的显示名。 */
    readonly module: (type: string) => string;
    readonly before: Readonly<Record<string, string>>;
    readonly after: Readonly<Record<string, string>>;
}

interface Item {
    readonly key: string;
    readonly text: string;
}

function itemsOf(cell: EntryDiffCell): readonly Item[] | null {
    if (cell.kind !== "value" || !Array.isArray(cell.value)) return null;
    return (cell.value as readonly unknown[]).map((item, index) => {
        const id = typeof item === "object" && item !== null ? (item as {readonly id?: unknown}).id : item;
        return {key: id === undefined ? String(index) : String(id), text: displayText([item])};
    });
}

function cellOf(cell: EntryDiffCell, row: EntryDiffRow, other: EntryDiffCell, side: "before" | "after", names: Readonly<Record<string, string>>, text: CanonBoundText): CompareCell {
    if (cell.kind === "absent") return {text: text("compare.absent"), empty: true};
    if (cell.kind === "unknown") return {text: text("value.unknown"), empty: true};
    const items = itemsOf(cell);
    if (items === null) {
        const shown = fieldValueText(cell.value, row.declaration, text, names);
        return {text: shown === "" ? text("compare.empty") : shown, empty: shown === ""};
    }
    if (items.length === 0) return {text: text("compare.empty"), empty: true};
    const there = new Map((itemsOf(other) ?? []).map((item) => [item.key, item.text]));
    const raw = new Map(other.kind === "value" && Array.isArray(other.value) ? (itemsOf(other) ?? []).map((item, index) => [item.key, JSON.stringify((other.value as readonly unknown[])[index])]) : []);
    return {
        text: "",
        empty: false,
        items: items.map((item, index) => ({
            ...item,
            mark: !there.has(item.key) ? (side === "before" ? "gone" : "added") : raw.get(item.key) === JSON.stringify((cell.value as readonly unknown[])[index]) ? "same" : "changed",
        })),
    };
}

function noteOf(row: EntryDiffRow, before: CompareCell, after: CompareCell, text: CanonBoundText): string {
    if (!row.changed) return "";
    if (row.delta !== undefined) {
        const shown = shownValue(Math.abs(row.delta), text);
        const signed = `${row.delta < 0 ? "−" : "+"}${shown}`;
        return row.declaration?.unit === undefined ? signed : `${signed} ${row.declaration.unit}`;
    }
    const added = (after.items ?? []).filter((item) => item.mark === "added").length;
    const gone = (before.items ?? []).filter((item) => item.mark === "gone").length;
    const parts = [...(added > 0 ? [text("compare.added", {count: added})] : []), ...(gone > 0 ? [text("compare.gone", {count: gone})] : [])];
    if (parts.length > 0) return parts.join(text("gallery.join"));
    return row.before.kind !== "value" ? text("compare.appeared") : row.after.kind !== "value" ? text("compare.lost") : text("compare.changed");
}

const BASIC = {name: "entry.nameLabel", aliases: "entry.aliases", summary: "entry.summaryLabel"} as const;

/** 差别写成各组的行。 */
export function compareGroups(diff: EntryDiff, names: CompareNames, text: CanonBoundText): readonly CompareGroup[] {
    return diff.groups.map((group) => ({
        namespace: group.namespace,
        type: group.namespace === "" ? "" : group.type,
        label: group.namespace === "" ? text("compare.basic") : names.module(group.type),
        changed: group.rows.filter((row) => row.changed).length,
        rows: group.rows.map((row) => {
            const before = cellOf(row.before, row, row.after, "before", names.before, text);
            const after = cellOf(row.after, row, row.before, "after", names.after, text);
            return {
                path: row.path,
                label: group.namespace === "" ? text(BASIC[row.path as keyof typeof BASIC]) : (row.label ?? fallbackFieldName(row.path, text)),
                before,
                after,
                changed: row.changed,
                note: noteOf(row, before, after, text),
                trend: row.delta === undefined ? "none" as const : row.delta > 0 ? "up" as const : "down" as const,
            };
        }),
    }));
}
