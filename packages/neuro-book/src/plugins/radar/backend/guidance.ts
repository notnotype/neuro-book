/**
 * `/radar` 快捷斜杠命令扩展与确定性分析纪律常量（docs/specs/radar/analytics-and-tools.md 输出 7、8）。
 *
 * - 完整的市场分析成报方法论作为应用 `builtin` 来源 Skill（`builtin.radar-market-analyst`）随包分发，
 *   不在通用会话系统提示词中常驻注入冗长规则；
 * - 本扩展仅向 `agent.extensions` 贡献 `/radar [platform]` 斜杠命令（使用 `slashNotice` 返回本地切片健康度或概览），
 *   不改变内置主创与 Bot Profile 的提示词哈希，并在 `nbook.radar` 停用时干净撤回。
 */

import {defineExtension} from "@notnotype/nb-harness/kernel";
import type {JsonValue} from "@notnotype/nb-harness/kernel/contracts";

import {agentExtension, slashNotice} from "nbook/plugins/agent/shared/contracts";
import type {AgentExtensionImplementation} from "nbook/plugins/agent/shared/contracts";

import {RADAR_MARKET_ANALYST_EXTENSION} from "../shared/contracts";
import type {RadarService} from "../shared/contracts";

export const RADAR_MARKET_ANALYST_GUIDE = [
    "【网文扫榜成报核查纪律（详见 $radar-market-analyst）】",
    "1. 同切片 3–4 步举证：先读本表确定性统计与 `sliceIds[]`，再用 `radar_sample_works` 分层取领跑、中位、新入与下滑/掉榜反例，按需查 `radar_work_timeline`（含书评口碑）或 `radar_hot_paragraphs`（含同章普通对照段）。",
    "2. 严禁跨站混算与主观过断言：不同平台 `MetricDescriptor` 物理口径独立，完读率/追读率/首订/稿费一律注明「平台未公开」；严禁输出“新人蓝海”“优先开书窗口”“真实留存率”“弃坑率”“神来之笔”等无曝光分母判词。",
].join("\n");

export const radarAnalystExtension = agentExtension(RADAR_MARKET_ANALYST_EXTENSION);

export async function executeRadarSlashCommand(
    args: string,
    signal: AbortSignal,
    service: Pick<RadarService, "status" | "overview">,
): Promise<{readonly value: JsonValue} | {readonly reject: {readonly code: string; readonly text: string}}> {
    const trimmed = args.trim();
    if (trimmed === "") {
        const status = await service.status({includeDescriptors: false}, signal);
        const summaryLines = status.platforms.map(
            (p) => `${p.displayName}(${p.platform}${p.active ? "" : "·已停用"}): ${p.latestSnapshotDate ?? "暂无快照"} (${String(p.storedWorkCount)} 本)`,
        );
        return slashNotice(
            `扫榜数据源（${String(status.platforms.length)} 个）｜CDP：${status.cdp.reachable ? "已连接" : "未连接"}\n${summaryLines.join(" · ")}`,
        );
    }
    try {
        const overview = service.overview({platform: trimmed});
        const topGenres = overview.genres
            .slice(0, 5)
            .map((g) => `${g.genre}(${String(g.workCount)}本, P50=${g.heatMedian !== null ? String(g.heatMedian) : "名次"})`)
            .join("、");
        return slashNotice(
            `${overview.displayName}（${overview.snapshotDate} · 切片 ${overview.sliceIds.length} 份 · 去重 ${String(overview.totalUniqueWorks)} 本）：${topGenres || "暂无分题材样本"}`,
        );
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {reject: {code: "radar-query-failed", text: msg}};
    }
}

export function createRadarAnalystExtension(getService: () => RadarService): AgentExtensionImplementation {
    return defineExtension({
        id: RADAR_MARKET_ANALYST_EXTENSION,
        version: "1",
        slashCommands: [
            {
                name: "radar",
                sessions: "all",
                description: "查看本地扫榜数据源状态或指定平台的最新版本切片概览",
                argsHint: "[platform]",
                run: (args, ctx) => executeRadarSlashCommand(args, ctx.signal, getService()),
            },
        ],
    });
}
