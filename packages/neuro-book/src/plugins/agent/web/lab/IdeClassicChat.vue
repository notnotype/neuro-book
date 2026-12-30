<script setup lang="ts">
/**
 * 完整 IDE 实景（`WorkbenchSurface` 的 `ide-classic-chat*`）右栏里的那场对话：真的 `AgentConversationView`，头按 MessagesHost 的画法送进
 * 工作台面板头的槽位。样本固定，看双气泡左齐、模型铭牌与思考星标、轮末汇总、过程竖线与出错气泡；能打字、换模型、调思考档、重试。
 */
import {computed, ref, shallowRef} from "vue";
import {createAgentContext, createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentConversationServices, AgentViewAction, MessageView, RunSpanView, ToolCallView} from "@notnotype/nb-agent-ui";
import {AgentConversationView, builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {PromptEditor, PromptTextView} from "@notnotype/nb-markdown/prompt";
import {IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import BotFaceSwitch from "nbook/plugins/agent/web/components/BotFaceSwitch.vue";
import type {BotFaceOption} from "nbook/plugins/agent/web/components/BotFaceSwitch.vue";
import BotQuickSwitch from "nbook/plugins/agent/web/components/BotQuickSwitch.vue";
import type {QuickSwitchContact} from "nbook/plugins/agent/web/components/quick-switch";
import {useShowcaseConversation} from "nbook/plugins/agent/web/components/showcase-conversation";
import {AVATAR_AYAN, AVATAR_XIAOMAN, NOW, RUNTIME, triggerMenu} from "nbook/plugins/agent/web/components/showcase-samples";
import {APPROVAL_OPTIONS} from "nbook/plugins/agent/web/session-settings";
import {nbookMarkdownHost} from "nbook/plugins/markdown/web/host";
import {providerIcon} from "nbook/ui/provider-icons";

import {provideAgentPageText} from "./agent-page-text";

/** 与工作台给视图的标题区同一个形状（`PanelHeadSlots`）。 */
type HeadSlots = {readonly start: HTMLElement; readonly title: HTMLElement; readonly afterTitle?: HTMLElement; readonly end: HTMLElement; readonly handle: HTMLElement};

const props = defineProps<{
    slots: HeadSlots | null;
    avatar: string;
    /** `chat` 常规，`error` 最后一轮刚出错、能重试，`fault` 出错且输入框上方有故障浮签。 */
    variant: "chat" | "error" | "fault";
}>();

provideAgentPageText("ide-classic-chat");
provideMarkdownHost(nbookMarkdownHost({}));
const renderers: AgentViewRenderers = {
    icons: (icon) => (icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null),
    markdown: MarkdownDisplay,
    promptEditor: PromptEditor,
    promptTextView: PromptTextView,
};
const registry = createAgentViewRegistry([...builtinContributions, {
    source: "showcase",
    toolbarButtons: [{id: "showcase.sticker", icon: "i-lucide-smile-plus", label: "表情", placement: "after-add", action: {type: "showcase:sticker"}}],
}]);

const GEMINI = "google/gemini-4-hydrogen";
const OPUS = "anthropic/opus";
const at = (minutes: number, seconds = 0): number => NOW - minutes * 60_000 + seconds * 1000;
const call = (id: string, name: string, args: ToolCallView["args"], text: string): ToolCallView => ({id, name, status: "success", args, result: {text, truncated: false}});
const user = (id: string, timestamp: number, text: string): MessageView => ({kind: "user", id, timestamp, intent: "normal", blocks: [{kind: "text", text}], contentOmitted: false});

const HISTORY: readonly MessageView[] = [
    user("u1", at(20), "第三章中段的回忆太拖了，帮我压一压，雨夜那段对话要保留。"),
    {
        kind: "assistant", id: "a1", timestamp: at(20, 9), status: "done", text: "先把三处回忆并到药铺后门那一段，再看第四章的承接。",
        thinking: "中段三段回忆都在讲同一件事：陈砚离开过。合成一段，留最具体的那个动作。雨夜的对话不能动。", model: GEMINI, effort: "low",
        usage: {input: 9_100, output: 160, cacheRead: 4_600, cacheWrite: 0, cost: 0.0051},
        toolCalls: [
            call("t1", "read", {path: "正文/03.md"}, "第三章正文，共 3,182 字"),
            call("t2", "edit", {path: "正文/03.md", edits: [{oldText: "他又想起那年冬天。\n雪下得很大。\n陈砚走的时候没有回头。\n他追到巷口。\n灯已经灭了。\n后来他常常梦见那条巷子。\n梦里灯总是亮着。\n他一次也没有追上。\n醒来时天还没亮。", newText: "陈砚走的那年冬天，他追到药铺后门。\n灯灭了，门闩上还挂着半截红绳。\n他没有再追。"}]}, "已写入"),
        ],
        contentOmitted: false,
    },
    {
        kind: "assistant", id: "a2", timestamp: at(20, 41), status: "done", text: "第三章已经压好了：\n\n- 中段三处回忆**合并为一段**，删去约 400 字重复；\n- 雨夜对话保留并前移，衔接更紧；\n- 第四章开头删去一句多余的承接。",
        thinking: "", model: GEMINI, effort: "low", usage: {input: 10_500, output: 340, cacheRead: 7_200, cacheWrite: 0, cost: 0.0062}, toolCalls: [], contentOmitted: false,
    },
    user("u2", at(12), "很好，第五章也照这个节奏过一遍，顺便看看怀表的线索断没断。"),
    {
        kind: "assistant", id: "a3", timestamp: at(12, 74), status: "done", text: "通读完了，怀表这条线没断，但第五章里隔得太久：\n\n| 位置 | 写了什么 | 建议 |\n| --- | --- | --- |\n| 第 2 段 | 表蒙有一道细纹 | 保留 |\n| 第 9 段 | 只说“那块表” | 点明是船坞那块 |\n\n要压的有两段，等你点头我再动手。",
        thinking: "", model: OPUS, effort: "high", usage: {input: 12_800, output: 1_240, cacheRead: 38_400, cacheWrite: 2_100, cost: 0.0871}, toolCalls: [], contentOmitted: false,
    },
];
const FAILED: readonly MessageView[] = [
    user("u3", at(2), "接着把第六章的开头写得更有悬念。"),
    {
        kind: "error", id: "e1", timestamp: at(2, 12), message: "模型服务没有接受这次请求（400）。", retryable: true,
        detail: {status: 400, code: "INVALID_ARGUMENT", message: "Request contains an invalid argument.", request: 7},
    },
];
const SPANS: readonly RunSpanView[] = [{from: at(20), to: at(20, 41)}, {from: at(12), to: at(12, 74)}, {from: at(2), to: at(2, 12)}];

const provider = (key: string, fallback: string) => ({kind: "key" as const, set: "provider" as const, key, fallback});
const failed = ref(props.variant !== "chat");
const fault = ref(props.variant === "fault");
const extra = shallowRef<readonly MessageView[]>([]);
const conversation = useShowcaseConversation({
    now: () => NOW,
    phase: "正在思考",
    held: "你停止了这一轮",
    initial: () => ({
        ...RUNTIME,
        models: [{key: GEMINI, label: "Gemini 4 Hydrogen", supportsImages: true, group: "Google", groupId: "google", contextWindow: 1_000_000, reasoning: true}, ...RUNTIME.models],
        groups: [{id: "google", name: "Google", icon: provider("google", "Google")}, ...(RUNTIME.groups ?? [])],
        modelKey: GEMINI,
        effectiveModel: null,
        thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
        effort: {kind: "levels", levels: ["low", "medium", "high", "xhigh", "max"], canOff: true, verified: true, value: "low", source: "session"},
        modes: [
            {key: "normal", label: "普通", icon: "i-lucide-feather"},
            {key: "plan", label: "计划", icon: "i-lucide-clipboard-list"},
        ],
        mode: "normal",
        approval: {value: "ask", options: [...APPROVAL_OPTIONS]},
        resume: null,
        queued: [],
        attachments: [],
        recall: [],
        draft: {text: "", version: 0},
    }),
});

const ctx = computed<AgentConversationContext>(() => createAgentContext({
    session: {id: "ide-classic", title: "星璃", summary: "主笔搭子", profileName: "星璃", profileIcon: "i-lucide-sparkles", avatar: props.avatar, identity: {name: "星璃", avatar: props.avatar}, archived: false, summaryState: "idle"},
    availability: {status: "ready", message: "", actions: []},
    interaction: {
        placement: "dock", canSend: true, canChangeRuntime: true, canChangeMode: true, canAnswer: true, canSteer: true, canQueue: true, canStop: true, canCreate: false,
        canMutateHistory: true, canManageModels: true, canRegisterAttachments: true, canInspectContext: true, triggers: ["@", "/", "$"], commands: ["compact", "model", "plan", "mode"],
    },
    run: conversation.run.value,
    runSpans: [...SPANS],
    messages: [...HISTORY, ...(failed.value ? FAILED : []), ...extra.value, ...conversation.sent.value],
    composer: {
        ...conversation.composer.value,
        resume: failed.value ? "error" : null,
        ...(fault.value ? {fault: {tone: "warning" as const, title: "Gemini 4 Hydrogen 暂时用不了", message: "额度用完了，换一个模型接着写。", actions: [{id: "switch", label: "换模型"}, {id: "dismiss", label: "已处理"}]}} : {}),
    },
    usage: {contextTokens: 132_000, contextLimit: 1_000_000, totalTokens: 162_400, input: 58_300, output: 3_100, cacheRead: 98_900, cacheWrite: 2_100, cacheHitRate: 0.62, cost: 0.0713, currency: "USD"},
    now: NOW,
}));

const services: AgentConversationServices = {
    resolveTriggerMenu: triggerMenu,
    resolveAttachmentUrl: (target) => conversation.attachmentUrl(target),
};

function onAction(action: AgentViewAction): void {
    if (action.type === "availability.act") {
        fault.value = false;
        return;
    }
    if (action.type === "run.continue" && failed.value) {
        failed.value = false;
        const {modelKey, effort} = conversation.composer.value;
        extra.value = [FAILED[0]!, {kind: "assistant", id: "a4", timestamp: NOW, status: "done", text: "第六章开头改成先听见汽笛、再看见空着的船位，沈遥的名字压到第三段才出现。", thinking: "", model: modelKey ?? GEMINI, effort: effort?.value ?? "low", usage: {input: 6_200, output: 420, cacheRead: 21_000, cacheWrite: 0, cost: 0.0094}, toolCalls: [], contentOmitted: false}];
        return;
    }
    conversation.handle(action);
}

// ─── 头：与 MessagesHost 送进面板头的同一组零件 ───────────────────────────

const CONTACTS: readonly QuickSwitchContact[] = [
    {key: "lyra", name: "星璃", avatar: props.avatar, activity: "idle", unread: 0},
    {key: "ayan", name: "墨离", avatar: AVATAR_AYAN, activity: "waiting", unread: 1, status: {kind: "waiting", text: "等你确认改稿"}},
    {key: "xiaoman", name: "阿樵", avatar: AVATAR_XIAOMAN, activity: "idle", unread: 0},
];
const FACES: readonly BotFaceOption[] = [
    {value: "chat", label: "聊天", iconClass: "i-lucide-message-square"},
    {value: "delegates", label: "委托单", iconClass: "i-lucide-clipboard-list", count: 2},
    {value: "files", label: "记忆", title: "记忆与文件", iconClass: "i-lucide-book-open"},
];
const HOST_MENU: readonly DropdownMenuItemData[] = [
    {id: "float", label: "在独立窗口打开", iconClass: "i-lucide-picture-in-picture-2"},
    {id: "maximize", label: "最大化", iconClass: "i-lucide-maximize-2"},
];
const face = ref("chat");
const targets = computed(() => {
    if (props.slots === null) return null;
    const {start, title, afterTitle, end, handle} = props.slots;
    return {start, title, ...(afterTitle === undefined ? {} : {afterTitle}), end, anchor: handle};
});
</script>

<template>
    <div class="ide-classic-chat" data-ide-classic-chat :data-variant="props.variant">
        <AgentConversationView
            class="h-full w-full"
            :ctx="ctx"
            :services="services"
            :registry="registry"
            :renderers="renderers"
            head-align="start"
            :head-targets="targets"
            :host-menu="HOST_MENU"
            status-bar
            @action="onAction"
        >
            <template #head-after>
                <BotFaceSwitch v-model="face" :options="FACES" label="聊天与委托单" :host-el="props.slots?.afterTitle ?? null" />
            </template>
        </AgentConversationView>
        <template v-if="props.slots !== null">
            <Teleport :to="props.slots.title"><span class="ide-classic-chat__chevron i-lucide-chevron-down" aria-hidden="true" /></Teleport>
            <Teleport v-if="props.slots.afterTitle !== undefined" :to="props.slots.afterTitle">
                <BotQuickSwitch class="ide-classic-chat__quick" :contacts="CONTACTS" current-key="lyra" :include-current="false" :host-el="props.slots.afterTitle" label="高频搭子快切" />
            </Teleport>
            <Teleport :to="props.slots.end"><IconButton class="ide-classic-chat__new" size="xs" icon-class="i-lucide-plus" title="新开一场对话" aria-label="新开一场对话" data-ide-classic-new /></Teleport>
        </template>
    </div>
</template>

<style scoped>
.ide-classic-chat {
    height: 100%;
    min-height: 0;
}

.ide-classic-chat__chevron {
    order: 11;
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.ide-classic-chat__quick {
    order: -2;
}

.ide-classic-chat__new {
    order: -1;
}
</style>

<!-- 与 MessagesHost 对面板头写的几条相同。 -->
<style>
[data-panel-head]:has([data-ide-classic-new]) [data-hover-actions="frame"] {
    display: none;
}

[data-panel-head]:has([data-ide-classic-new]) [data-panel-head-after] {
    flex: 1 1 auto;
    min-width: 0;
}

[data-panel-head]:has([data-ide-classic-new]) [data-delegates-switch] {
    margin-left: auto;
}

[data-panel-head]:has([data-ide-classic-new]) .acv-head__sep {
    order: 1;
    height: 14px;
}

[data-panel-head]:has([data-ide-classic-new]) [data-header-avatar] {
    border-radius: 6px;
}
</style>
