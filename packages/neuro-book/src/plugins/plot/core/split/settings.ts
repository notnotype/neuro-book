/**
 * 拆出来的设定变化怎样落到补丁上（docs/specs/plot/split.md 输出 5、6）。
 *
 * 知情与关系是以条目为键的列表：那一行还没有时要“加一行”，有了要“改那一行”，写反了内核不认，变化就没了。有没有取决于这条节拍前面的几条，
 * 而它们会改、会删、会插进新的。所以存着、比较时一律当成“改那一行”（`plainPatches`），写入时再照章里此刻的先后决定用哪种（`fitPatches`），
 * 整章重排一遍；意思不变，只换写法。
 *
 * 值与现在一样的也照写：现在的值可能正是这条节拍自己上次写的，或者来自前面一条随后会删掉的。
 */

import type {Patch, StoryChange} from "@notnotype/nb-canon/schema";

/** 当成一行一行改的列表：知情与关系。别的列表拆分不碰。 */
const LISTS = new Set(["know.知情", "rel.关系"]);
/** 一笔一笔往下记的子字段。 */
const NOTED = new Set(["态度"]);
const ROW = /^([^.[\]]+\.[^.[\]]+)\[([^\]]+)\]\.(.+)$/u;

interface RowPatch {
    /** `条目|know.知情[秘密]`。 */
    readonly row: string;
    readonly list: string;
    readonly id: string;
    /** 加一行、去一行时为 null。 */
    readonly sub: string | null;
}

function rowPatch(patch: Pick<Patch, "op" | "at" | "value">): RowPatch | null {
    const {entry, path} = patch.at;
    if (LISTS.has(path) && (patch.op === "listAdd" || patch.op === "listRemove")) {
        const id = patch.op === "listRemove" ? patch.value : (patch.value as {readonly id?: unknown} | null)?.id;
        return typeof id === "string" ? {row: `${entry}|${path}[${id}]`, list: path, id, sub: null} : null;
    }
    const found = ROW.exec(path);
    return found === null || !LISTS.has(found[1]!) ? null : {row: `${entry}|${found[1]!}[${found[2]!}]`, list: found[1]!, id: found[2]!, sub: found[3]!};
}

/** 一处设定的名字：作者去掉过哪一处、两条节拍是不是改了同一处，都按它认。知情的一行是一处：程度与误会成什么分不开。 */
export function settingKey(patch: Pick<Patch, "op" | "at" | "value">): string {
    const row = rowPatch(patch);
    return row === null ? `${patch.at.entry}|${patch.at.path}` : row.list === "know.知情" || row.sub === null ? row.row : `${row.row}.${row.sub}`;
}

/** 一处补丁里由拆分写的三项；`basis`、`version` 这些是内核存进去时补的。新旧补丁要比较，两边都先过这里。 */
export const barePatch = ({op, at, value}: Pick<Patch, "op" | "at" | "value">): {readonly op: Patch["op"]; readonly at: Patch["at"]; readonly value: Patch["value"] | null} => ({op, at, value: value ?? null});

/** 一律写成“改那一行”。 */
export function plainPatches(patches: readonly Patch[]): Patch[] {
    return patches.flatMap((patch): Patch[] => {
        const row = patch.op === "listAdd" ? rowPatch(patch) : null;
        if (row === null) return [structuredClone(patch)];
        return Object.entries(patch.value as Readonly<Record<string, unknown>>).filter(([key, value]) => key !== "id" && value !== null).map(([sub, value]) => ({op: NOTED.has(sub) ? "note" as const : "set" as const, at: {entry: patch.at.entry, path: `${row.list}[${row.id}].${sub}`}, value: value as Patch["value"]}));
    });
}

/** 照此刻有哪几行写成补丁，并把 `there` 推到这几处之后。 */
export function fitPatches(plain: readonly Patch[], there: Map<string, boolean>): Patch[] {
    const added = new Map<string, Record<string, unknown>>();
    return plain.flatMap((patch): Patch[] => {
        const row = rowPatch(patch);
        if (row === null) return [patch];
        if (row.sub === null) {
            there.set(row.row, patch.op === "listAdd");
            return [patch];
        }
        const open = added.get(row.row);
        if (open !== undefined && !(row.sub in open)) {
            open[row.sub] = patch.value;
            return [];
        }
        if (there.get(row.row) !== false) return [patch];
        const value: Record<string, unknown> = {id: row.id, [row.sub]: patch.value};
        added.set(row.row, value);
        there.set(row.row, true);
        return [{op: "listAdd", at: {entry: patch.at.entry, path: row.list}, value: value as Patch["value"]}];
    });
}

/** 不改写法，只把 `there` 推到这几处之后。 */
export function advance(patches: readonly Patch[], there: Map<string, boolean>): void {
    for (const patch of patches) {
        const row = rowPatch(patch);
        if (row !== null && row.sub === null) there.set(row.row, patch.op === "listAdd");
    }
}

/** 照此刻有哪几行，这几处里有内核不认的：加一行已经有的，或改一行没有的。 */
export function isBroken(patches: readonly Patch[], there: ReadonlyMap<string, boolean>): boolean {
    const now = new Map(there);
    return patches.some((patch) => {
        const row = rowPatch(patch);
        if (row === null || patch.op === "listRemove") return false;
        const wrong = row.sub === null ? now.get(row.row) === true : now.get(row.row) === false;
        advance([patch], now);
        return wrong;
    });
}

/** 这几处补丁动到的列表行。 */
export const rowsIn = (patches: readonly Patch[]): string[] => [...new Set(patches.flatMap((patch) => rowPatch(patch)?.row ?? []))];

/** 列表行的名字拆回条目、列表与键，核对时按它读现值。 */
export function rowAddress(row: string): {readonly entry: string; readonly namespace: string; readonly field: string; readonly id: string} {
    const [, entry, namespace, field, id] = /^(.+)\|([^.|]+)\.([^.[]+)\[(.+)\]$/u.exec(row)!;
    return {entry: entry!, namespace: namespace!, field: field!, id: id!};
}

/**
 * 这一章开头有哪几行。章里第一个动它的若是“加一行”，那时就还没有；已知那时没有的以已知的为准。其余当作有。
 * `beats` 按故事里的先后。
 */
export function rowsBefore(beats: readonly Pick<StoryChange, "patches">[], known: readonly {readonly row: string; readonly there: boolean}[]): Map<string, boolean> {
    const there = new Map(known.map((item) => [item.row, item.there] as const));
    const seen = new Set<string>();
    for (const {patches} of beats) for (const patch of patches) {
        const row = rowPatch(patch)?.row;
        if (row === undefined || seen.has(row)) continue;
        seen.add(row);
        if (patch.op === "listAdd") there.set(row, false);
    }
    return there;
}
