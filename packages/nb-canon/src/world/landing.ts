/**
 * 就地改与记一笔新记的剧情变化落在哪（docs/specs/canon/revisions.md 输出 8 与 26）：读取位置换算成先后上的点，新变更的键排在这个点
 * 与它在全书键序里相邻的键之间。点在某一拍之后（含章末尾）就排在那一拍与全书里它的下一个键之间；点在某一拍之前（含章开头）排在上一个键与
 * 那一拍之间；初值点排在全书最前。
 *
 * 键空间是全书一个（不分世界线），所以相邻的键看全书的变更，不只看读取位置那条线的视图。
 */

import type {ReadPosition} from "../core/schema";
import {KeyIndex} from "../order/key-index";
import {keyBetween} from "../order/keys";
import type {PositionFailure, WorldData} from "../engine/types";
import type {World} from "./world";

const indexes = new WeakMap<WorldData, KeyIndex>();

/** 一份数据的键序，按数据对象缓存：一次写入前后各是一份新数据。 */
export function keyIndexOf(data: WorldData): KeyIndex {
    let found = indexes.get(data);
    if (found === undefined) {
        found = KeyIndex.from(data.changes.values());
        indexes.set(data, found);
    }
    return found;
}

/** 读取位置上新记一条变更的键；线不存在时为 undefined，位置换算不出或键空间用尽时给原因。 */
export function landingKey(world: World, position: ReadPosition): string | PositionFailure | "order-exhausted" | undefined {
    const view = world.lineAt(position);
    if (view === undefined) return undefined;
    const rank = view.engine.resolve(position);
    if (typeof rank === "string") return rank;
    const index = keyIndexOf(world.data);
    const [key, , side] = rank;
    if (key === "") return keyBetween(null, index.entries[0]?.[0] ?? null);
    return side < 0 ? keyBetween(index.prev(key), key) : keyBetween(key, index.next(key));
}
