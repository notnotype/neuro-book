/**
 * 打开反馈窗口的入口（docs/specs/feedback/messages.md 输出 1、17、18）：命令 `nbook.feedback.open`（进命令面板，不绑快捷键）、帮助菜单里的
 * “反馈”、工作台页的浮层 `nbook.feedback.window`，以及对话里 `feedback_draft` 卡片“审阅”要用的打开函数（`card-context.ts`）。
 * 通知的“审阅”（`invite.ts`）也只经这条命令，所以三个入口落在同一处。
 *
 * 浮层总是贡献：贡献点要求每条贡献都有实现。窗口本身在 `window-host.ts`，这里只接线；`.vue` 只在 `load()` 里动态导入（插件的合同测试在
 * bun test 里导入本文件，bun 不能加载 `.vue`）。
 *
 * 命令参数 `{tab?, draftId?}`：给了 `draftId` 时在“写反馈”页打开那份草稿（`tab` 不看）；没给时 `write` 或缺省是一份空白的新草稿，其余切到
 * 对应的页签。点“审阅”时草稿若还归 Agent，归用户由会话的 `enter` 做（`session.ts`），这里不重复。
 *
 * 草稿来源会话的标题读 `nbook.agent` 的会话列表（浏览器可调的远程合同）；没有 Agent 的窗口、列表读不到时标题为空，窗口写“来自一次已删除的对话”。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {defineComponent, onBeforeUnmount} from "vue";

import {agentSessionsContract} from "nbook/plugins/agent/shared/contracts";
import {COMMANDS_POINT, commandServiceKey, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {WORKBENCH_OVERLAYS_POINT, WORKBENCH_TITLEBAR_MENU_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {TitlebarMenuItemDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {windowDesktopKey} from "nbook/shared/host";

import {FEEDBACK_PLUGIN} from "../shared/contracts";
import {issuesContract} from "../shared/issues";
import {messagesContract} from "../shared/messages";
import {feedbackText} from "../shared/text";
import {setFeedbackDraftOpener} from "./card-context";
import {windowEnvironment} from "./environment";
import {remoteIssuesApi} from "./issues";
import {remoteMessagesApi} from "./session";
import {createFeedbackWindowHost, OPEN_FEEDBACK_COMMAND} from "./window-host";
import type {FeedbackOpenRequest} from "./window-host";

export {OPEN_FEEDBACK_COMMAND};
const WINDOW_OVERLAY = "nbook.feedback.window";

const MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    // 帮助组的第 3 项：欢迎 1、文档 2。
    {id: "nbook.feedback.menu.open", declaration: {group: "help", section: "1_help", order: 3, command: OPEN_FEEDBACK_COMMAND}},
];

const OPEN_DECLARATION: WrittenCommandDeclaration = {
    category: feedbackText("commands.category"),
    description: "Open the feedback window: write feedback to the developers, review drafts the Agent wrote, or look at sent feedback. With draftId the draft opens on the write page.",
    args: Type.Object({
        tab: Type.Optional(Type.Union([Type.Literal("write"), Type.Literal("drafts"), Type.Literal("sent"), Type.Literal("issues")])),
        draftId: Type.Optional(Type.String({minLength: 1})),
    }, {additionalProperties: false}),
    // 没给 draftId 时会新建一份草稿。
    effect: "write",
    // 草稿由用户审阅：Agent 不能替用户打开窗口。
    expose: {agent: "never"},
};

export const openEntry = defineEntry({
    id: "open",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: commandServiceKey, required: false}, {key: windowDesktopKey, required: false}],
    contributions: [
        {capability: COMMANDS_POINT, id: OPEN_FEEDBACK_COMMAND, declaration: OPEN_DECLARATION},
        ...MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
        {capability: WORKBENCH_OVERLAYS_POINT, id: WINDOW_OVERLAY, declaration: {}},
    ],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const settings = context.services.require(settingsKey);
        // 设置窗口等没有命令服务的页不装工作台：贡献点要求每条贡献都有实现，所以照常交出，只是不接卡片的打开函数；
        // 那里没有浮层挂着，命令回 `unavailable`。
        const [commandsResolved, desktopResolved] = await Promise.all([
            context.services.resolve(commandServiceKey, {signal: context.signal}),
            context.services.resolve(windowDesktopKey, {signal: context.signal}),
        ]);
        const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;
        const inDesktop = desktopResolved.status === "resolved" && desktopResolved.instance.available;
        // 同问卷的诊断：一律 `warn`、不带错误码，失败原因放在 `failure` 里。
        const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: FEEDBACK_PLUGIN}});
        };
        const agent = context.remote.use(agentSessionsContract);
        const host = createFeedbackWindowHost({
            api: remoteMessagesApi(context.remote.use(messagesContract)),
            issues: remoteIssuesApi(context.remote.use(issuesContract)),
            environment: () => windowEnvironment({desktop: inDesktop, locale: displayLocale(settings)}),
            loadTitles: async () => {
                const listed = await agent.list({});
                if (!listed.ok) return null;
                return new Map(listed.value.map((session) => [session.id, session.title]));
            },
            warn,
        });
        context.onStop(() => void host.dispose());

        // 卡片的“审阅”：同命令一条路，参数只有草稿编号。
        if (commands !== null) {
            context.onStop(setFeedbackDraftOpener((draftId, tab) => {
                void commands.execute(OPEN_FEEDBACK_COMMAND, tab === undefined ? {draftId} : {tab}, {source: "user"});
            }));
        }

        const overlay: WorkbenchOverlayImplementation = {
            load: async () => {
                const component = (await import("./components/FeedbackWindow.vue")).default;
                return defineComponent({name: "FeedbackWindowOverlay", setup: () => {
                    onBeforeUnmount(host.attach());
                    return () => host.render(component);
                }});
            },
        };
        return {contributions: {
            [COMMANDS_POINT]: {
                [OPEN_FEEDBACK_COMMAND]: {
                    run: async (args: unknown) => {
                        // 没有浮层的窗口（设置窗口、没装工作台的页）里不新建会话：界面上什么也不出现，却会留下一份空白草稿。
                        if (!host.attached()) return {ok: false, code: "unavailable", reason: feedbackText("commands.open.unmounted")};
                        await host.show(args as FeedbackOpenRequest);
                        return {ok: true, value: null};
                    },
                },
            },
            [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(MENU_ITEMS),
            [WORKBENCH_OVERLAYS_POINT]: {[WINDOW_OVERLAY]: overlay},
        }};
    },
});
