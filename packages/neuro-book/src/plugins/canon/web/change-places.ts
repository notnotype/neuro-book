/**
 * “在哪”写成一句话时要读的剧情变更（docs/specs/canon/author-ui.md 术语“一拍的章”）：来历的一步、字段最近一次改动、条目的出场点、
 * 核对点的位置都只带变更的 id，一拍的章与“「一句话」之后”要那条变更的讲述与文字。页面写 `place(...)` 时按需读一次 `object`，
 * 世界变了跟着重读；还没读到的写空串，读到以后随读取层重算。
 *
 * 读取的名单随写 `place` 增长，不在写的当下改状态（`place` 常在计算属性与渲染里调用）：新的 id 记在一个普通集合里，微任务里再
 * 并进读取的输入。同一页最多为 `PLACES_MAX` 条变更另读，更多的写空串（同 `NAMED_ENTRIES_MAX` 的考虑）。
 */

import {shallowRef} from "vue";

import type {Point, StoryChange} from "@notnotype/nb-canon";

import {beatLabel, pointLabel} from "./positions";
import type {CanonBoundText, ChapterRef, PlaceLabel} from "./positions";
import {useWorldReads} from "./use-reads";
import type {CanonWorld} from "./world";

/** 一页最多为这么多条变更另读。 */
export const PLACES_MAX = 200;

export interface ChangePlaces {
    readonly place: PlaceLabel;
    /** 点所指的那一拍读到了但落空了：变更不存在，或还没排先后（出场点“不在了”）；还没读到时为 false。 */
    lost(point: Point): boolean;
}

export function useChangePlaces(world: CanonWorld, chapters: () => readonly ChapterRef[], text: CanonBoundText): ChangePlaces {
    const wanted = new Set<string>();
    const demand = shallowRef<ReadonlySet<string>>(new Set());
    const reads = useWorldReads(world, "object", () => new Map([...demand.value].map((id) => [id, {ref: {kind: "change" as const, id}}])));
    /** `undefined` 还没读到，`null` 读到了、没有这条变更；`chapter` 是内核给的一拍的章（`object` 的 `chapter`）。 */
    const changeOf = (id: string): {readonly change: StoryChange; readonly chapter?: string} | null | undefined => {
        if (!wanted.has(id) && wanted.size < PLACES_MAX) {
            wanted.add(id);
            queueMicrotask(() => {
                demand.value = new Set(wanted);
            });
        }
        const read = reads.value.get(id)?.data;
        if (read === undefined) return undefined;
        const change = read.object as StoryChange | null;
        return change === null ? null : {change, ...(read.chapter === undefined ? {} : {chapter: read.chapter})};
    };
    const place: PlaceLabel = (at) => {
        if (typeof at === "string") {
            const change = changeOf(at);
            return change === undefined || change === null ? "" : beatLabel(change.change, change.chapter, chapters(), text);
        }
        return pointLabel(at, at.kind === "initial" ? undefined : changeOf(at.change), chapters(), text);
    };
    const lost = (point: Point): boolean => {
        if (point.kind === "initial") return false;
        const change = changeOf(point.change);
        return change !== undefined && (change === null || change.change.at === undefined);
    };
    return {place, lost};
}
