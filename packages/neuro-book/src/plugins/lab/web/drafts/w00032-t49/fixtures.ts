/** w00032 t49（插进对话的消息怎么画）的静态稿：第 1 轮 InsertedConversationDraft；评审板在那个 Task 的 artifacts/review。 */
import {defineLabFixture} from "../../fixtures/define";
import type InsertedConversationDraft from "./InsertedConversationDraft.vue";
import type InsertedEntryDraft from "./InsertedEntryDraft.vue";
import {note, stats} from "./samples";

type Props = InstanceType<typeof InsertedConversationDraft>["$props"];
const VARIANTS = {line: "A 信息条目一行", card: "B 轻量卡片"} as const;
const SCENARIOS: ReadonlyArray<readonly [Props["scenario"], string, Partial<Props>?]> = [
    ["between", "两轮之间：命令写的笔记（模型看得到）与字数统计（仅你可见）"],
    ["split", "运行中进来的回执把一轮拆成两组"],
    ["empty", "空对话里只有它"],
    ["several", "连着三条：短的、长的、空正文"],
    ["several", "连着三条，长的那条展开", {openLong: true}],
    ["english", "英文标题与正文"],
];

/** 第 1 轮：两种画法 × 几种情形。 */
const SCENES = (["line", "card"] as const).flatMap((variant) => SCENARIOS.map(([scenario, label, extra], index) => ({
    id: `r1-${variant}-${scenario}${extra?.openLong === true ? "-open" : ""}`,
    label: `${VARIANTS[variant]}：${label}`,
    input: {props: {variant, scenario, ...extra}},
    key: index,
})));

export const fixtures = [
    defineLabFixture<typeof InsertedConversationDraft>({
        component: "InsertedConversationDraft",
        scenes: SCENES.map(({id, label, input}) => ({id, label, input})),
        load: async () => (await import("./InsertedConversationDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof InsertedEntryDraft>({
        component: "InsertedEntryDraft",
        scenes: (["line", "card"] as const).flatMap((variant) => [
            {id: `r1-${variant}-note`, label: `${VARIANTS[variant]}：一行的笔记`, input: {props: {variant, entry: note}}},
            {id: `r1-${variant}-stats`, label: `${VARIANTS[variant]}：多行、仅你可见`, input: {props: {variant, entry: stats}}},
        ]),
        load: async () => (await import("./InsertedEntryDraftFixture.vue")).default as never,
    }),
];
