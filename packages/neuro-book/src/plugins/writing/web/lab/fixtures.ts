import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type DraftActions from "nbook/plugins/writing/web/components/DraftActions.vue";
import type DraftArtifact from "nbook/plugins/writing/web/components/DraftArtifact.vue";

/** 会话与运行由包装组件在内存里建（`sample-run.ts`）；场景的输入只是占位，不读。 */
const handle = {project: "p-ferry", run: "run-write", state: {value: "ready" as const}, summary: {value: null}, graph: {value: null}, live: {value: {}}, stopping: {value: false}};
const placeholder = {props: {handle}};
const load = async () => (await import("./WritingFixture.vue")).default;

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof DraftArtifact>({
        component: "DraftArtifact",
        scenes: [
            {id: "loop", label: "在运行视图里：审修两轮的图、改动对照与留住的原句", input: placeholder},
            {id: "single", label: "在运行视图里：直出一步，图收成一行", input: placeholder},
            {id: "writing", label: "在运行视图里：正在写初稿", input: placeholder},
            {id: "versions", label: "只看候选稿：三稿可换", input: placeholder},
            {id: "rolled-back", label: "最后一稿被回退", input: placeholder},
            {id: "loop-english", label: "英文界面", input: placeholder},
        ],
        load,
    }),
    defineLabFixture<typeof DraftActions>({
        component: "DraftActions",
        scenes: [
            {id: "ready", label: "三个动作都能用", input: placeholder},
            {id: "changed", label: "会换掉改过的正文：收下前先问", input: placeholder},
        ],
        load,
    }),
];
