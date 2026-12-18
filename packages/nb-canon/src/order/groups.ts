/**
 * 同时组（docs/specs/canon/model.md 输出 42）：时间说法里写成“同时”的剧情变更连起来的一组。同时组不是对象，不存，只在比较时起作用：
 * 讲述主序里组内各拍算同一个先后，取组里键最小那一拍；因果边在组内不比先后；“先后与时间对不上”同一组的两件不比。
 *
 * 判据照字面：说法是 `after`，`edge` 缺省或 `"start"`，`gap` 不是 `{word}` 且 `min`、`max` 都显式写成 0（缺省的不算，词表映射到零的词
 * 也不算），`of` 指的变更在线视图里有先后、不是 `undone`。连通分量里只有两端都有先后、不是 `undone` 的变更。
 */

import {compareIds} from "../core/ids";
import type {StoryChange} from "../core/schema";
import {ChangesMemo} from "./changes-memo";

export interface TimeGroups {
    /** 变更所在组的代表 id；不在任何组（没有同时说法）时为 undefined。 */
    groupOf(id: string): string | undefined;
    /** 变更在讲述主序里用的比较值：所在组里键最小那一拍的 `[键, id]`；不在组里就是它自己。变更没有键时为 null。 */
    ordinal(id: string): Ordinal | null;
}

/** 键与 id 一起：键相同（只作兜底）时按 id 的数值部分。 */
export interface Ordinal {
    readonly key: string;
    readonly id: string;
}

export function compareOrdinals(a: Ordinal, b: Ordinal): number {
    if (a.key !== b.key) return a.key < b.key ? -1 : 1;
    return compareIds(a.id, b.id);
}

/** 一条说法是不是写成“同时”：起点对起点、间隔恰为零的 `after`。返回 `of`。 */
function simultaneousWith(change: StoryChange): string[] {
    const found: string[] = [];
    for (const statement of change.when ?? []) {
        if (statement.kind !== "after" || (statement.edge !== undefined && statement.edge !== "start")) continue;
        const gap = statement.gap;
        if (gap === undefined || "word" in gap || gap.min !== 0 || gap.max !== 0) continue;
        found.push(statement.of);
    }
    return found;
}

const MEMO = new ChangesMemo<TimeGroups>();

/** 时间组；同一份变更内容一次写入里不重算（`ChangesMemo`），返回的对象只读，别改。 */
export function timeGroups(changes: ReadonlyMap<string, StoryChange>): TimeGroups {
    return MEMO.get(changes, [], computeTimeGroups);
}

function computeTimeGroups(changes: ReadonlyMap<string, StoryChange>): TimeGroups {
    const parent = new Map<string, string>();
    const find = (id: string): string => {
        let root = id;
        while (parent.get(root) !== root) root = parent.get(root)!;
        // 路径压缩。
        for (let node = id; node !== root;) {
            const next = parent.get(node)!;
            parent.set(node, root);
            node = next;
        }
        return root;
    };
    const eligible = (change: StoryChange | undefined): change is StoryChange => change !== undefined && change.at !== undefined && change.status !== "undone";
    for (const change of changes.values()) {
        if (!eligible(change)) continue;
        for (const other of simultaneousWith(change)) {
            if (other === change.id || !eligible(changes.get(other))) continue;
            for (const id of [change.id, other]) if (!parent.has(id)) parent.set(id, id);
            const [a, b] = [find(change.id), find(other)];
            if (a !== b) parent.set(a, b);
        }
    }
    const minimum = new Map<string, Ordinal>();
    for (const id of parent.keys()) {
        const change = changes.get(id)!;
        const root = find(id);
        const candidate: Ordinal = {key: change.at!, id};
        const known = minimum.get(root);
        if (known === undefined || compareOrdinals(candidate, known) < 0) minimum.set(root, candidate);
    }
    return {
        groupOf: (id) => (parent.has(id) ? find(id) : undefined),
        ordinal(id) {
            const change = changes.get(id);
            if (change?.at === undefined) return null;
            return parent.has(id) ? minimum.get(find(id))! : {key: change.at, id};
        },
    };
}
