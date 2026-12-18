/**
 * 就地改与记一笔新记的剧情变化落在哪（docs/specs/canon/revisions.md 输出 8 与 26）：读取位置换算成先后上的点，新变更的 `at`
 * 写成相对这个点的位置：点在某一拍之后（含章末尾）写 `{after}`，在某一拍之前（含章开头）写 `{before}`，初值点写 `{edge: "start"}`
 * （这条线视图的最前面，子线上是切口紧后面）。键由发布时的预解析（`ordering.ts`，走 `order/rekey.ts` 的 `placeInGap`）生成：同一章
 * 开头或末尾一再记一笔，键变长时在那里局部重键，不会走到 `order-exhausted`。
 *
 * 键空间是全书一个（不分世界线），所以相邻的键看全书的变更，不只看读取位置那条线的视图。
 */

import type {ReadPosition, RelativeAt} from "../core/schema";
import {KeyIndex} from "../order/key-index";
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

/** 读取位置上新记一条变更的相对位置；线不存在时为 undefined，位置换算不出时给原因。 */
export function landingAt(world: World, position: ReadPosition): RelativeAt | PositionFailure | undefined {
    const view = world.lineAt(position);
    if (view === undefined) return undefined;
    const rank = view.engine.resolve(position);
    if (typeof rank === "string") return rank;
    const [key, change, side] = rank;
    if (key === "") return {edge: "start"};
    return side < 0 ? {before: change} : {after: change};
}
