/**
 * 官网首页交互工作台的纯净内存宿主（零 Lab 依赖）：
 * 为嵌入官网的 `HomepageDesk` 提供内存编辑器菜单、nb-agent-ui 渲染器、服务与领域工具登记，
 * 不引用 Lab 目录或各插件内部开发场景，不含任何开发/调试标记。
 */
import {agentRef, argArray, argString, createAgentContext} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentConversationServices, AgentViewAction, AgentViewContribution, MessageView, ToolCallView, ToolComponentProps, ToolRendererEntry} from "@notnotype/nb-agent-ui";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {PromptEditor, PromptTextView} from "@notnotype/nb-markdown/prompt";
import type {TextPort} from "@notnotype/nb-ui/text-port";
import {computed, defineComponent, h, ref} from "vue";
import type {PropType} from "vue";

import AgentFormRenderer from "nbook/plugins/agent/web/form-renderer.vue";
import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import {EDITING_ACTIONS} from "nbook/plugins/editor/shared/editing";
import type {EditingActionInfo} from "nbook/plugins/editor/shared/editing";
import {editorText} from "nbook/plugins/editor/shared/text";
import type {EditorArea} from "nbook/plugins/editor/web/area";
import {keyEventMatches} from "nbook/plugins/editor/web/key-event";
import {providerIcon} from "nbook/ui/provider-icons";

export function createSiteEditorMenus(area: EditorArea, text: TextPort, options: {readonly commentMargin?: boolean} = {}): EditorMenus {
    const editing = () => area.activeHandle.value?.editing;
    return {
        title: (action) => text.t(editorText(`commands.nbook.edit.${action}.title` as never)),
        label: (key, params) => text.t(editorText(`menus.${key}` as never, params)),
        shortcut: (action) => (EDITING_ACTIONS[action] as EditingActionInfo).keybinding?.replace("Mod", "Ctrl") ?? null,
        matches: (action, event) => {
            const keybinding = (EDITING_ACTIONS[action] as EditingActionInfo).keybinding;
            return keybinding !== undefined && keyEventMatches(keybinding, "other", event);
        },
        keyMatches: (keybinding, event) => keyEventMatches(keybinding, "other", event),
        has: () => false,
        run: (action, args) => void editing()?.run(action, args),
        execute: (command, args) => {
            if (command === "nbook.edit.undo") area.activeHandle.value?.undo?.();
            if (command === "nbook.edit.redo") area.activeHandle.value?.redo?.();
            if (command === "nbook.editor.open" && typeof args?.address === "string") area.open(args.address, {mode: "permanent"});
        },
        contributed: () => [],
        runContributed: () => undefined,
        toolbarVisible: ref(true),
        toolbarPlacement: ref("full"),
        commentMargin: ref(options.commentMargin === true),
        keyLabel: (keybinding) => keybinding.replace("Mod", "Ctrl"),
        notify: (key, params) => area.notify(editorText(`menus.${key}` as never, params)),
        reportError: () => undefined,
    };
}

const siteIcons: NonNullable<AgentViewRenderers["icons"]> = (icon) =>
    icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null;

export const siteAgentRenderers: AgentViewRenderers = {
    icons: siteIcons,
    form: AgentFormRenderer,
    markdown: MarkdownDisplay,
    promptEditor: PromptEditor,
    promptTextView: PromptTextView,
};

const DEMO_PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="#2d1f18"/><text x="320" y="130" font-size="28" text-anchor="middle" fill="#e6bf78">NeuroBook 示意图</text></svg>')}`;

export function siteAgentServices(): AgentConversationServices {
    return {
        resolveAttachmentUrl: () => null,
        resolveTriggerMenu: () => ({items: []}),
        resolveMarkdownAsset: () => Promise.resolve({url: DEMO_PICTURE, release: () => undefined}),
    };
}

const SiteAnswerNode = defineComponent({
    name: "SiteAnswerNode",
    props: {
        call: {type: Object as PropType<ToolComponentProps["call"]>, required: true},
        locale: {type: String as PropType<ToolComponentProps["locale"]>, required: true},
    },
    emits: {
        action: (_payload: AgentViewAction) => true,
    },
    setup(props, {emit}) {
        const conclusion = computed(() => argString(props.call, "conclusion"));
        const conclusionType = computed(() => argString(props.call, "conclusionType"));
        const evidence = computed(() => argArray(props.call, "evidence").filter((refItem): refItem is string => typeof refItem === "string"));
        const evidenceLabel = computed(() => (props.locale === "en-US" ? "Sources" : "依据"));
        return () =>
            h("div", {class: "flex flex-col gap-1.5 rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-subtle)] px-3 py-2 text-[length:var(--text-sm)]"}, [
                h("p", {class: "text-[var(--text-main)]"}, [
                    conclusionType.value
                        ? h("span", {class: "mr-1.5 rounded-[var(--radius-control)] border border-[var(--border-color)] px-1.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]"}, conclusionType.value)
                        : null,
                    conclusion.value,
                ]),
                evidence.value.length > 0
                    ? h("p", {class: "flex flex-wrap items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]"}, [
                        evidenceLabel.value,
                        ...evidence.value.map((refItem) =>
                            h("button", {
                                key: refItem,
                                type: "button",
                                class: "rounded-[var(--radius-control)] px-1 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]",
                                onClick: () => emit("action", {type: "reference.open", target: `paragraph://${refItem}`}),
                            }, refItem),
                        ),
                    ])
                    : null,
            ]);
    },
});

