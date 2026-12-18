/**
 * 先后上的点与读取位置（docs/specs/canon/model.md 输出 41、44、45）。
 *
 * 先后是全书一个键空间里每条剧情变更一个字符串键，不挂章。引擎内部把变更、核对点与读取用的点都换成同一种可比较的四元组
 * `Rank`：`[键, 所指变更 id, 侧, 自己的 id]`。章只属于讲述：“第 N 章开头、末尾”这类读取位置由 `order/main-order.ts`
 * 换算成点，本文件不认章序以外的章信息。
 */

import {compareIds} from "./ids";
import type {Point, ReadPosition} from "./schema";

export type {Point, ReadPosition};

/** 宿主给的章序；`index` 对不在序里的章返回 undefined。 */
export class ChapterOrder {
    readonly ids: readonly string[];
    readonly #index: ReadonlyMap<string, number>;

    constructor(ids: readonly string[]) {
        this.ids = [...ids];
        this.#index = new Map(ids.map((id, index) => [id, index]));
    }

    index(chapter: string): number | undefined {
        return this.#index.get(chapter);
    }

    has(chapter: string): boolean {
        return this.#index.has(chapter);
    }
}

/**
 * 全序里的一个位置 `[键, 所指变更 id, 侧, 自己的 id]`。
 * 侧：“之前”−1，变更自身 0，“之后”+1，带过去的合成事件 +2（在切口之后，也在“切口之后”的核对点之后；核对点与合成事件的 id
 * 不在同一个编号空间，不能靠第四项分先后）。初值点的键是空串，比任何合法键都小。
 * 比较：键按 UTF-16 码元；键相同时（只作兜底）按所指变更 id 的数值部分，再按侧，再按自己的 id。
 */
export type Rank = readonly [key: string, change: string, side: number, self: string];

/** 初值点：什么都不套。也是“从头起算”的标记。 */
export const INITIAL_RANK: Rank = ["", "", -1, ""];

export function compareRanks(a: Rank, b: Rank): number {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    return compareIds(a[1], b[1]) || a[2] - b[2] || compareIds(a[3], b[3]);
}

/** 排在 `position` 之前（这个位置要套上它）。 */
export function rankBefore(placement: Rank, position: Rank): boolean {
    return compareRanks(placement, position) < 0;
}

/** 一条有键的变更自己的位置。 */
export function changeRank(id: string, key: string): Rank {
    return [key, id, 0, id];
}

/** 一章的开头位置与末尾位置。 */
export function chapterStart(chapter: string): ReadPosition {
    return {kind: "chapter", chapter, edge: "start"};
}

export function chapterEnd(chapter: string): ReadPosition {
    return {kind: "chapter", chapter, edge: "end"};
}

/** 缺省的读取位置：有章时是最新一章末尾，没有章时是初值（model.md 输出 21）。 */
export function defaultPosition(order: ChapterOrder): ReadPosition {
    const last = order.ids.at(-1);
    return last === undefined ? {kind: "initial"} : chapterEnd(last);
}

/** 按章序列出读取位置：初值、每章开头与末尾。差分测试与规模测量用。 */
export function allPositions(order: ChapterOrder): ReadPosition[] {
    const positions: ReadPosition[] = [{kind: "initial"}];
    for (const chapter of order.ids) positions.push(chapterStart(chapter), chapterEnd(chapter));
    return positions;
}
