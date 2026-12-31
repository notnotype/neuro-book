/**
 * 一章讲到的每一拍改了设定里的什么（docs/specs/plot/author-ui.md 输出 34、35）：哪个条目、哪一项、改前与改后，按计划模式算。
 *
 * 补丁自己只写改成什么（`add` 只写差多少），改前的值要在这一拍之前那一刻读；没有先后的拍没有“之前”，这时改前改后都为 null，
 * 界面只写哪一项变了。
 */

import {valueAt} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Patch, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {chapterTellingsView} from "../beats/read";
import {isPositionFailure} from "../change-index";
import {perViewCache} from "../view-cache";

export type ChangeValue = string | number | boolean | null;

export interface ChapterPatch {
    readonly entry: string;
    readonly path: string;
    /** 命名空间与字段 id（`know`、`知情`）：界面按它挑写法。 */
    readonly namespace: string;
    readonly field: string;
    /** 字段的显示名；列表元素的子字段写子字段的。 */
    readonly label: string;
    readonly op: Patch["op"];
    /** 列表里动的是哪一行：知情的知识点、关系的对方、物品。 */
    readonly element: string | null;
    /** 那一行自己写着的名字；行指向条目（知识点、对方）时没有，界面按条目取。 */
    readonly elementName: string | null;
    /** 能写成一个字或数的值；列表、对象与读不出来的为 null。 */
    readonly before: ChangeValue;
    readonly after: ChangeValue;
    /** 知情的一行改后的程度与他以为的。 */
    readonly degree: string | null;
    readonly belief: string | null;
}

export interface ChapterChange {
    readonly change: string;
    readonly patches: readonly ChapterPatch[];
}

const cache = perViewCache<readonly ChapterChange[]>();

export function chapterChanges(view: CanonReadView, chapter: string): readonly ChapterChange[] {
    return cache(view, chapter, () => {
        const seen = new Set<string>();
        return chapterTellingsView(view, chapter).flatMap(({changeId}) => {
            if (seen.has(changeId)) return [];
            seen.add(changeId);
            const change = view.object({kind: "change", id: changeId}) as StoryChange | undefined;
            const patches = (change?.patches ?? []).map((patch) => patchOf(view, changeId, patch));
            return patches.length === 0 ? [] : [{change: changeId, patches}];
        });
    });
}

const scalar = (value: unknown): ChangeValue => {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    const ref = (value as {readonly ref?: unknown} | null | undefined)?.ref;
    return typeof ref === "string" ? ref : null;
};
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** `命名空间.字段[行].子字段`；主文字与名字这些没有命名空间字段的，字段写整段路径。 */
function partsOf(path: string): {readonly namespace: string; readonly field: string; readonly element: string | null; readonly sub: string | null} {
    const found = /^([^.[\]]+)\.([^.[\]]+)(?:\[([^\]]+)\])?(?:\.(.+))?$/u.exec(path);
    return found === null ? {namespace: "", field: path, element: null, sub: null} : {namespace: found[1]!, field: found[2]!, element: found[3] ?? null, sub: found[4] ?? null};
}

function patchOf(view: CanonReadView, change: string, patch: Patch): ChapterPatch {
    const {entry, path} = patch.at;
    const {namespace, field, element, sub} = partsOf(path);
    const declared = view.fields(entry, namespace)?.find((item) => item.id === field);
    const child = sub === null ? undefined : (declared as {readonly item?: readonly {readonly id: string; readonly label: string}[]} | undefined)?.item?.find((item) => item.id === sub);
    const added = (patch.value ?? null) as {readonly id?: unknown} | null;
    const row = element ?? (patch.op === "listRemove" ? text(patch.value) : text(added?.id));
    // 列表加一行、减一行时地址是整个列表，要看的是那一行。
    const target = (patch.op === "listAdd" || patch.op === "listRemove") && row !== null ? `${path}[${row}]` : path;
    const at = (kind: "before" | "after", address = target): unknown => {
        const position: ReadPosition = {kind, change};
        if (isPositionFailure(view.positionKey(position))) return undefined;
        const read = view.entry(entry, position, "planned");
        if (read === null || isPositionFailure(read)) return undefined;
        const found = valueAt(read, address);
        return found === undefined ? undefined : (found as {readonly value?: unknown}).value;
    };
    const after = at("after");
    const line = (typeof after === "object" && after !== null ? after : added) as {readonly 程度?: unknown; readonly 他以为的?: unknown} | null;
    const labelOf = (value: unknown): string | null => text((value as {readonly label?: unknown} | null | undefined)?.label);
    const rowAt = `${namespace}.${field}[${row ?? ""}]`;
    const elementName = row === null || view.object({kind: "entry", id: row}) !== undefined ? null : (labelOf(added) ?? labelOf(at("after", rowAt)) ?? labelOf(at("before", rowAt)));
    const degree = sub === "程度" ? text(patch.value) : text(line?.程度);
    return {
        entry,
        path,
        namespace,
        field,
        label: child?.label ?? declared?.label ?? field,
        op: patch.op,
        element: row,
        elementName,
        before: scalar(at("before")),
        // 语义档记的是一笔话，读回来是没归纳的一串：写这一笔。
        after: patch.op === "note" ? text(patch.value) : (scalar(after) ?? (patch.op === "set" ? scalar(patch.value) : null)),
        degree: namespace === "know" ? degree : null,
        belief: namespace === "know" ? text(line?.他以为的) : null,
    };
}
