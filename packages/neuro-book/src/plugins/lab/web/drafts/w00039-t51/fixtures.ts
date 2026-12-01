/** w00039 t51（条目属性对话框）第 1 轮静态稿；评审板在那个 Task 的 artifacts/review。 */
import {defineLabFixture} from "../../fixtures/define";
import type ChecklistDraft from "./ChecklistDraft.vue";
import type PropertiesDraftDialog from "./PropertiesDraftDialog.vue";
import {ITEMS, KIND_PRESETS} from "./samples";

type Props = InstanceType<typeof PropertiesDraftDialog>["$props"];
const scene = (id: string, label: string, props: Props) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof PropertiesDraftDialog>({
        component: "PropertiesDraftDialog",
        scenes: [
            scene("r1-open", "刚打开：人物条目，人物、形象已有，数值去掉过", {kind: "人物"}),
            scene("r1-changed", "改了：加技能、物品栏，去掉形象", {adding: ["nbook.canon.skills", "nbook.canon.inventory"], removing: ["nbook.canon.look"]}),
            scene("r1-kind", "种类改成组织：模板与“适用于”跟着换，已有的模块不动", {changedKind: "组织"}),
            scene("r1-narrow-basic", "窄（390 宽）：从页头的种类打开，先看“基本”", {tab: "basic"}),
            scene("r1-narrow-modules", "窄（390 宽）：从“＋”打开，先看“模块”", {tab: "modules", adding: ["nbook.canon.skills"]}),
        ],
        load: async () => (await import("./PropertiesDraftDialogFixture.vue")).default as never,
    }),
    defineLabFixture<typeof ChecklistDraft>({
        component: "ChecklistDraft",
        scenes: [
            {id: "r1-marks", label: "已有、将添加、将去掉、去掉过", input: {props: {items: ITEMS, kind: "人物", presets: KIND_PRESETS["人物"] ?? []}, model: {modelValue: ["nbook.canon.skills"], removing: ["nbook.canon.look"]}}},
        ],
        load: async () => (await import("./ChecklistDraftFixture.vue")).default as never,
    }),
];
