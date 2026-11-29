/**
 * 遥测自己往本机统计里记一笔（崩溃数 `crash.ts`、升级结果 `upgrade.ts`；docs/specs/stats/local.md 输出 17）。统计不可用、或记数门面
 * 已经作废时这一笔不记，记一条诊断；不抛给调用方：记数失败不该挡住它之后的步骤（排事件的尝试）。
 */

import type {StatsService} from "nbook/plugins/stats/shared/contracts";

import type {Warn} from "./pending";

/** 用 `count` 记一笔；`noun` 是诊断里对这一笔的称呼（`crash`、`upgrade outcome`）。 */
export function countLocally(stats: StatsService | null, count: (stats: StatsService) => void, noun: string, warn: Warn): void {
    const message = `local stats are unavailable; the ${noun} is not counted`;
    if (stats === null) {
        warn("telemetry.stats-unavailable", message);
        return;
    }
    try {
        count(stats);
    } catch (error) {
        // 记数门面在统计的提供者停了之后再调会抛（门面作废）：这次不记。
        warn("telemetry.stats-unavailable", message, {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
    }
}