const SiteWordCountStatus = defineComponent({
    name: "SiteWordCountStatus",
    setup() {
        return () => h("span", {class: "inline-flex items-center gap-1 text-[length:var(--text-2xs)] text-[var(--text-muted)]"}, [
            h("span", {class: "i-lucide-file-text h-3 w-3", "aria-hidden": "true"}),
            "本会话 +42 字",
        ]);
    },
});

function answerSummary(call: ToolCallView): string {
    if (call.status !== "error" && call.status !== "invalid") return argString(call, "conclusion");
    const reason = call.error?.split("\n", 1)[0]?.trim() ?? "";
    return reason === "" ? "没有完成" : `退回：${reason}`;
}

const DOMAIN_TOOLS: ToolRendererEntry[] = [
    {
        id: "subject_rag_search",
        toolNames: ["subject_rag_search"],
        category: "explore",
        icon: "i-lucide-brain",
        label: {"zh-CN": "检索记忆", "en-US": "Search memory"},
        summary: (call) => argString(call, "query"),
        groupPhrase: (calls) => agentRef("toolGroup.search", {count: calls.length}),
        presentation: "line",
    },
    {
        id: "agent_lookup",
        toolNames: ["get_session", "get_agent", "get_agent_profile"],
        category: "explore",
        icon: "i-lucide-bot",
        label: {"zh-CN": "查询 Agent", "en-US": "Look up agent"},
        summary: (call) => call.name,
        groupPhrase: (calls) => {
            const kinds = [...new Set(calls.filter((call) => call.status === "success").map((call) => call.name))];
            return kinds.length === 0 ? agentRef("toolGroup.lookup", {count: calls.length}) : {"zh-CN": `查了 ${kinds.join("、")}`, "en-US": `Looked up ${kinds.join(", ")}`};
        },
        presentation: "line",
    },
    {
        id: "subject_memory",
        toolNames: ["subject_memory_update", "subject_event_append"],
        category: "mutate",
        icon: "i-lucide-notebook-pen",
        label: {"zh-CN": "更新记忆", "en-US": "Update memory"},
        summary: (call) => argString(call, "subjectPath"),
        presentation: "line",
    },
    {
        id: "answer",
        toolNames: ["answer"],
        category: "interact",
        icon: "i-lucide-message-square-text",
        label: {"zh-CN": "作答", "en-US": "Answer"},
        summary: answerSummary,
        presentation: "node",
        node: SiteAnswerNode,
        outcome: true,
    },
];

export const siteDomainToolsContribution: AgentViewContribution = {
    source: "site:neurobook-tools",
    tools: DOMAIN_TOOLS,
};

export const siteStatusItemsContribution: AgentViewContribution = {
    source: "site:status-items",
    statusItems: [{id: "site.words", component: SiteWordCountStatus, side: "left", title: "本会话改的字数", description: "来自插件“字数统计”", source: "字数统计"}],
};

const LYRA_T0 = Date.UTC(2026, 9, 12, 21, 15, 0);

export function createSiteLyraContext(avatar: string, messages: readonly MessageView[]): AgentConversationContext {
    const base = createAgentContext({
        session: {
            id: "hp-lyra",
            title: "星璃",
            avatar,
            summary: "",
            profileName: "星璃",
            profileIcon: "i-lucide-feather",
            archived: false,
            summaryState: "idle",
        },
        interaction: {
            canSend: true,
            canSteer: true,
            canQueue: true,
            canAnswer: true,
            canMutateHistory: false,
            canStop: true,
            canRegisterAttachments: true,
            canChangeRuntime: true,
            canArchive: false,
            canRestore: false,
            canOpenTree: false,
            placement: "dock",
            canCreate: false,
            commands: ["compact", "plan", "mode"],
        },
        messages: [...messages],
        branches: {},
        history: {hasMore: false, loading: false, error: null},
    });
    return {
        ...base,
        composer: {
            ...base.composer,
            modes: [
                {key: "normal", label: "普通", icon: "i-lucide-feather"},
                {key: "discuss", label: "讨论", icon: "i-lucide-messages-square"},
                {key: "plan", label: "计划", icon: "i-lucide-clipboard-list"},
            ],
            mode: "discuss",
            recall: [],
            models: [{key: "deepseek-chat", label: "DeepSeek Chat", supportsImages: false}],
            modelKey: "deepseek-chat",
            approval: {
                options: [
                    {key: "ask", label: "每次询问", description: "除读取外，每次调用都需要批准（默认）", icon: "i-lucide-shield-question"},
                    {key: "allow-writes", label: "放行写入", description: "修改文件无需批准，运行命令仍需批准", icon: "i-lucide-pencil-line"},
                    {key: "yolo", label: "全部放行", description: "所有调用都无需批准，仅拒绝规则可拦截", icon: "i-lucide-triangle-alert", danger: true},
                ],
                value: "ask",
            },
        },
        now: LYRA_T0 + 90_000,
    };
}
