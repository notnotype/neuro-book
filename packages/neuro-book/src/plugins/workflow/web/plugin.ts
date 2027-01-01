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

import {computed, watch} from "vue";

import {OPEN_REQUESTS_COMMAND} from "nbook/plugins/agent/shared/contracts";
import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_ACTIVE_DOCUMENT_KEY, EDITOR_ACTIVE_PAGE_TYPE_KEY, EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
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
export const WORKFLOW_RUN_PAGE = "nbook.workflow.run";

/** 右栏“更多”与底部入口条页签里工作流那一行：几次在跑、几次停着等用户拿主意。 */
export function runsFace(runs: readonly Pick<FlowRunSummary, "state">[]): ViewEntryFace {
    const running = runs.filter((run) => run.state === "running").length;
    const waiting = runs.filter((run) => run.state === "waiting").length;
    if (waiting > 0) {
        return {
            waiting,
            detail: running > 0 ? workflowText("views.runs.both", {running, waiting}) : workflowText("views.runs.waiting", {waiting}),
            stripBadge: {text: workflowText("views.runs.stripWaiting", {waiting}), tone: "warn"},
        };
    }
    return running > 0
        ? {
            detail: workflowText("views.runs.running", {running}),
            stripBadge: {text: workflowText("views.runs.stripRunning", {running}), tone: "info"},
        }
        : {};
}
/** `agent.toolCards` 的点 id：跨插件的运行时导入只能指向对方的 `shared/contracts.ts`，所以写字面量。 */
const TOOL_CARDS_POINT = "agent.toolCards";

const OPEN_ARGS = Type.Object({run: Type.String({minLength: 1}), node: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
const OPEN_DECLARATION: WrittenCommandDeclaration = {
    category: workflowText("views.runs.title"),
    description: "Open one workflow run's live topology graph in the main editor canvas.",
    args: OPEN_ARGS,
    effect: "write",
    // 图是给人看的；Agent 用 workflow_status 读进度。
    expose: {agent: "never"},
};

const VIEW_DECLARATION: WrittenViewDeclaration = {icon: "i-lucide-workflow", location: "panel", order: 5, layout: "fill", revealRegion: false};
const RUN_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-workflow", instances: true, restore: true};

export const workflowBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        // 启动即激活：对话里的卡片、别的插件的胶囊都要跟着窗口一起有。
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: notificationsKey}, {key: commandServiceKey}, {key: windowProjectKey, required: false}, {key: publicStateKey, required: false}],
        provides: [workflowRunsUiKey],
        contributions: [
            {capability: WORKBENCH_VIEWS_POINT, id: WORKFLOW_VIEW, declaration: VIEW_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: WORKFLOW_RUN_PAGE, declaration: RUN_PAGE_DECLARATION},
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
            // 主画布分屏切去章节正文或其他页面时同步清除/恢复底栏列表激活高亮。
            const stateResolved = await context.services.resolve(publicStateKey);
            if (stateResolved.status === "resolved") {
                const state = stateResolved.instance;
                const readText = (key: string): string => {
                    const entry = state.read(key);
                    return entry.status === "ready" && typeof entry.value === "string" ? entry.value : "";
                };
                const activePageType = computed(() => readText(EDITOR_ACTIVE_PAGE_TYPE_KEY));
                const activeDocument = computed(() => readText(EDITOR_ACTIVE_DOCUMENT_KEY));
                context.onStop(watch([activePageType, activeDocument], ([pageType, doc], [prevPageType, prevDoc]) => {
                    if (pageType === WORKFLOW_RUN_PAGE) {
                        const mounted = session.activeMountedRun();
                        if (session.opened.value === null && mounted !== null) session.show(mounted, null);
                    } else if (prevPageType === WORKFLOW_RUN_PAGE || (doc !== "" && doc !== prevDoc)) {
                        session.show(null);
                    }
                }));
            }
            const show = async (run: string, node: string | null) => {
                session.show(run, node);
                return await commands.execute(OPEN_PAGE_COMMAND, {id: WORKFLOW_RUN_PAGE, arg: run}, {source: "user"});
            };
            const openRun = async (run: string, node: string | null): Promise<void> => {
                const opened = await show(run, node);
                if (!opened.ok) notifications.notify({tone: "warning", title: workflowText("views.runs.title"), message: opened.reason});
            };
            context.onStop(provideRunCardEnv({project, opened: session.opened, track: store.track, open: (run, node) => void openRun(run, node)}));

            const view: ViewImplementation & ViewEntryOptIn = {
                ...boundComponent("WorkflowRunsView", () => import("./components/WorkflowRunsView.vue"), () => ({
                    session,
                    onOpenRun: (run: string) => void openRun(run, null),
                })),
                [VIEW_ENTRY]: () => runsFace(store.runs.value),
                badge: () => {
                    const waiting = store.runs.value.filter((item) => item.state === "waiting").length;
                    return waiting > 0 ? waiting : null;
                },
            };
            const runPage: EditorPageImplementation<{selected: string | null}> = {
                ...boundComponent("WorkflowRunPage", () => import("./components/WorkflowRunPage.vue"), () => ({
                    session,
                    // 没装 Agent 时没有“模型请求”页，入口不画。
                    ...(commands.get(OPEN_REQUESTS_COMMAND).ok ? {onRequests: (run: string) => void commands.execute(OPEN_REQUESTS_COMMAND, {task: run}, {source: "user"})} : {}),
                })),
                initialState: () => ({selected: null}),
                title: (arg) => {
                    const summary = store.runs.value.find((item) => item.run === arg);
                    return summary?.title ?? summary?.flow ?? workflowText("editorPages.run.title");
                },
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
                    [EDITOR_PAGES_POINT]: {[WORKFLOW_RUN_PAGE]: runPage},
                    [COMMANDS_POINT]: {[OPEN_RUN_COMMAND]: open},
                    [TOOL_CARDS_POINT]: Object.fromEntries(Object.keys(CARD_DECLARATIONS).map((id) => [id, CARD_IMPLEMENTATION])),
                },
            };
        },
    })],
};
