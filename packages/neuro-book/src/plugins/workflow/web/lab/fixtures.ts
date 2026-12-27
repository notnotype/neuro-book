import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type WorkflowRunCard from "nbook/plugins/workflow/web/components/WorkflowRunCard.vue";
import type WorkflowRunsView from "nbook/plugins/workflow/web/components/WorkflowRunsView.vue";

/** 运行与对话由包装组件在内存里建（`sample-session.ts`）；场景的输入只是占位，不读。 */
const view = {props: {context: {id: "nbook.workflow.runs", generation: 1, visible: {value: true}, location: {value: "auxiliarybar" as const}}, session: {runs: {value: []}, bound: true, opened: {value: null}}}};
const card = {props: {call: {status: "success", args: {}}, sessionId: null}};

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof WorkflowRunsView>({
        component: "WorkflowRunsView",
        scenes: [
            {id: "list", label: "几次运行：在跑的写已用时，停下的写时刻", input: view},
            {id: "open", label: "打开一次等人裁定的运行", input: view},
            {id: "list-narrow", label: "列表，右栏宽度", input: view},
            {id: "open-narrow", label: "打开一次运行，右栏宽度", input: view},
            {id: "empty", label: "还没有运行", input: view},
            {id: "open-english", label: "英文界面", input: view},
        ],
        load: async () => (await import("./WorkflowRunsFixture.vue")).default,
    }),
    defineLabFixture<typeof WorkflowRunCard>({
        component: "WorkflowRunCard",
        scenes: [
            {id: "beside", label: "对话 320 宽，旁边是同一次运行的图", input: card},
            {id: "chat", label: "等人裁定、查进度、正在启动、没能启动", input: card},
            {id: "chat-english", label: "英文界面", input: card},
        ],
        load: async () => (await import("./WorkflowRunsFixture.vue")).default,
    }),
];
