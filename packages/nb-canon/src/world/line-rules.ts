/**
 * 写入时记录与世界线的规则（docs/specs/canon/worldlines.md 输出 1、3、4，失败表）：只查这次新写或改过的剧情变更与核对点。
 * 安放的线存不存在由引用的校验报（`ref-invalid` 的 `line-not-found`）；分叉自己的规则在 forks.ts。
 */

import {compareRanks, type ChapterOrder} from "../core/position";
import type {WorldData} from "../engine/types";
import {compareOrder, lineTable, recordLine} from "../lines/table";
import type {Problem} from "./world";

export function lineRuleProblems(data: WorldData, order: ChapterOrder, changed: {readonly changes: readonly string[]; readonly checks: readonly string[]}): Problem[] {
    const table = lineTable(data, order);
    const problems: Problem[] = [];
    const records: {kind: "change" | "check"; id: string}[] = [
        ...changed.changes.filter((id) => data.changes.has(id)).map((id) => ({kind: "change" as const, id})),
        ...changed.checks.filter((id) => data.checks.has(id)).map((id) => ({kind: "check" as const, id})),
    ];
    for (const record of records) {
        const ref = {kind: record.kind, id: record.id};
        const path = record.kind === "change" ? "at" : "place";
        const line = recordLine(data, record.id)!;
        const entry = table.lines.get(line);
        if (entry === undefined) continue;
        // 子线自己的记录晚于切口，同一位置也不行（输出 3）；没有先后的记录不越界，给它排先后时才按这条查。
        const self = table.point(record.id);
        const cut = table.point(entry.fork.fork.cut);
        if (self !== null && cut !== null && compareRanks(self.rank, cut.rank) <= 0) problems.push({code: "line-out-of-bounds", ref, path, message: `a record on world line "${line}" must be placed after its cut ${entry.fork.fork.cut}`});
        // 结束的线：晚于结束点的新记录拒收（输出 3）。
        const {end, endAt} = entry.fork.fork;
        const last = endAt === undefined ? null : table.point(endAt);
        if ((end === "return" || end === "stop") && last !== null && self !== null && record.id !== endAt && compareOrder(self, last) > 0) problems.push({code: "line-ended", ref, path, message: `world line "${line}" ends at ${endAt ?? ""}`});
    }
    return problems;
}
