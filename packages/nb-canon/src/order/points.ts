/**
 * 先后上的点（docs/specs/canon/model.md 输出 45）。存在对象上的点（核对点的 `place`、条目的 `appears`）与读取用的点是同一个形状，
 * 引擎内部换成可比较的 `Rank`（`core/position.ts`）。点只看所指变更的键，不看它待定、已撤销或是设想：这些不让点落空。
 *
 * 点所指的变更要从**线视图的全部记录**取，不按模式的成员取：线视图是这条线上看得到的剧情变更，不分定了、设想。
 */

import {INITIAL_RANK, type Rank} from "../core/position";
import type {Point, StoryChange} from "../core/schema";

/** 点落空的原因：所指的变更没有先后，或不在这条线的视图里。 */
export type PointLost = {readonly lost: "unordered" | "not-in-view"};

export function isLost(resolved: Rank | PointLost): resolved is PointLost {
    return !Array.isArray(resolved);
}

/** 点在一条线的视图（变更的表）里的位置；落空时给原因。 */
export function resolvePoint(changes: ReadonlyMap<string, StoryChange>, point: Point): Rank | PointLost {
    if (point.kind === "initial") return INITIAL_RANK;
    const target = changes.get(point.change);
    if (target === undefined) return {lost: "not-in-view"};
    if (target.at === undefined) return {lost: "unordered"};
    return [target.at, target.id, point.kind === "before" ? -1 : 1, ""];
}

/** 点所在的世界线（model.md 的“先后上的点”）：显式写的，否则初值是主线、之前与之后是所指那一拍所在的线。 */
export function pointLine(changes: ReadonlyMap<string, StoryChange>, point: Point): string {
    if (point.line !== undefined) return point.line;
    if (point.kind === "initial") return "main";
    return changes.get(point.change)?.line ?? "main";
}
