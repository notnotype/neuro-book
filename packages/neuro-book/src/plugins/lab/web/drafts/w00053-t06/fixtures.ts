/**
 * w00053 t06（本机统计插件）第 1 轮静态稿：编辑区的“统计”标签页与设置里的“统计”页。候选在“没打开作品”与“没增加”的画法、热力图的分档上，
 * 另有常写、刚装上、清除之后三种样本与三个时间范围。评审板在那个 Task 的 artifacts/review。
 */
import {defineLabFixture} from "../../fixtures/define";
import type StatsPageDraft from "./StatsPageDraft.vue";
import type StatsSettingsDraft from "./StatsSettingsDraft.vue";

type PageProps = InstanceType<typeof StatsPageDraft>["$props"];
type SettingsProps = InstanceType<typeof StatsSettingsDraft>["$props"];
const page = (id: string, label: string, props: PageProps) => ({id, label, input: {props}});
const settings = (id: string, label: string, props: SettingsProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof StatsPageDraft>({
        component: "StatsPageDraft",
        scenes: [
            page("default", "常写：没打开作品留细框，固定阈值分档", {marks: "outline-missing", levels: "fixed"}),
            page("fill-missing", "没打开作品是淡底、没增加留细框", {marks: "fill-missing"}),
            page("quantile", "按这一年自己的四分位分档", {levels: "quantile"}),
            page("year", "范围近一年：条形一周一根", {range: "1y"}),
            page("all", "范围全部：条形一月一根", {range: "all"}),
            page("sparse", "刚装上：只有最近零星几天", {data: "sparse"}),
            page("empty", "清除之后：什么都没有", {data: "empty"}),
        ],
        load: async () => (await import("./StatsPageDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof StatsSettingsDraft>({
        component: "StatsSettingsDraft",
        scenes: [
            settings("idle", "设置里的“统计”页", {step: "idle"}),
            settings("confirm", "确认框", {step: "confirm"}),
            settings("done", "清除之后", {step: "done"}),
        ],
        load: async () => (await import("./StatsSettingsDraftFixture.vue")).default as never,
    }),
];
