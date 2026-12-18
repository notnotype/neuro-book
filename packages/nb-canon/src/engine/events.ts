/**
 * 参照实现与增量引擎共用的“哪些变更是这个模式的成员、事件在全序里的位置、读取位置怎样换算”（docs/specs/canon/model.md 输出 40、41、44、45）。
 * 两种引擎只在怎样组织与缓存上不同，这些判据只写一份，差分测试比的才是缓存。
 */

import {changeRank, compareRanks, type Rank} from "../core/position";
import type {Check, Point, ReadPosition, StoryChange, Telling} from "../core/schema";
import {isCarry} from "../model/apply";
import {timeGroups} from "../order/groups";
import {mainOrder, type MainOrder, type TellingClass} from "../order/main-order";
import {isLost, resolvePoint, type PointLost} from "../order/points";
import type {RankedPending} from "./pending";
import type {At, EngineInputs, Mode, PositionFailure, WorldData} from "./types";

/** 来历里剧情变更那一步带的先后键与线（model.md 输出 37）：没有键的合成事件不写 `at`，主线不写 `line`。 */
export function stepAt(change: StoryChange): {readonly at?: string; readonly line?: string} {
    return {...(change.at === undefined ? {} : {at: change.at}), ...(change.line === undefined ? {} : {line: change.line})};
}

/**
 * 读取位置的“自己的 id”：比任何事件与核对点的 id 都大，所以排在同一个点上的事件与核对点之后——读取一个点，要套上落在这个点上的
 * 核对点起点与带过去的合成事件以外的一切（侧 +2 的合成事件在“之后”的点之外，不受它影响）。
 */
export const READ_SELF = "￿";

/** 一个点（自己的 id 为空）当作读取用的位置。 */
export function asRead(rank: Rank): Rank {
    return [rank[0], rank[1], rank[2], READ_SELF];
}

/** 实际模式的成员是定了、已记账、生效的变更；按计划模式是定了、生效的变更；设想、待定与已撤销的不是任何模式的成员（输出 40）。 */
export function isMember(change: StoryChange, mode: Mode): boolean {
    if (change.status !== "active" || change.certainty === "idea") return false;
    return mode === "planned" || change.booked === true;
}

/** 有先后的变更在全序里的位置；带过去的合成事件在切口之后（侧 +2）。没有先后键的为 null。 */
export function eventRank(world: Pick<WorldData, "carryCut">, change: StoryChange): Rank | null {
    if (change.at === undefined) return null;
    const cut = world.carryCut?.get(change.id);
    return cut === undefined ? changeRank(change.id, change.at) : [change.at, cut, 2, change.id];
}

/** 核对点的 `place` 在这条线视图里的位置；落空时给原因。 */
export function checkPlace(world: Pick<WorldData, "changes">, check: Check): Rank | PointLost {
    return resolvePoint(world.changes, check.place);
}

export function pointOf(world: Pick<WorldData, "changes">, point: Point): Rank | PointLost {
    return resolvePoint(world.changes, point);
}

export {isLost, type PointLost};

const isRank = (position: At): position is Rank => Array.isArray(position);

/**
 * 读取位置换算成读取用的点。讲述主序随讲述、变更与章序的改动重算：引擎实例对应一个世界版本与一份章序，不再变，所以第一次换算章的位置
 * 时建一次主序、之后复用（输出 43 的“失效后整份重建”）。调用方不改返回的数组。
 */
export function createResolver(inputs: Pick<EngineInputs, "world" | "order">): {resolve: (position: At) => Rank | PositionFailure; mainOrder: () => MainOrder; classify: (tellingId: string) => TellingClass | undefined} {
    let main: MainOrder | undefined;
    const ensure = (): MainOrder => (main ??= mainOrder(inputs.world.changes, inputs.order, timeGroups(inputs.world.changes)));
    /**
     * 子线上读切口之后的章：那一章里没有这条线自己的讲述时，章末与章开头只会落在继承来的最后一拍之后，在带过去的合成事件（排在
     * 切口之后的“之后”侧）之前，读不到带过去的值。切口讲到的那一章（及更早的）照旧；更晚的章把位置提到合成事件之后，
     * 子线从这里起带着它们过的值往下走（worldlines 输出 2、6）。
     */
    const afterCarry = (rank: Rank, chapter: number | undefined): Rank => {
        const cuts = inputs.world.carryCut;
        if (cuts === undefined || chapter === undefined) return rank;
        let raised = rank;
        for (const [id, cut] of cuts) {
            const change = inputs.world.changes.get(id);
            if (change?.at === undefined || chapter <= ensure().lastChapterThrough(changeRank(cut, change.at))) continue;
            const carried: Rank = [change.at, cut, 2, ""];
            if (compareRanks(carried, raised) > 0) raised = carried;
        }
        return raised;
    };
    return {
        mainOrder: ensure,
        classify: (tellingId) => ensure().classify(tellingId),
        resolve(position) {
            if (isRank(position)) return asRead(position);
            const rank = position.kind === "initial" ? ensure().resolve(position) : ensure().resolve(position as ReadPosition);
            if (typeof rank === "string") return rank;
            return asRead(position.kind === "chapter" ? afterCarry(rank, inputs.order.index(position.chapter)) : rank);
        },
    };
}

/** 讲述算不算“在这一章”：正文、细纲或读取位置的讲述；失联的正文讲述也算（输出 20）。 */
export function countsAsTold(telling: Telling): boolean {
    return telling.source === "chapter" || telling.source === "outline" || telling.edge !== undefined;
}

/** 一条变更涉及的条目：`involves`、参与者（`who` 与 `as`）与补丁地址里的条目，带过去的合成补丁不算（输出 20）。 */
export function involvedEntries(change: StoryChange): Set<string> {
    const ids = new Set<string>(change.involves);
    for (const member of change.cast ?? []) for (const id of [member.who, member.as]) if (id !== undefined) ids.add(id);
    for (const patch of change.patches) if (!isCarry(patch)) ids.add(patch.at.entry);
    return ids;
}

/** 点落空的核对点与条目出场（输出 45）：不比较、从头就有，各成一条待处理；与位置无关，没有排序位置。 */
export function lostPointItems(world: Pick<WorldData, "changes" | "checks" | "entries">): RankedPending[] {
    const lost: RankedPending[] = [];
    for (const check of world.checks.values()) {
        const place = checkPlace(world, check);
        if (isLost(place)) lost.push({rank: null, id: check.id, item: {kind: "point-lost", ref: {kind: "check", id: check.id}, reason: place.lost}});
    }
    for (const entry of world.entries.values()) {
        if (entry.appears === undefined || entry.deleted === true) continue;
        const appears = pointOf(world, entry.appears);
        if (isLost(appears)) lost.push({rank: null, id: entry.id, item: {kind: "point-lost", ref: {kind: "entry", id: entry.id}, reason: appears.lost}});
    }
    return lost;
}
