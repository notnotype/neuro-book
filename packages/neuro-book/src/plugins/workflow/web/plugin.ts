/**
 * `nbook.workflow` 的浏览器入口（docs/specs/workflow/host.md 的“窗口里的运行视图”）：每个窗口一份运行清单，贡献“工作流”视图与打开一次
 * 运行的命令，给对话里的 `workflow_run`、`workflow_status` 画卡片，并把跟踪、打开与放产物的服务交给别的插件。
 *
 * 流程是谁的、产物长什么样，这里都不认识：主人经 `workflowRunsUiKey` 的 `contribute` 放自己的组件。
 */

import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {Type} from "typebox";
import type {Static} from "typebox";

import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {notificationsKey, VIEW_ENTRY, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ViewEntryFace, ViewEntryOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {WrittenViewDeclaration} from "nbook/plugins/workbench/shared/views";
import type {ViewImplementation} from "nbook/plugins/workbench/web/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import {boundComponent} from "nbook/ui/bound-component";

import {descriptor} from "../plugin";
import {OPEN_RUN_COMMAND, workflowRunsContract, workflowRunsUiKey} from "../shared/contracts";
import {workflowText} from "../shared/text";
import {provideRunCardEnv} from "./card-env";
import type {FlowRunSummary} from "../shared/contracts";
import {createRunsStore} from "./runs";
import {createRunsUiSession} from "./runs-ui";
import {CARD_DECLARATIONS, CARD_IMPLEMENTATION} from "./tool-cards";

export const WORKFLOW_VIEW = "nbook.workflow.runs";

/** 右栏“更多”里工作流那一行：几次在跑、几次停着等用户拿主意。 */
export function runsFace(runs: readonly Pick<FlowRunSummary, "state">[]): ViewEntryFace {
    const running = runs.filter((run) => run.state === "running").length;
    const waiting = runs.filter((run) => run.state === "waiting").length;
    if (waiting > 0) return {waiting, detail: running > 0 ? workflowText("views.runs.both", {running, waiting}) : workflowText("views.runs.waiting", {waiting})};
    return running > 0 ? {detail: workflowText("views.runs.running", {running})} : {};
}
/** 工作台的命令，公开合同（docs/specs/workbench/views.md 输出 14）。 */
const OPEN_VIEW_COMMAND = "nbook.view.open";
/** `agent.toolCards` 的点 id：跨插件的运行时导入只能指向对方的 `shared/contracts.ts`，所以写字面量。 */
const TOOL_CARDS_POINT = "agent.toolCards";

const OPEN_ARGS = Type.Object({run: Type.String({minLength: 1}), node: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
const OPEN_DECLARATION: WrittenCommandDeclaration = {
    category: workflowText("views.runs.title"),
    description: "Show one workflow run's live graph in the Workflows view.",
    args: OPEN_ARGS,
    effect: "write",
    // 图是给人看的；Agent 用 workflow_status 读进度。
    expose: {agent: "never"},
};

const VIEW_DECLARATION: WrittenViewDeclaration = {icon: "i-lucide-workflow", location: "auxiliarybar", order: 60, layout: "fill", revealRegion: false};

export const workflowBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        // 启动即激活：对话里的卡片、别的插件的胶囊都要跟着窗口一起有。
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: notificationsKey}, {key: commandServiceKey}, {key: windowProjectKey, required: false}],
        provides: [workflowRunsUiKey],
        contributions: [
            {capability: WORKBENCH_VIEWS_POINT, id: WORKFLOW_VIEW, declaration: VIEW_DECLARATION},
            {capability: COMMANDS_POINT, id: OPEN_RUN_COMMAND, declaration: OPEN_DECLARATION},
            ...Object.entries(CARD_DECLARATIONS).map(([id, declaration]) => ({capability: TOOL_CARDS_POINT, id, declaration})),
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const commands = context.services.require(commandServiceKey);
            const notifications = context.services.require(notificationsKey);
            const windowProject = await context.services.resolve(windowProjectKey);
            const project = windowProject.status === "resolved" ? (windowProject.instance.project?.id ?? null) : null;
            const store = createRunsStore({
                remote: context.remote.use(workflowRunsContract),
                project,
                signal: context.signal,
                commandId: () => crypto.randomUUID(),
                refused: (action, summary) => {
                    notifications.notify({tone: "warning", title: summary?.title ?? workflowText("views.runs.title"), message: workflowText(`errors.${action}`)});
                },
                report: (message) => diagnostics.record({level: "warn", event: "workflow.window", message, source: {plugin: descriptor.id}}),
            });
            const session = createRunsUiSession({store, bound: project !== null});
            const show = async (run: string, node: string | null) => {
                session.show(run, node);
                return await commands.execute(OPEN_VIEW_COMMAND, {viewId: WORKFLOW_VIEW}, {source: "user"});
            };
            const openRun = async (run: string, node: string | null): Promise<void> => {
                const opened = await show(run, node);
                if (!opened.ok) notifications.notify({tone: "warning", title: workflowText("views.runs.title"), message: opened.reason});
            };
            context.onStop(provideRunCardEnv({project, track: store.track, open: (run, node) => void openRun(run, node)}));

            const view: ViewImplementation & ViewEntryOptIn = {
                ...boundComponent("WorkflowRunsView", () => import("./components/WorkflowRunsView.vue"), () => ({session})),
                [VIEW_ENTRY]: () => runsFace(store.runs.value),
            };
            const open: CommandImplementation = {
                run: async (args: unknown) => {
                    const {run, node} = args as Static<typeof OPEN_ARGS>;
                    const opened = await show(run, node ?? null);
                    return opened.ok ? {ok: true, value: null} : opened;
                },
            };
            return {
                services: [provideServicePerConsumer(workflowRunsUiKey, (consumer) => session.serviceFor(consumer.plugin ?? "", openRun))],
                contributions: {
                    [WORKBENCH_VIEWS_POINT]: {[WORKFLOW_VIEW]: view},
                    [COMMANDS_POINT]: {[OPEN_RUN_COMMAND]: open},
                    [TOOL_CARDS_POINT]: Object.fromEntries(Object.keys(CARD_DECLARATIONS).map((id) => [id, CARD_IMPLEMENTATION])),
                },
            };
        },
    })],
};
