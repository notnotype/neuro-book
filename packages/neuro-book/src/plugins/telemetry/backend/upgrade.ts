/**
 * 升级结果（docs/specs/telemetry/client.md 输出 12；docs/specs/stats/local.md 输出 17）：窗口收到壳的“已更新”“更新没有完成”提示时经远程
 * 合同的 `upgradeOutcome` 报来（`web/upgrade.ts`），这里记进本机统计的 `nbook.telemetry.upgrade`（标签 `succeeded` 或 `failed`），
 * “更新没有完成”另在使用统计开着时排一条 `upgrade_failed` 事件。
 *
 * 去重：同一个提示会转到别的窗口、页面刷新后补交，每个窗口各报一次；上一次运行没显示出来的结果，壳下一次启动时重交。这里按壳给的
 * 结果身份（`outcomeId`，壳写下这条结果时生成、跨运行不变）只记第一次。不按提示编号：它是壳这一次运行里的计数，重交时可能不同，
 * 同一版本的下一次升级又可能撞上同一个编号。
 *
 * 去重键、事件在同一次写入里写下，写下之后才记本机统计（与 `crash.ts` 同理）：写不下时什么都不记，窗口下一次报来时再记。
 */

import type {StatsService} from "nbook/plugins/stats/shared/contracts";

import {UPGRADE_METRIC} from "../shared/contracts";
import type {UpgradeOutcomeInput} from "../shared/contracts";
import {withEvent} from "./events";
import type {EventSender} from "./events";
import {countLocally} from "./local-count";
import type {SendStateStore, Warn} from "./pending";
import {MAX_UPGRADE_OUTCOMES} from "./records";
import type {PendingEvent} from "./records";

export interface UpgradeOutcomesOptions {
    readonly state: SendStateStore;
    readonly events: EventSender;
    /** 本机统计的记数服务；不可用时为 null。 */
    readonly stats: StatsService | null;
    readonly warn: Warn;
}

/** 记一条窗口报来的升级结果；重报的不再记。 */
export async function recordUpgradeOutcome(outcome: UpgradeOutcomeInput, options: UpgradeOutcomesOptions): Promise<void> {
    const key = outcome.outcomeId;
    const event = outcome.kind === "update-failed" && options.events.eligible() ? options.events.create("upgrade_failed") : null;
    // 条件写冲突时 `change` 会按新读到的值重算（两个窗口同时报同一条时，后写的一方因此看到前一方写下的键），结果按最后一次算的为准。
    const result: {duplicate: boolean; added: boolean; dropped: PendingEvent | null} = {duplicate: false, added: false, dropped: null};
    const updated = await options.state.update((value) => {
        result.duplicate = value.upgradeOutcomes.includes(key);
        result.added = false;
        result.dropped = null;
        if (result.duplicate) return value;
        const next = {...value, upgradeOutcomes: [...value.upgradeOutcomes, key].slice(-MAX_UPGRADE_OUTCOMES)};
        if (event === null) return next;
        const placed = withEvent(next, event);
        result.added = true;
        result.dropped = placed.dropped;
        return placed.state;
    });
    if (!updated.ok) {
        options.warn("telemetry.state-unwritable", "the upgrade outcome could not be recorded", {step: "upgrade", detail: updated.detail});
        return;
    }
    if (result.duplicate) return;
    const label = outcome.kind === "updated" ? "succeeded" : "failed";
    countLocally(options.stats, (stats) => stats.countLabeled(UPGRADE_METRIC, label), "upgrade outcome", options.warn);
    if (result.added) await options.events.added(result.dropped);
}
