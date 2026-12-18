/**
 * 一次写入里同一份剧情变更反复被拿去算时间组与讲述主序（排先后、因果检查、核对点缺省位置、引擎、时间状态各算一遍，各自按
 * 当时的变更表整遍重算），这里按“变更表的内容”记住最近几次的结果，内容没变就直接给上一次的。
 *
 * 判相同的依据是每一条变更对象的引用相同，不是表对象相同：世界数据里的变更对象写入以后深冻结、只换不改（改了就是新对象），
 * 所以引用相同就是内容相同；而表本身在一次发布里会被反复地加、换（`tables.changes`），不能按表对象记。判一次是 O(n) 的引用比较，
 * 比重算时间组与主序的整遍并查集与排序便宜得多。
 *
 * 记下的是调用时那张表的一份拷贝，计算也在拷贝上做：结果里闭包着的表不会因为调用方之后又改了它的表而变。
 * 前提：放进表里的 `StoryChange` 对象调用方不就地修改（改了不换对象，这里认不出来）。
 */

import type {StoryChange} from "../core/schema";

interface Slot<T> {
    readonly snapshot: ReadonlyMap<string, StoryChange>;
    readonly extra: readonly unknown[];
    readonly value: T;
}

export class ChangesMemo<T> {
    readonly #slots: Slot<T>[] = [];

    /** `limit`：记几份。写入里常交替用主线视图、子线视图与全书的表，所以不止一份。 */
    constructor(private readonly limit = 6) {}

    /** `extra` 是计算的其他输入（比较引用）；`compute` 拿到的是记下的那份拷贝，结果不要引用调用方的表。 */
    get(changes: ReadonlyMap<string, StoryChange>, extra: readonly unknown[], compute: (snapshot: ReadonlyMap<string, StoryChange>) => T): T {
        for (const [index, slot] of this.#slots.entries()) {
            if (!same(slot, changes, extra)) continue;
            // 最近用的排在最前面，满了丢最久没用的。
            if (index > 0) this.#slots.unshift(...this.#slots.splice(index, 1));
            return slot.value;
        }
        const snapshot = new Map(changes);
        const slot: Slot<T> = {snapshot, extra: [...extra], value: compute(snapshot)};
        this.#slots.unshift(slot);
        if (this.#slots.length > this.limit) this.#slots.pop();
        return slot.value;
    }
}

function same<T>(slot: Slot<T>, changes: ReadonlyMap<string, StoryChange>, extra: readonly unknown[]): boolean {
    if (slot.snapshot.size !== changes.size || slot.extra.length !== extra.length) return false;
    for (const [index, value] of extra.entries()) if (slot.extra[index] !== value) return false;
    for (const [id, change] of changes) if (slot.snapshot.get(id) !== change) return false;
    return true;
}
