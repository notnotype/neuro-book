/**
 * `nbook.stats` 统计视图的 Lab 场景（docs/specs/stats/local.md 输出 13、14）。读数是只读接口交回的日记录，由 `samples.ts` 按固定种子生成，
 * 直接写进场景的 `props`，数据 tab 里能改。场景 id 以 `english` 结尾的用英文界面。
 */

import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type StatsBars from "nbook/plugins/stats/web/components/StatsBars.vue";
import type StatsHeatmap from "nbook/plugins/stats/web/components/StatsHeatmap.vue";
import type StatsPage from "nbook/plugins/stats/web/components/StatsPage.vue";
import type StatsSettingsPage from "nbook/plugins/stats/web/components/StatsSettingsPage.vue";

import {barSeries, dayWords, earliestDay} from "../dashboard";
import type {StatsRange} from "../dashboard";
import type {DashboardRead} from "../dashboard-store";
import {SAMPLE_TODAY, sampleDays} from "./samples";
import type {SampleDensity} from "./samples";

const ready = (days = 371, density: SampleDensity = "typical"): DashboardRead => ({status: "ready", today: SAMPLE_TODAY, days: sampleDays(days, density)});
const EMPTY: DashboardRead = {status: "ready", today: SAMPLE_TODAY, days: []};
/** “全部”的样本：近三年，条形一月一根。 */
const ALL_DAYS = 1000;

const page = (id: string, label: string, year: DashboardRead, range: StatsRange, all: DashboardRead | null = null) => ({id, label, input: {props: {year, all}, model: {range}}});

const series = (range: StatsRange, days: number, density: SampleDensity = "typical") => {
    const records = sampleDays(days, density);
    return barSeries(range, dayWords(records), SAMPLE_TODAY, earliestDay(records));
};

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof StatsPage>({
        component: "StatsPage",
        scenes: [
            page("default", "常写：近 30 天", ready(), "30d"),
            page("year", "近一年：条形一周一根", ready(), "1y"),
            page("all", "全部：条形一月一根", ready(), "all", ready(ALL_DAYS)),
            page("all-loading", "第一次切到全部：下面两块读取中", ready(), "all"),
            page("all-failed", "全部读不到：只占下面两块", ready(), "all", {status: "failed", code: "unavailable"}),
            page("sparse", "刚装上：只有最近零星几天，没用过模型", ready(371, "sparse"), "30d"),
            page("empty", "清除之后：什么都没有", EMPTY, "30d"),
            page("loading", "第一次打开：正在读取", {status: "loading"}, "30d"),
            page("failed", "读不到统计数据", {status: "failed", code: "stats_unavailable"}, "30d"),
            page("english", "英文界面：常写", ready(), "30d"),
        ],
        load: async () => (await import("./StatsPageFixture.vue")).default,
    }),
    defineLabFixture<typeof StatsHeatmap>({
        component: "StatsHeatmap",
        scenes: [
            {id: "default", label: "常写的一年", input: {props: {today: SAMPLE_TODAY}}},
            {id: "sparse", label: "刚装上：前面整段没打开作品", input: {props: {today: SAMPLE_TODAY}}},
            {id: "english", label: "英文界面", input: {props: {today: SAMPLE_TODAY}}},
        ],
        load: async () => (await import("./StatsHeatmapFixture.vue")).default,
    }),
    defineLabFixture<typeof StatsBars>({
        component: "StatsBars",
        scenes: [
            {id: "day", label: "近 30 天：一天一根，有负有零", input: {props: {series: series("30d", 371)}}},
            {id: "week", label: "近一年：一周一根", input: {props: {series: series("1y", 371)}}},
            {id: "month", label: "全部：一月一根", input: {props: {series: series("all", ALL_DAYS)}}},
            {id: "empty", label: "这段时间没有记下字数", input: {props: {series: series("30d", 0)}}},
        ],
        load: async () => (await import("./StatsBarsFixture.vue")).default,
    }),
    defineLabFixture<typeof StatsSettingsPage>({
        component: "StatsSettingsPage",
        noInput: "唯一的属性是清除函数，由夹具按场景给出结果",
        scenes: [
            {id: "idle", label: "设置里的“统计”页"},
            {id: "confirm", label: "确认框"},
            {id: "running", label: "正在清除（一直不答）"},
            {id: "done", label: "已清除"},
            {id: "failed", label: "清除失败：统计不可用"},
            {id: "english", label: "英文界面：清除失败，结果未知"},
        ],
        load: async () => (await import("./StatsSettingsPageFixture.vue")).default,
    }),
];
