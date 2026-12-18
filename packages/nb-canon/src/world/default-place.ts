/**
 * 核对点没写 `place` 时的缺省位置（docs/specs/canon/model.md 输出 45 第 3 条）。
 *
 * 核对点的 `told` 是能在正文里定位到的正文讲述时：取这一章主序上讲述里、发生点不晚于它的最后一条，落在那条所讲变更之后；这一章主序上
 * 还没有发生点不晚于它的讲述时，落在这一章开头换算成的点。`told` 不是正文讲述（细纲、读取位置的讲述）时直接取这一章开头。
 * 章不在章序里换算不出点，写入报 `invalid-point`。
 *
 * 在写入之后的世界上算（主序要看这次一起写的变更），所以 `fillDefaults` 先放占位的 `{kind:"initial"}`，整份请求套上以后再改写。
 */

import {INITIAL_RANK, type ChapterOrder, type Rank} from "../core/position";
import type {Check, Point, StoryChange, Telling} from "../core/schema";
import {mainOrder} from "../order/main-order";
import {timeGroups} from "../order/groups";
import {compareOccurrences, type TellingLocator} from "./tellings";

/** 主线记录里的缺省位置；算不出来时给原因文字（进 `invalid-point` 的 message）。 */
export function defaultPlace(changes: ReadonlyMap<string, StoryChange>, order: ChapterOrder, locator: TellingLocator, check: Check): Point | {readonly problem: string} {
    const chapter = check.told.chapter;
    if (chapter === undefined || !order.has(chapter)) return {problem: `check "${check.id}" has no place and its telling's chapter is not in the chapter order`};
    const main = mainOrder(changes, order, timeGroups(changes));
    const found = locator.locate(check.told);
    if (found.kind === "found") {
        const owners = tellingOwners(changes);
        let last: StoryChange | undefined;
        for (const id of main.main) {
            const owner = owners.get(id);
            if (owner === undefined || owner.telling.chapter !== chapter) continue;
            const located = locator.locate(owner.telling);
            if (located.kind !== "found") continue;
            if (compareOccurrences(order, located.occurrence, found.occurrence) <= 0) last = owner.change;
        }
        if (last !== undefined) return {kind: "after", change: last.id};
    }
    const start = main.resolve({kind: "chapter", chapter, edge: "start"});
    if (typeof start === "string") return {problem: `check "${check.id}" has no place and the chapter start cannot be resolved`};
    return pointOfRank(start);
}

function tellingOwners(changes: ReadonlyMap<string, StoryChange>): Map<string, {change: StoryChange; telling: Telling}> {
    const owners = new Map<string, {change: StoryChange; telling: Telling}>();
    for (const change of changes.values()) for (const telling of change.told) owners.set(telling.id, {change, telling});
    return owners;
}

/** 章开头的先后换算成存得下的点：最初是 `initial`，某一拍之前、之后是 `before`、`after`。 */
function pointOfRank(rank: Rank): Point {
    if (rank === INITIAL_RANK || rank[0] === "") return {kind: "initial"};
    return {kind: rank[2] < 0 ? "before" : "after", change: rank[1]};
}
