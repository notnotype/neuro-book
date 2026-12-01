/**
 * w00053 t09（统计视图的入口与重新设计）第 1 轮静态稿：统计页改成“写作”“模型用量”两个分页，设置“统计”页加“打开统计”。
 * 评审板在那个 Task 的 artifacts/review。
 */
import {defineLabFixture} from "../../scene-kit";
import type StatsPageR1 from "./StatsPageR1.vue";
import type StatsSettingsR1 from "./StatsSettingsR1.vue";

type PageProps = InstanceType<typeof StatsPageR1>["$props"];
const page = (id: string, label: string, props: PageProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof StatsPageR1>({
        component: "StatsPageR1",
        scenes: [
            page("writing", "写作：近 30 天", {tab: "writing", range: "30d"}),
            page("writing-7d", "写作：近 7 天", {tab: "writing", range: "7d"}),
            page("writing-year", "写作：近一年，一周一根", {tab: "writing", range: "1y"}),
            page("models", "模型用量：近 30 天，按 token", {tab: "models", range: "30d"}),
            page("models-cost", "模型用量：近 30 天，按费用", {tab: "models", range: "30d", metric: "cost"}),
            page("models-7d", "模型用量：近 7 天", {tab: "models", range: "7d"}),
            page("models-year", "模型用量：近一年", {tab: "models", range: "1y"}),
            page("sparse", "刚装上：零星几天", {tab: "writing", range: "30d", data: "sparse"}),
            page("empty", "清除之后：什么都没有", {tab: "writing", range: "30d", data: "empty"}),
            page("empty-models", "清除之后：模型用量", {tab: "models", range: "30d", data: "empty"}),
        ],
        load: async () => (await import("./StatsPageR1Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof StatsSettingsR1>({
        component: "StatsSettingsR1",
        noInput: "静态稿，没有 props",
        scenes: [{id: "default", label: "设置里的“统计”页：多一行“打开统计”"}],
        load: async () => (await import("./StatsSettingsR1Fixture.vue")).default as never,
    }),
];
