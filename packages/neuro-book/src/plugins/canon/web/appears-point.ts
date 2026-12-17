/**
 * “第 N 章开头出场”写成先后上的点（docs/specs/canon/model.md 输出 45）：条目的出场存的是点，不存章。对话框里仍选“第 N 章
 * 开头”，保存时向内核要那一章开头现在的换算点（`pointAt`，输出 44：讲述主序上第一拍之前、上一章末尾与并入的读取位置讲述里最晚的一点）。
 * 点存下以后不再随章序与讲述重算，所以这是保存那一刻的开头。换算只在内核里做，界面不自己近似。
 */

import type {Point} from "@notnotype/nb-canon";

import type {CanonClient, CanonResult} from "../shared/contracts";

export async function chapterStartPoint(call: CanonClient["call"], chapter: string, line?: string): Promise<CanonResult<Point>> {
    const read = await call("pointAt", {position: {kind: "chapter", chapter, edge: "start", ...(line === undefined ? {} : {line})}});
    return read.ok ? {ok: true, value: read.value.point} : read;
}
