/**
 * 市场分析防脑补提示词指引与 `/radar` 斜杠命令按需扩展（docs/specs/radar/analytics-and-tools.md 输出 7）。
 *
 * 扩展标记 `install: "on-request"`，只装入引用 `nbook.radar.market-analyst` 的 Profile 或扫榜 Bot 预设，
 * 不改动既有通用 Profile 的哈希。
 */

import {defineExtension} from "@notnotype/nb-harness/kernel";
import type {JsonValue} from "@notnotype/nb-harness/kernel/contracts";

import {agentExtension} from "nbook/plugins/agent/shared/contracts";
import type {AgentExtensionImplementation} from "nbook/plugins/agent/shared/contracts";

import {RADAR_MARKET_ANALYST_EXTENSION} from "../shared/contracts";
import type {RadarService} from "../shared/contracts";

export const RADAR_MARKET_ANALYST_GUIDE = [
    "【网文扫榜与市场分析纪律（radar-market-analyst）】",
    "1. 调用顺序强制：分析题材趋势或新书机会时，必须先调 `radar_overview`（或 `radar_status`）读取确定性聚合表，再调 `radar_sample_works` 或 `radar_hot_paragraphs` 取真实样本举证，不得凭旧印象猜测近期热度。",
    "2. 跨平台口径隔离：严格按各平台 `MetricDescriptor` 解释指标（如番茄看在读人数与在读密度、起点看月票/总推荐/上榜构成），严禁跨平台混算均值；完读率、追读率、首订转化率、实际稿费等未公开后台指标一律注明“平台未公开”，绝不编造数字。",
    "3. 区分老书底盘与新书窗口：200 万字以上长连载老书仅代表存量底盘，判断新书起量机会以新书榜、30 万字以内书库、`newBookRatio` 及双榜突围新锐为准；对 `isEqualCapped: true` 的等额采样榜以热度 P50/P75 判冷热，不按本数占比判大盘。",
    "4. 缺口透明披露：若 `skippedBoards` 非空或题材标有 `sparse: true`，必须在报告开头如实说明缺口原因与样本规模。",
].join("\n");

export const radarAnalystExtension = agentExtension(RADAR_MARKET_ANALYST_EXTENSION, {
    install: "on-request",
});

export async function executeRadarSlashCommand(
    args: string,
    signal: AbortSignal,
    service: RadarService,
): Promise<{readonly value: JsonValue} | {readonly reject: {readonly code: string; readonly text: string}}> {
    const trimmed = args.trim();
    if (trimmed === "") {
        const status = await service.status(undefined, signal);
        return {value: status as unknown as JsonValue};
    }
    try {
        const overview = service.overview({platform: trimmed});
        return {
            value: {
                platform: overview.platform,
                snapshotDate: overview.snapshotDate,
                totalUniqueWorks: overview.totalUniqueWorks,
                markdownSummary: overview.markdownSummary,
            } as unknown as JsonValue,
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {reject: {code: "radar-query-failed", text: msg}};
    }
}

export function createRadarAnalystExtension(getService: () => RadarService): AgentExtensionImplementation {
    return defineExtension({
        id: RADAR_MARKET_ANALYST_EXTENSION,
        version: "1",
        contribute: {
            note: {value: () => RADAR_MARKET_ANALYST_GUIDE},
        },
        slashCommands: [
            {
                name: "radar",
                sessions: "all",
                description: "查看本地扫榜数据源状态或指定平台的最新快照概览",
                argsHint: "[platform]",
                run: (args, ctx) => executeRadarSlashCommand(args, ctx.signal, getService()),
            },
        ],
    });
}
