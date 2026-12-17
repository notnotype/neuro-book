/**
 * “第 N 章开头出场”写成先后上的点（docs/specs/canon/model.md 输出 45）：条目的出场存的是点，不存章。对话框里仍选“第 N 章
 * 开头”，保存时按那一章开头现在的换算（输出 44）取点：开头之前最晚的一拍之后；之前没有任何一拍时是初值。点存下以后不再随章序与讲述
 * 重算，所以这是保存那一刻的开头。换算本身在内核里，这里经 `changes` 的 `before` 筛选取“开头之前最晚的一拍”，与内核按讲述主序
 * 取的“第一拍之前”在中间夹着没讲述的拍时差几拍，出场的先后不变。
 */

import type {Point} from "@notnotype/nb-canon";

import type {CanonClient, CanonResult} from "../shared/contracts";

export async function chapterStartPoint(call: CanonClient["call"], chapter: string, line?: string): Promise<CanonResult<Point>> {
    const read = await call("changes", {filter: {before: {position: {kind: "chapter", chapter, edge: "start", ...(line === undefined ? {} : {line})}, mode: "planned"}, order: "desc"}, limit: 1});
    if (!read.ok) return read;
    const latest = read.value.items[0]?.change;
    return {ok: true, value: latest === undefined ? {kind: "initial"} : {kind: "after", change: latest.id}};
}
