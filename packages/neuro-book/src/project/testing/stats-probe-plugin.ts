/**
 * `test.stats-probe`：在真实项目子进程里记数，供本机统计的送数端测试（docs/specs/stats/local.md 输出 3、“状态与转换”的收口与
 * 三方同时记）。项目入口激活时经 `statsKey` 记一次计数 `test.stats-probe.saved`（加 `NBOOK_TEST_STATS_COUNT`，缺省 1）；设了
 * `NBOOK_TEST_STATS_DAY` 时再交一次那一天的每日数值 `test.stats-probe.words`（值为 `NBOOK_TEST_STATS_WORDS`，缺省 1）。
 * 设了 `NBOOK_TEST_STATS_ERROR_CODE` 时另记一条错误级诊断，`data.code` 为它（统计的项目入口按错误码计数，输出 10）。
 * 记完打印一行 `STATS_PROBE_RECORDED_LINE`。只由测试启动。
 *
 * 指标是顶层声明：服务端也要认得它们，测试把 `statsProbeServerPlugin` 装进服务端实例（同一个插件 id，只有声明，没有入口）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {METRICS_POINT, statsKey} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";

export const STATS_PROBE_ID = "test.stats-probe";
export const STATS_PROBE_COUNTER = "test.stats-probe.saved";
export const STATS_PROBE_DAILY = "test.stats-probe.words";
export const STATS_PROBE_RECORDED_LINE = "stats-probe recorded";

const text = (key: string) => ({kind: "text", key}) as const;
const declarations: Readonly<Record<string, MetricDeclaration>> = {
    [STATS_PROBE_COUNTER]: {kind: "counter", title: text("t"), description: text("d")},
    [STATS_PROBE_DAILY]: {kind: "daily", title: text("t"), description: text("d")},
};
const contributions: ContributionDeclaration[] = Object.entries(declarations).map(([id, declaration]) => ({capability: METRICS_POINT, id, declaration}));

/** 服务端实例里的同名插件：只有指标的顶层声明。 */
export const statsProbeServerPlugin: PluginDefinition = {id: STATS_PROBE_ID, entries: [], contributions};

export function createStatsProbeProjectPlugin(): PluginDefinition {
    return {
        id: STATS_PROBE_ID,
        contributions,
        entries: [defineEntry({
            id: "project",
            location: "project",
            activationEvents: ["onStartup"],
            dependencies: [{key: statsKey}, {key: diagnosticsKey}],
            activate: (context) => {
                const stats = context.services.require(statsKey);
                stats.count(STATS_PROBE_COUNTER, Number(process.env.NBOOK_TEST_STATS_COUNT ?? "1"));
                const day = process.env.NBOOK_TEST_STATS_DAY;
                if (day !== undefined) stats.daily(STATS_PROBE_DAILY, day, Number(process.env.NBOOK_TEST_STATS_WORDS ?? "1"));
                const code = process.env.NBOOK_TEST_STATS_ERROR_CODE;
                if (code !== undefined) {
                    context.services.require(diagnosticsKey).record({level: "error", event: "test.stats-probe.failed", message: "injected by the stats probe", data: {code}, source: {plugin: STATS_PROBE_ID}});
                }
                console.log(STATS_PROBE_RECORDED_LINE);
                return {};
            },
        })],
    };
}
