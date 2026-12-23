/**
 * 同一个条目在两个位置上的差别（docs/specs/canon/author-ui.md 的“双章对比”）：输入是两次 `entry` 读取的结果，纯函数，不读世界、
 * 不算剧情。哪个字段叫什么、值怎么写归界面，这里只给出按模块分好的行、两侧的值与变没变。
 */

import type {EntryView, FieldDeclaration, FieldState} from "@notnotype/nb-canon/schema";

/** 一侧：`entry` 读取里对比要的那几项。`view` 为 null 是这个位置上没有这个条目。 */
export interface EntryDiffSide {
    readonly view: EntryView | null;
    readonly declarations?: Readonly<Record<string, readonly FieldDeclaration[]>>;
}

/** 一格：这一侧没有这个字段（模块还没启用、条目不在）、有字段但值未知、有值。 */
export type EntryDiffCell =
    | {readonly kind: "absent"}
    | {readonly kind: "unknown"}
    | {readonly kind: "value"; readonly value: unknown; readonly changedAt?: FieldState["changedAt"]};

export interface EntryDiffRow {
    /** `<命名空间>.<字段>`；基本信息的行是 `name`、`aliases`、`summary`。 */
    readonly path: string;
    /** 字段的显示名；声明与状态里都没有名字时为 null，由界面给说法，不把字段 id 露给作者。 */
    readonly label: string | null;
    readonly declaration?: FieldDeclaration;
    readonly before: EntryDiffCell;
    readonly after: EntryDiffCell;
    readonly changed: boolean;
    /** 两侧都是数时的差（后减前）；没变时没有。 */
    readonly delta?: number;
}

export interface EntryDiffGroup {
    /** 命名空间；基本信息是空串。 */
    readonly namespace: string;
    /** 模块类型 id；基本信息是空串。 */
    readonly type: string;
    readonly rows: readonly EntryDiffRow[];
}

export interface EntryDiff {
    readonly groups: readonly EntryDiffGroup[];
    /** 变了的行数。 */
    readonly changed: number;
    readonly total: number;
    /** 条目的正文（文字块）两侧不同；正文不逐块对比，界面写一句。 */
    readonly textChanged: boolean;
}

const ABSENT: EntryDiffCell = {kind: "absent"};

/** 写法与键的先后无关的比较：同一份数据两次读取，对象的键序可能不同。 */
function same(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) return true;
    if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    const a = left as Record<string, unknown>;
    const b = right as Record<string, unknown>;
    const keys = Object.keys(a).filter((key) => a[key] !== undefined);
    return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length && keys.every((key) => key in b && same(a[key], b[key]));
}

function cellOf(state: FieldState | undefined): EntryDiffCell {
    if (state === undefined) return ABSENT;
    const changedAt = state.changedAt === undefined ? {} : {changedAt: state.changedAt};
    // 还没归纳的语义档：起点与之后记了几句就是它此刻的样子，多记一句也算变了。
    if (state.notReduced === true && state.unreduced !== undefined) return {kind: "value", value: {notReduced: true, ...state.unreduced}, ...changedAt};
    return state.value === null || state.value === undefined ? {kind: "unknown"} : {kind: "value", value: state.value, ...changedAt};
}

function rowOf(path: string, label: string | null, before: EntryDiffCell, after: EntryDiffCell, declaration?: FieldDeclaration): EntryDiffRow {
    const both = before.kind === "value" && after.kind === "value";
    const changed = both ? !same(before.value, after.value) : before.kind !== after.kind;
    const delta = both && changed && typeof before.value === "number" && typeof after.value === "number" ? after.value - before.value : undefined;
    return {path, label, before, after, changed, ...(declaration === undefined ? {} : {declaration}), ...(delta === undefined ? {} : {delta})};
}

const present = (value: unknown): EntryDiffCell => ({kind: "value", value});

/**
 * 两个位置之间的差别；`before` 是基准，`after` 是对照。模块按 `after` 的先后排，只在 `before` 里有的排在后面；字段按声明的先后，
 * 声明里没有而状态里有的排在后面（同条目页的字段表）。两侧都没有值的字段照列：“都未知”也是看得见的结论。
 */
export function diffEntryBetweenChapters(before: EntryDiffSide, after: EntryDiffSide): EntryDiff {
    const basic: EntryDiffRow[] = (["name", "aliases", "summary"] as const).map((field) => rowOf(
        field,
        null,
        before.view === null ? ABSENT : present(before.view[field]),
        after.view === null ? ABSENT : present(after.view[field]),
    ));
    const spaces = [...new Set([...Object.keys(after.view?.namespaces ?? {}), ...Object.keys(before.view?.namespaces ?? {})])];
    const groups: EntryDiffGroup[] = [{namespace: "", type: "", rows: basic}];
    for (const namespace of spaces) {
        const left = before.view?.namespaces[namespace];
        const right = after.view?.namespaces[namespace];
        // 声明随模块走，两侧同一份；只有一侧带了就用那一侧的。
        const declarations = after.declarations?.[namespace] ?? before.declarations?.[namespace] ?? [];
        const known = new Set([...Object.keys(right?.fields ?? {}), ...Object.keys(left?.fields ?? {})]);
        const declared = declarations.map((declaration) => declaration.id).filter((id) => known.has(id));
        const rows = [...declared, ...[...known].filter((id) => !declared.includes(id))].map((field) => {
            const declaration = declarations.find((candidate) => candidate.id === field);
            const label = declaration?.label ?? right?.fields[field]?.label ?? left?.fields[field]?.label ?? null;
            return rowOf(`${namespace}.${field}`, label, cellOf(left?.fields[field]), cellOf(right?.fields[field]), declaration);
        });
        if (rows.length > 0) groups.push({namespace, type: (right ?? left)?.type ?? "", rows});
    }
    const rows = groups.flatMap((group) => group.rows);
    return {groups, changed: rows.filter((row) => row.changed).length, total: rows.length, textChanged: before.view !== null && after.view !== null && !same(before.view.text, after.view.text)};
}
