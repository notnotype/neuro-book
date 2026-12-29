import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type WorkflowRunCard from "nbook/plugins/workflow/web/components/WorkflowRunCard.vue";
import type WorkflowRunPage from "nbook/plugins/workflow/web/components/WorkflowRunPage.vue";
import type WorkflowRunsView from "nbook/plugins/workflow/web/components/WorkflowRunsView.vue";

/** 运行与对话由包装组件在内存里建（`sample-session.ts`）；场景的输入只是占位，不读。 */
const view = {props: {context: {id: "nbook.workflow.runs", generation: 1, visible: {value: true}, location: {value: "panel" as const}}, session: {runs: {value: []}, bound: true, opened: {value: null}}}};
const page = {props: {context: {recent: [] as readonly string[], arg: "run-waiting", state: {selected: "t/gate"}}, session: {runs: {value: []}, bound: true, opened: {value: null}}}};
const card = {props: {call: {status: "success", args: {}}, sessionId: null}};

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof WorkflowRunsView>({
        component: "WorkflowRunsView",
        scenes: [
            {id: "list", label: "底部面板运行列表：在跑的写已用时，停下的写时刻", input: view},
            {id: "list-narrow", label: "列表，窄屏 390 宽", input: view},
            {id: "empty", label: "还没有运行", input: view},
            {id: "list-english", label: "英文界面", input: view},
        ],
        load: async () => (await import("./WorkflowRunsFixture.vue")).default,
    }),
    defineLabFixture<typeof WorkflowRunPage>({
        component: "WorkflowRunPage",
        scenes: [
            {id: "open", label: "主画布活态拓扑图：等人裁定的运行与节点检视器", input: page},
            {id: "open-narrow", label: "主画布运行页，窄宽布局", input: page},
            {id: "open-english", label: "主画布运行页，英文界面", input: page},
        ],
        load: async () => (await import("./WorkflowRunsFixture.vue")).default,
    }),
    defineLabFixture<typeof WorkflowRunCard>({
        component: "WorkflowRunCard",
        scenes: [
            {id: "beside", label: "右栏对话紧凑卡 + 中间主画布同一次运行拓扑图", input: card},
            {id: "chat", label: "等人裁定、查进度、正在启动、没能启动", input: card},
            {id: "chat-english", label: "英文界面", input: card},
        ],
        load: async () => (await import("./WorkflowRunsFixture.vue")).default,
    }),
];
