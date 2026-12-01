/** w00039 t52（编辑版式所见即所得）第 1 轮静态稿；评审板在 t51 的 artifacts/review（两个 Task 同一轮）。 */
import {defineLabFixture} from "../../fixtures/define";
import type LayoutEditDraft from "./LayoutEditDraft.vue";

type Props = InstanceType<typeof LayoutEditDraft>["$props"];
const scene = (id: string, label: string, props: Props) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof LayoutEditDraft>({
        component: "LayoutEditDraft",
        scenes: [
            scene("r1-rest", "常态：人物卡是真的、外面一圈淡虚线；说话方式空着写提示", {focus: "none"}),
            scene("r1-card-hover", "指着人物卡：外框换实线、左上角写“人物资料”", {focus: "card-hover"}),
            scene("r1-card-selected", "选中人物卡（点它或键盘走到它）", {focus: "card-selected"}),
            scene("r1-value-hover", "指着性格的值：左上角写字段名", {focus: "value-hover"}),
            scene("r1-empty-hover", "指着空着的说话方式", {focus: "empty-hover"}),
        ],
        load: async () => (await import("./LayoutEditDraftFixture.vue")).default as never,
    }),
];
