/**
 * `nbook.stats` 统计视图的 Lab 场景（docs/specs/stats/local.md 输出 13、14）。读数是只读接口交回的日记录，由 `samples.ts` 按固定种子生成，
 * 直接写进场景的 `props`，数据 tab 里能改；分页、范围、模型图按什么画与画法在 model 层。场景 id 以 `english` 结尾的用英文界面。
 */

import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type StatsHeatmap from "nbook/plugins/stats/web/components/StatsHeatmap.vue";
import type StatsPage from "nbook/plugins/stats/web/components/StatsPage.vue";
import type StatsSettingsPage from "nbook/plugins/stats/web/components/StatsSettingsPage.vue";

import type {ModelMetric, StatsRange} from "../dashboard";
import type {DashboardRead} from "../dashboard-store";
import {SAMPLE_TODAY, sampleDays} from "./samples";
import type {SampleDensity} from "./samples";

const ready = (days = 371, density: SampleDensity = "typical"): DashboardRead => ({status: "ready", today: SAMPLE_TODAY, days: sampleDays(days, density)});
const EMPTY: DashboardRead = {status: "ready", today: SAMPLE_TODAY, days: []};
/** “全部”的样本：近三年，条形一月一根。 */
const ALL_DAYS = 1000;

interface PageOptions {
    readonly tab?: "writing" | "models";
    readonly all?: DashboardRead | null;
    readonly metric?: ModelMetric;
    readonly chart?: "line" | "bar";
}

/** 设置页的场景：读数进 props，清除的结果由夹具按场景 id 给。 */
const settingsScene = (id: string, label: string, read: DashboardRead = ready(60)) => ({id, label, input: {props: {read}}});

const page = (id: string, label: string, year: DashboardRead, range: StatsRange, options: PageOptions = {}) => ({
    id,
    label,
    input: {props: {year, all: options.all ?? null, projects: null}, model: {range, tab: options.tab ?? "writing", metric: options.metric ?? "tokens", chart: options.chart ?? "line"}},
});

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof StatsPage>({
        component: "StatsPage",
        scenes: [
            page("default", "写作：近 30 天", ready(), "30d"),
            page("week", "写作：近 7 天", ready(), "7d"),
            page("year", "写作：近一年，条形一周一根", ready(), "1y"),
            page("all", "写作：全部，条形一月一根", ready(), "all", {all: ready(ALL_DAYS)}),
            page("all-loading", "第一次切到全部：读取中", ready(), "all"),
            page("all-failed", "全部读不到", ready(), "all", {all: {status: "failed", code: "unavailable"}}),
            page("models", "模型用量：近 30 天，按 token 的折线", ready(), "30d", {tab: "models"}),
            page("models-bars", "模型用量：近 30 天，按费用的堆叠条形", ready(), "30d", {tab: "models", metric: "cost", chart: "bar"}),
            page("models-year", "模型用量：近一年，一周一段", ready(), "1y", {tab: "models"}),
            page("sparse", "刚装上：只有最近零星几天，没用过模型", ready(371, "sparse"), "30d"),
            page("sparse-models", "刚装上：模型用量是空的", ready(371, "sparse"), "30d", {tab: "models"}),
            page("empty", "清除之后：什么都没有", EMPTY, "30d"),
            page("loading", "第一次打开：正在读取", {status: "loading"}, "30d"),
            page("failed", "读不到统计数据", {status: "failed", code: "stats_unavailable"}, "30d"),
            page("english", "英文界面：写作", ready(), "30d"),
            page("models-english", "英文界面：模型用量", ready(), "30d", {tab: "models"}),
        ],
        load: async () => (await import("./StatsPageFixture.vue")).default,
    }),
    defineLabFixture<typeof StatsHeatmap>({
        component: "StatsHeatmap",
        scenes: [
            {id: "default", label: "常写的一年", input: {props: {today: SAMPLE_TODAY, label: "近一年每天的净增字数", legend: {none: "没打开作品", zero: "没有增加"}}}},
            {id: "sparse", label: "刚装上：前面整段没打开作品", input: {props: {today: SAMPLE_TODAY, label: "近一年每天的净增字数", legend: {none: "没打开作品", zero: "没有增加"}}}},
            {id: "english", label: "英文界面", input: {props: {today: SAMPLE_TODAY, label: "Net words added each day over the past year", legend: {none: "No work opened", zero: "No words added"}}}},
        ],
        load: async () => (await import("./StatsHeatmapFixture.vue")).default,
    }),
    defineLabFixture<typeof StatsSettingsPage>({
        component: "StatsSettingsPage",
        scenes: [
            settingsScene("idle", "今天、这个月的字数与模型费用"),
            settingsScene("unreadable", "读不到：三个数写“—”", {status: "failed", code: "stats_unavailable"}),
            settingsScene("confirm", "确认框"),
            settingsScene("running", "正在清除（一直不答）"),
            settingsScene("done", "已清除"),
            settingsScene("failed", "清除失败：统计不可用"),
            settingsScene("english", "英文界面：清除失败，结果未知"),
        ],
        load: async () => (await import("./StatsSettingsPageFixture.vue")).default,
    }),
];
