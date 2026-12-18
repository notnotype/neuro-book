/**
 * 全书剧情变更的先后键排好的数组（docs/specs/canon/revisions.md 输出 26）：`[键, 变更 id]`，键相同时（只作兜底）按 id 的数值
 * 部分。键空间是全书一个，不分世界线，所以这里放所有线的变更。就地改的落点要“全书里比 X 大的最小键”，生成新键也只看上下邻居。
 *
 * 写时复制：`with`、`without` 返回新的索引，旧的不变（发布进行中的读取看到之前的完整版本）。数组是按键排序的平铺数组，二分查找；
 * 一次发布最多改几条，复制整张数组（2 万项）远小于一次发布的其余代价。
 */

import {compareIds} from "../core/ids";
import type {StoryChange} from "../core/schema";

export type KeyEntry = readonly [key: string, change: string];

function compareEntries(a: KeyEntry, b: KeyEntry): number {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    return compareIds(a[1], b[1]);
}

export class KeyIndex {
    readonly #entries: readonly KeyEntry[];

    private constructor(entries: readonly KeyEntry[]) {
        this.#entries = entries;
    }

    static from(changes: Iterable<Pick<StoryChange, "id" | "at">>): KeyIndex {
        const entries: KeyEntry[] = [];
        for (const change of changes) if (change.at !== undefined) entries.push([change.at, change.id]);
        return new KeyIndex(entries.sort(compareEntries));
    }

    get size(): number {
        return this.#entries.length;
    }

    get entries(): readonly KeyEntry[] {
        return this.#entries;
    }

    /** 第一个键不小于 `key` 的下标（键相同的一段里的第一个）。 */
    #lower(key: string): number {
        let low = 0;
        let high = this.#entries.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (this.#entries[middle]![0] < key) low = middle + 1;
            else high = middle;
        }
        return low;
    }

    /** 第一个键大于 `key` 的下标。 */
    #upper(key: string): number {
        let low = 0;
        let high = this.#entries.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (this.#entries[middle]![0] <= key) low = middle + 1;
            else high = middle;
        }
        return low;
    }

    /** 第 `index` 项；越界返回 undefined。 */
    at(index: number): KeyEntry | undefined {
        return this.#entries[index];
    }

    /** 键不大于 `key` 的项数，也是第一个键大于 `key` 的下标。 */
    upperBound(key: string): number {
        return this.#upper(key);
    }

    /** 键小于 `key` 的项数，也是第一个键不小于 `key` 的下标。 */
    lowerBound(key: string): number {
        return this.#lower(key);
    }

    /** 已经有变更用这个键（`order-taken` 的判据）；返回其中一条的 id。 */
    holder(key: string): string | undefined {
        const index = this.#lower(key);
        const found = this.#entries[index];
        return found !== undefined && found[0] === key ? found[1] : undefined;
    }

    /** 全书里比 `key` 小的最大键；没有时为 null。 */
    prev(key: string): string | null {
        const index = this.#lower(key);
        return index === 0 ? null : this.#entries[index - 1]![0];
    }

    /** 全书里比 `key` 大的最小键；没有时为 null。 */
    next(key: string): string | null {
        return this.#entries[this.#upper(key)]?.[0] ?? null;
    }

    with(change: Pick<StoryChange, "id" | "at">): KeyIndex {
        if (change.at === undefined) return this;
        const entry: KeyEntry = [change.at, change.id];
        const entries = [...this.#entries];
        let low = 0;
        let high = entries.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (compareEntries(entries[middle]!, entry) < 0) low = middle + 1;
            else high = middle;
        }
        entries.splice(low, 0, entry);
        return new KeyIndex(entries);
    }

    without(change: Pick<StoryChange, "id" | "at">): KeyIndex {
        if (change.at === undefined) return this;
        let index = this.#lower(change.at);
        while (index < this.#entries.length && this.#entries[index]![0] === change.at) {
            if (this.#entries[index]![1] === change.id) {
                const entries = [...this.#entries];
                entries.splice(index, 1);
                return new KeyIndex(entries);
            }
            index += 1;
        }
        return this;
    }

    /** 换一条变更的键：先去旧的再放新的。 */
    replace(before: Pick<StoryChange, "id" | "at">, after: Pick<StoryChange, "id" | "at">): KeyIndex {
        return before.at === after.at ? this : this.without(before).with(after);
    }

    /**
     * 一次换掉多项：`removed` 里的 `[键, id]` 去掉，`added` 里的放进去。局部重键一次改几百条，逐项复制整张数组太贵，这里重排一次。
     * `removed` 里不存在的项忽略。
     */
    updated(removed: readonly KeyEntry[], added: readonly KeyEntry[]): KeyIndex {
        if (removed.length === 0 && added.length === 0) return this;
        const gone = new Set(removed.map(([key, id]) => `${key}\u0000${id}`));
        const kept = gone.size === 0 ? this.#entries : this.#entries.filter(([key, id]) => !gone.has(`${key}\u0000${id}`));
        // 留下的本来就有序：只排新放的几项再归并，不把整张数组（2 万项）重排。
        const fresh = [...added].sort(compareEntries);
        const merged: KeyEntry[] = [];
        let [left, right] = [0, 0];
        while (left < kept.length && right < fresh.length) merged.push(compareEntries(kept[left]!, fresh[right]!) <= 0 ? kept[left++]! : fresh[right++]!);
        while (left < kept.length) merged.push(kept[left++]!);
        while (right < fresh.length) merged.push(fresh[right++]!);
        return new KeyIndex(merged);
    }
}
