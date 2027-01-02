<script setup lang="ts">
/**
 * 稿纸上的单层呼吸式 Agent 轻舱与单处选区轻浮条（同名 .md）：
 * - 停底轻舱：Zone 1 单行活态脉搏轨 + 严格互斥抽屉 + Zone 2 PromptEditor + Zone 3 统一 28px 底工具栏（左模型与工具、右意图与执行）；
 * - 单处浮条：原文摘录头栏（记录 / 换话题 / 落底 / ×）+ PromptEditor + 底部存为批注 / 预设 / 转交搭子 + 任务 / 发送印章；
 * - 严格复用 `AgentRoleModelPicker`、`DropdownMenu`、`Tooltip`、`Button`、`IconButton`、`AgentQueuedMessages` 与 `PromptEditor`。
 */
import {AgentQueuedMessages, AgentRoleModelPicker, useAgentText} from "@notnotype/nb-agent-ui/vue";
import type {InlineDraftRejectReason} from "@notnotype/nb-markdown/editor";
import {parsePromptText, PromptEditor, promptReferenceText} from "@notnotype/nb-markdown/prompt";
import type {PromptEditorMenu, PromptEditorMenuContext, PromptEditorMenuItem, PromptNodeJSON} from "@notnotype/nb-markdown/prompt";
import {promptSkillText} from "@notnotype/nb-markdown/prompt-text";
import {Button, DropdownMenu, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import {
    INLINE_INSTRUCTION_MAX,
    INLINE_PLACES_MAX,
    INLINE_REFERENCE_EXCERPT_MAX,
    INLINE_REFERENCES_MAX,
    INLINE_SELECTION_MAX,
    INLINE_SKILL_INSTRUCTIONS_MAX,
    INLINE_SKILLS_MAX,
} from "nbook/plugins/inline-ai/shared/contracts";
import type {
    InlineFailure,
    InlineModelOverride,
    InlineModelPicker,
    InlineReference,
    InlineResolvedModel,
    InlineSaid,
    InlineSessionSummary,
    InlineSkillRef,
} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {classifyTarget, isFileTarget} from "../../../../shared/targets";
import {nbookTargets} from "../../../host";
import {markdownReferencesKey} from "../../../parts/references";
import type {MarkdownReferenceCandidate, MarkdownSkillCandidate} from "../../../parts/references";
import {INLINE_TASK_MODES, isEditTask, taskRoleFor} from "./entries";
import type {InlineSelectableTask} from "./entries";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";
import MarkdownAiSaid from "./MarkdownAiSaid.vue";
import {INLINE_PRESETS} from "./presets";
import type {InlinePresetId} from "./presets";
import type {InlineSendExtra, InlineSpot, InlineTask} from "./session";

export type InlineDrawer = "thinking" | "places" | "queue" | "history" | "reply";

/** 正看着的那一处的稿，按钮照它画。 */
export interface BoxDraft {
    /** 换了一处、换了一版，回车重新等一会儿才算收下。 */
    readonly place: number;
    readonly kind: "rewrite" | "insert";
    /** 这一处模型没写出来。 */
    readonly missing: boolean;
    readonly version: number;
    readonly versions: number;
    /** 几处改动里留着几处。 */
    readonly accepted: number;
    readonly total: number;
    /** 新稿有多少字。 */
    readonly length: number;
    readonly plain: boolean;
    readonly cut: boolean;
}

const props = withDefaults(defineProps<{
    phase: "prompt" | "streaming" | "review";
    /** 这句话要做的事。 */
    task: InlineTask;
    /** 按节拍写时那一条的说法。 */
    beat: string | null;
    /** 停在底部轻舱；false 时为单处选区轻浮条。 */
    docked: boolean;
    spots: readonly InlineSpot[];
    /** 正看着的那一处。 */
    current: number | null;
    /** 收得了、退得了的那一份稿；没有为 null。 */
    draft: BoxDraft | null;
    /** 正在写的那句话；没有为 null。 */
    asking: string | null;
    /** 对话正在写：这一份文档的，或同一部作品别处的。 */
    running: boolean;
    /** 对话里说过的，按先后，排着的在最后。 */
    said: readonly InlineSaid[];
    /** 当前会话的对话模式回复（`task === "chat"`）。 */
    activeChat?: InlineSaid | null;
    /** 当前或最近一次请求的思考/修改说明记录。 */
    activeThinking?: InlineSaid | null;
    /** 当前流式请求是否已开始吐出正文草稿或纯回复字（用于思考结束后平滑收折默认滚动思考预览带）。 */
    streamingOutputReady?: boolean;
    /** 当前运行开始时刻（`performance.now()`），用于实时思考读秒。 */
    runStartedAt?: number | null;
    /** 这个窗口的号；别的窗口排的话不能在这里取出来改。 */
    window: string;
    numbersOf: (id: string) => readonly number[];
    /** 剩下的几处里还有留着的改动：一处都没有时不能全部收下。 */
    acceptable: boolean;
    failure: InlineFailure | null;
    acceptBlocked: InlineDraftRejectReason | null;
    full: boolean;
    tooLong: boolean;
    tooMany: boolean;
    overflow: number;
    overlapDeferred: number;
    /** 本章尚未处理的批注总数（用于空态快速引导 chip）。 */
    comments: number;
    /** 换文档回来时接上的：不抢焦点。 */
    quiet: boolean;
    /** 响应式模型选择器数据；未装配模型服务的单测替身可不传。 */
    picker?: InlineModelPicker | null;
    /** 当前模型与思考档覆写。 */
    override?: InlineModelOverride;
    /** 服务端解析的当前模型与思考能力。 */
    resolvedModel?: InlineResolvedModel | null;
    /** 当前激活行内会话 id。 */
    sessionId?: string | null;
    /** 当前行内会话标题。 */
    sessionTitle?: string;
    /** 本作品保留的历史行内会话列表。 */
    sessions?: readonly InlineSessionSummary[];
    /** 是否支持“转交写作搭子”命令。 */
    canHandoff?: boolean;
    /** 平台修饰键前缀（如 `Ctrl+` 或 `⌘`），统一快捷键提示。 */
    modKey?: string;
    /** 当前编辑文档地址（解析相对 `@` 引用用）。 */
    address?: string | null;
}>(), {
    activeChat: null,
    activeThinking: null,
    streamingOutputReady: false,
    runStartedAt: null,
    picker: null,
    override: () => ({model: null, effort: null}),
    resolvedModel: null,
    sessionId: null,
    sessionTitle: "",
    sessions: () => [],
    canHandoff: false,
    modKey: "Ctrl+",
    address: null,
});

const emit = defineEmits<{
    send: [next: boolean, extra?: InlineSendExtra];
    cancel: [];
    collapse: [];
    stop: [];
    rush: [];
    accept: [];
    reject: [];
    acceptAll: [];
    rejectAll: [];
    again: [];
    step: [by: 1 | -1];
    move: [by: 1 | -1];
    plain: [plain: boolean];
    pick: [id: number];
    drop: [id: number];
    hover: [id: number | null];
    note: [id: number, note: string];
    takeBack: [id: string];
    discard: [id: string];
    resume: [];
    renew: [];
    switchSession: [sessionId: string];
    refreshSessions: [];
    selectTask: [task: InlineSelectableTask];
    configureModel: [patch: {readonly model?: string | null; readonly effort?: string | null}];
    comments: [];
    continue: [];
    handoff: [];
    dock: [];
    saveComment: [];
    retryModels: [];
    settings: [failure: InlineFailure];
    escape: [];
}>();

const input = defineModel<string>("input", {required: true});
const presetsOpen = defineModel<boolean>("presetsOpen", {default: false});
const activeDrawer = defineModel<InlineDrawer | null>("activeDrawer", {default: null});
const expanded = defineModel<boolean>("expanded", {default: false});

const text = usePluginText<typeof zhCN>("nbook.markdown");
const {t} = useAgentText();
const referencesHost = inject(markdownReferencesKey, null);

const root = useTemplateRef<HTMLElement>("root");
const drawerScrollRef = useTemplateRef<HTMLElement>("drawerScroll");
const drawerBodyRef = useTemplateRef<HTMLElement>("drawerBody");
const liveThinkScrollRef = useTemplateRef<HTMLElement>("liveThinkScroll");
const promptRef = useTemplateRef<{
    focus(at?: "start" | "end" | "keep"): void;
    insertText(text: string): void;
    openTrigger(char: string): void;
}>("promptRef");

// ── 受控 PromptEditor 草稿同步 ──

const draftVersion = ref(1);
let lastEmittedText = input.value;

watch(input, (next) => {
    if (next === lastEmittedText) return;
    lastEmittedText = next;
    draftVersion.value += 1;
});

const editorDraft = computed(() => ({text: input.value, version: draftVersion.value}));

function onPromptChange(value: string): void {
    lastEmittedText = value;
    input.value = value;
    presetsOpen.value = false;
}

// ── 核心状态衍生 ──

const cited = computed(() => props.spots.filter((spot) => spot.state === "cited" && spot.quote !== ""));
const hasCited = computed(() => props.spots.some((spot) => spot.state === "cited"));
const ready = computed(() => props.spots.filter((spot) => spot.state === "ready" || spot.state === "missing"));
const writing = computed(() => props.spots.filter((spot) => spot.state === "writing" || spot.state === "waiting"));
const fromComments = computed(() => cited.value.some((spot) => spot.note !== undefined));
const canContinue = computed(() => props.phase === "prompt" && props.docked && (cited.value.length > 1 || fromComments.value) && props.spots.length === cited.value.length);
const typed = computed(() => input.value.trim() !== "");
const isChatStreaming = computed(() => props.activeChat?.state === "writing");
const isStreamingNow = computed(() => props.phase === "streaming" || isChatStreaming.value);
const activeSpots = computed(() => props.spots.filter((spot) => spot.quote !== ""));
const activeSpot = computed(() => props.spots.find((spot) => spot.id === props.current) ?? ready.value[0] ?? props.spots[0] ?? null);
const rewriting = computed(() => (props.phase === "prompt" ? isEditTask(props.task) : props.draft?.kind !== "insert"));
const showNoModelGuide = computed(() => props.docked && props.picker?.needsModel.value === true && props.phase === "prompt" && cited.value.length === 0 && !props.running);
const sendShortcutHint = computed(() => (expanded.value ? `${props.modKey}↵` : "Enter"));

const sayable = computed(() => {
    if (props.tooLong || props.tooMany) return false;
    if (props.task === "chat") return typed.value;
    if (props.phase === "prompt" && hasCited.value) return true;
    if (hasCited.value && cited.value.length > 0) return true;
    return typed.value && (props.phase !== "prompt" || props.spots.length > 0);
});
const showStop = computed(() => (props.running || isChatStreaming.value) && !typed.value && cited.value.length === 0);

const label = computed(() => text(props.phase === "prompt" ? (rewriting.value ? "ai.region" : "ai.regionInsert") : rewriting.value ? "ai.review" : "ai.reviewInsert"));

const placeholder = computed(() => {
    if (props.running) return t("composer.placeholderRunning");
    if (props.phase === "review" && cited.value.length === 0) {
        return activeSpot.value !== null && activeSpot.value.number > 0
            ? text("ai.placeholderReviewAt", {number: activeSpot.value.number})
            : text("ai.talk.refine");
    }
    if (props.beat !== null || props.task === "beat") return text("ai.placeholderBeat");
    if (expanded.value) return text("ai.placeholderExpanded", {mod: props.modKey});
    if (props.task === "chat") return text("ai.placeholderChat");
    if (fromComments.value) return text("ai.placeholderComments");
    if (cited.value.length > 1) return text("ai.placeholderMany");
    if (cited.value.length === 1) return text("ai.placeholder");
    if (props.task === "bridge") return text("ai.placeholderBridge");
    if (props.task === "continue") return text("ai.placeholderInsert");
    return text("ai.placeholderEmpty");
});

const primarySendLabel = computed(() => {
    if (!props.docked) return text("ai.float.rewriteThis");
    if (props.task === "chat") return text("ai.send.chat");
    if (fromComments.value) return text("ai.send.comments", {count: cited.value.length});
    if (props.task === "continue") return text("ai.send.continue");
    if (props.task === "bridge") return text("ai.send.bridge");
    if (props.task === "polish") return text("ai.send.polish");
    if (props.task === "expand") return text("ai.send.expand");
    if (props.task === "shorten") return text("ai.send.shorten");
    return text("ai.send.rewrite");
});

// ── 7 种任务下拉（复用 nb-ui DropdownMenu） ──

const selectableTask = computed<InlineSelectableTask>(() => (props.task === "beat" ? "continue" : props.task));
const activeTaskMeta = computed(() => INLINE_TASK_MODES.find((item) => item.id === selectableTask.value) ?? INLINE_TASK_MODES[1]!);

const taskMenuItems = computed<DropdownMenuItemData[]>(() =>
    INLINE_TASK_MODES.map((item) => ({
        id: item.id,
        label: text(`ai.mode.${item.id}.label`),
        description: text(`ai.mode.${item.id}.desc`),
        iconClass: item.icon,
        type: "radio",
        group: "inline-task",
        checked: selectableTask.value === item.id,
    })),
);

function onSelectTask(id: string): void {
    const matched = INLINE_TASK_MODES.find((item) => item.id === id);
    if (matched !== undefined) emit("selectTask", matched.id);
}

// ── 共用模型与思考深度选择器（nb-agent-ui AgentRoleModelPicker） ──

const currentTaskRole = computed(() => taskRoleFor(props.task));
const pickerRoles = computed(() => props.picker?.rolesFor(currentTaskRole.value) ?? []);
const pickerModels = computed(() => props.picker?.models.value ?? []);
const pickerGroups = computed(() => props.picker?.groups.value ?? []);
const pickerHandy = computed(() => props.picker?.handy.value ?? null);
const resolvedForPicker = computed<InlineResolvedModel | null>(() => {
    const live = props.picker?.resolveFor({taskRole: currentTaskRole.value, override: props.override}) ?? null;
    return live ?? props.resolvedModel;
});
const effectiveModelName = computed<string | null>(() => {
    const id = resolvedForPicker.value?.model ?? null;
    if (id === null) return null;
    return props.picker?.effectiveModelName(id) ?? id;
});
const pickerEffort = computed(() => props.picker?.effortFor(resolvedForPicker.value) ?? null);
const showModelPicker = computed(() => props.picker !== null && (pickerRoles.value.length > 0 || pickerModels.value.length > 1));
const pickerFaultTone = computed<"warning" | "danger" | null>(() => {
    if (props.failure === "unconfigured" || props.failure === "unusable" || props.failure === "auth") return "danger";
    if (props.failure === "quota" || props.failure === "rate-limit") return "warning";
    return null;
});

function onPickerOpen(): void {
    props.picker?.ensure();
}
function onPickerSelectModel(modelKey: string): void {
    if (modelKey !== "") props.picker?.used(modelKey);
    emit("configureModel", {model: modelKey === "" ? null : modelKey});
}
function onPickerSelectThinking(level: string): void {
    emit("configureModel", {effort: level});
}
function onPickerResetThinking(): void {
    emit("configureModel", {effort: null});
}
function onPickerStarModel(modelKey: string, starred: boolean): void {
    props.picker?.star(modelKey, starred);
}

// ── 预设下拉（复用 nb-ui DropdownMenu，只填字不发送） ──

const presetMenuItems = computed<DropdownMenuItemData[]>(() =>
    INLINE_PRESETS.map((preset) => ({
        id: preset.id,
        label: text(`ai.preset.${preset.id}.name`),
        description: text(`ai.preset.${preset.id}.text`),
        iconClass: preset.icon,
    })),
);

const presetContentProps = {
    onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        void nextTick(focus);
    },
};

function onSelectPreset(id: string): void {
    const matched = INLINE_PRESETS.find((preset) => preset.id === id);
    if (matched !== undefined) fill(matched.id);
}

// ── 会话切换下拉（复用 nb-ui DropdownMenu） ──

const sessionMenuItems = computed<DropdownMenuItemData[]>(() => {
    if (props.sessions.length === 0) {
        return [{
            id: props.sessionId ?? "current",
            label: props.sessionTitle || text("ai.session.current"),
            type: "radio",
            group: "inline-session",
            checked: true,
        }];
    }
    return props.sessions.map((item) => ({
        id: item.id,
        label: item.title || text("ai.session.untitled"),
        shortcut: item.turns > 0 ? text("ai.session.turns", {count: item.turns}) : undefined,
        type: "radio",
        group: "inline-session",
        checked: item.id === props.sessionId,
    }));
});

function onSessionMenuOpen(open: boolean): void {
    if (open) emit("refreshSessions");
}

function onSelectSession(id: string): void {
    if (id !== props.sessionId && id !== "current") emit("switchSession", id);
}

// ── 排着的、说过的与队列微闪 ──

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const raised = (numbers: readonly number[]): string => numbers.map((number) => [...String(number)].map((digit) => SUPERSCRIPT[Number(digit)]).join("")).join(" ");
const askedOf = (item: InlineSaid): string => item.text.trim() || text(item.task === "chat" ? "ai.mode.chat.label" : item.task === "continue" || item.task === "bridge" || item.task === "beat" ? "ai.byPlanInsert" : "ai.talk.plain");
const aimOf = (item: InlineSaid): string => raised(props.numbersOf(item.id)) || item.places.filter(({quote}) => quote !== "").map(({quote}) => `“${quote}”`).join("");

const queue = computed(() => props.said.filter((item) => item.state === "queued" || item.state === "held").map((item) => ({
    id: item.id,
    text: [aimOf(item), askedOf(item)].filter((part) => part !== "").join(" "),
    delivery: item.delivery,
    editable: item.window === props.window,
    ...(item.state === "held" ? {held: {reason: text("ai.talk.held")}} : {}),
})));

const hasHeldQueue = computed(() => queue.value.some((item) => item.held !== undefined));
const past = computed(() => props.said.filter((item) => item.state === "done" || item.state === "failed" || item.state === "stopped"));

watch(hasHeldQueue, (held, before) => {
    if (held && !before) activeDrawer.value = "queue";
}, {immediate: true});

watch(() => cited.value.length, (now, before) => {
    if (props.docked && now > (before ?? 0) && !hasHeldQueue.value) {
        activeDrawer.value = "places";
    }
});

const queueFlash = ref(false);
let queueFlashTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => queue.value.length, (now, before) => {
    if (now > before && before >= 0) {
        queueFlash.value = true;
        if (queueFlashTimer !== null) clearTimeout(queueFlashTimer);
        queueFlashTimer = setTimeout(() => {
            queueFlash.value = false;
            queueFlashTimer = null;
        }, 420);
    }
    if (now === 0 && activeDrawer.value === "queue") activeDrawer.value = null;
});

watch(() => past.value.length === 0, (none) => {
    if (none && activeDrawer.value === "history") activeDrawer.value = null;
});

// ── 思考实时读秒 ──

const thinkingSeconds = ref(0);
let thinkingTimer: ReturnType<typeof setInterval> | null = null;

function stopThinkingClock(): void {
    if (thinkingTimer !== null) {
        clearInterval(thinkingTimer);
        thinkingTimer = null;
    }
}

watch(
    [() => props.phase === "streaming" || isChatStreaming.value, () => props.runStartedAt, () => props.activeThinking?.thinkingMs],
    ([streaming, startedAt, finishedMs]) => {
        stopThinkingClock();
        if (!streaming) {
            thinkingSeconds.value = finishedMs !== null && finishedMs !== undefined ? +(finishedMs / 1000).toFixed(1) : 0;
            return;
        }
        const origin = startedAt ?? performance.now();
        const update = (): void => {
            thinkingSeconds.value = Math.max(0.1, +((performance.now() - origin) / 1000).toFixed(1));
        };
        update();
        thinkingTimer = setInterval(update, 100);
    },
    {immediate: true},
);

const thinkingBody = computed(() => props.activeThinking?.thinking?.trim() ?? "");
const summaryBody = computed(() => {
    const item = props.activeThinking;
    if (item === null || item.task === "chat") return "";
    // 非 chat 模式下若本轮是纯 `<reply>` 回复（无改稿），回复正文已在 `reply` 区展示，不再在思考抽屉重复塞一遍。
    if (item.places.every((place) => place.text === null)) return "";
    return item.reply?.trim() ?? "";
});

// ── 默认实时可见的滚动思考预览带（无需手动点开「思考」抽屉） ──

const showLiveThinking = computed(() =>
    props.docked
    && isStreamingNow.value
    && thinkingBody.value !== ""
    && !props.streamingOutputReady
    && activeDrawer.value === null
    && !showNoModelGuide.value,
);
/** 保留收折过渡期间的最后思考文本，避免 `.nb-ui-expand` 收折被内容提前清空而瞬跳。 */
const shownLiveThinking = ref("");
let liveThinkAutoFollow = true;
let drawerAutoFollow = true;

watch(showLiveThinking, (visible) => {
    if (visible) {
        liveThinkAutoFollow = true;
        shownLiveThinking.value = thinkingBody.value;
        void nextTick(() => {
            const el = liveThinkScrollRef.value;
            if (el !== null) el.scrollTop = el.scrollHeight;
        });
    }
}, {immediate: true, flush: "sync"});

watch(thinkingBody, (next) => {
    if (showLiveThinking.value) {
        shownLiveThinking.value = next;
        if (liveThinkAutoFollow) {
            void nextTick(() => {
                const el = liveThinkScrollRef.value;
                if (el !== null) el.scrollTop = el.scrollHeight;
            });
        }
    }
    if (activeDrawer.value === "thinking" && drawerAutoFollow) {
        void nextTick(() => {
            const el = drawerScrollRef.value;
            if (el !== null) el.scrollTop = el.scrollHeight;
        });
    }
}, {flush: "post"});

watch(() => props.activeChat?.reply ?? "", (next) => {
    if (next === "" || activeDrawer.value !== "reply" || !drawerAutoFollow) return;
    void nextTick(() => {
        const el = drawerScrollRef.value;
        if (el !== null) el.scrollTop = el.scrollHeight;
    });
}, {flush: "post"});

function onLiveThinkScroll(): void {
    const el = liveThinkScrollRef.value;
    if (el === null) return;
    liveThinkAutoFollow = el.scrollHeight - el.scrollTop - el.clientHeight <= 12;
}

function onDrawerScroll(): void {
    const el = drawerScrollRef.value;
    if (el === null) return;
    drawerAutoFollow = el.scrollHeight - el.scrollTop - el.clientHeight <= 16;
}

function onLiveThinkAfterLeave(): void {
    if (!showLiveThinking.value) shownLiveThinking.value = "";
}

// ── 回复复制反馈 ──

const replyCopied = ref(false);
let replyCopyTimer: ReturnType<typeof setTimeout> | null = null;

async function copyReply(): Promise<void> {
    const body = props.activeChat?.reply?.trim() ?? "";
    if (body === "") return;
    try {
        await navigator.clipboard?.writeText(body);
    } catch {
        // 剪贴板不可用时静默降级。
    }
    replyCopied.value = true;
    if (replyCopyTimer !== null) clearTimeout(replyCopyTimer);
    replyCopyTimer = setTimeout(() => {
        replyCopied.value = false;
        replyCopyTimer = null;
    }, 1200);
}

let unmounted = false;
let sending = false;

onBeforeUnmount(() => {
    unmounted = true;
    emit("hover", null);
    stopThinkingClock();
    if (queueFlashTimer !== null) clearTimeout(queueFlashTimer);
    if (replyCopyTimer !== null) clearTimeout(replyCopyTimer);
});

// ── 对照态与批量操作 ──

const same = computed(() => props.draft !== null && props.draft.kind === "rewrite" && !props.draft.missing && props.draft.total === 0);
const takable = computed(() => props.draft !== null && !props.draft.missing && (props.draft.kind === "insert" || props.draft.accepted > 0));
const acceptLabel = computed(() => {
    if (props.draft === null) return text("ai.accept");
    if (props.draft.kind === "rewrite" && props.draft.accepted > 0 && props.draft.accepted < props.draft.total) {
        return text("ai.acceptSome", {count: props.draft.accepted});
    }
    if (props.docked && activeSpot.value !== null && activeSpot.value.number > 0 && props.spots.length > 1) {
        return text("ai.acceptPlace", {number: activeSpot.value.number});
    }
    return text("ai.accept");
});

const readyIndex = computed(() => {
    if (ready.value.length <= 1) return 1;
    const at = ready.value.findIndex((spot) => spot.id === props.current);
    return at >= 0 ? at + 1 : 1;
});

const batchMenuItems = computed<DropdownMenuItemData[]>(() => [
    {
        id: "accept-all",
        label: text("ai.places.acceptAllCount", {count: ready.value.length}),
        iconClass: "i-lucide-check-check",
        disabled: !props.acceptable,
    },
    {
        id: "reject-all",
        label: text("ai.places.rejectAllCount", {count: ready.value.length}),
        iconClass: "i-lucide-undo-2",
    },
]);

function onBatchSelect(id: string): void {
    if (id === "accept-all") emit("acceptAll");
    else if (id === "reject-all") emit("rejectAll");
}

const batchNotice = computed(() => {
    if (props.overflow > 0 && props.overlapDeferred > 0) return text("ai.places.overflowAndOverlap", {limit: INLINE_PLACES_MAX, rest: props.overflow, overlap: props.overlapDeferred});
    if (props.overflow > 0) return text("ai.places.overflow", {limit: INLINE_PLACES_MAX, rest: props.overflow});
    return props.overlapDeferred > 0 ? text("ai.places.overlapDeferred", {count: props.overlapDeferred}) : "";
});

const alert = computed(() => {
    if (props.full) return text("ai.places.full", {count: INLINE_PLACES_MAX});
    if (props.tooLong) return text("ai.tooLong", {count: INLINE_SELECTION_MAX});
    if (props.tooMany) return text("ai.places.tooMany", {count: INLINE_PLACES_MAX});
    if (props.acceptBlocked !== null) return text(props.acceptBlocked === "comment-unplaceable" ? "ai.acceptBlocked.commentUnplaceable" : "ai.acceptBlocked.unrepresentable");
    return null;
});

// ── 生成态进度描述 ──

const writingPosition = computed(() => {
    const total = Math.max(1, props.spots.length);
    const activeIndex = props.spots.findIndex((spot) => spot.state === "writing");
    const currentIndex = activeIndex >= 0 ? activeIndex + 1 : Math.min(total, ready.value.length + 1);
    return {current: currentIndex, total};
});

// ── `@` 引用与 `$` 技能候选菜单（PromptEditor 原生触发） ──

const fileResults = shallowRef<readonly MarkdownReferenceCandidate[]>([]);
const skillResults = shallowRef<readonly MarkdownSkillCandidate[]>([]);
const menuLoading = ref(false);
let lastFileQuery: string | null = null;
let findSeq = 0;

function fetchFiles(query: string): void {
    if (referencesHost === null || !referencesHost.bound || lastFileQuery === query) return;
    lastFileQuery = query;
    const token = ++findSeq;
    menuLoading.value = true;
    void referencesHost.find(query, 12).then((items) => {
        if (token !== findSeq) return;
        fileResults.value = items;
        menuLoading.value = false;
    }).catch(() => {
        if (token === findSeq) menuLoading.value = false;
    });
}

function fetchSkills(): void {
    if (referencesHost === null) return;
    void referencesHost.skills().then((items) => {
        skillResults.value = items;
    }).catch(() => undefined);
}

function onPromptMenuOpen(payload: {trigger: string}): void {
    if (payload.trigger === "@") {
        fetchFiles("");
        fetchSkills();
    } else if (payload.trigger === "$") {
        fetchSkills();
    }
}

const resolvePromptMenu = computed(() => {
    const files = fileResults.value;
    const skills = skillResults.value;
    const loading = menuLoading.value;
    return (context: PromptEditorMenuContext): PromptEditorMenu => {
        const needle = context.query.trim().toLowerCase();
        if (context.trigger === "@") {
            fetchFiles(context.query.trim());
            const items: PromptEditorMenuItem[] = [];
            for (const file of files) {
                const display = file.title?.trim() || file.name;
                items.push({
                    id: `file:${file.path}`,
                    label: display,
                    description: file.path,
                    iconClass: "i-lucide-file-text",
                    group: text("ai.mention.filesGroup"),
                    insertText: promptReferenceText(display, `/${file.path}`, nbookTargets),
                });
            }
            const matchedSkills = needle === ""
                ? skills.slice(0, 6)
                : skills.filter((item) => item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle)).slice(0, 6);
            for (const skill of matchedSkills) {
                items.push({
                    id: `skill:${skill.id}`,
                    label: skill.name,
                    description: skill.description,
                    iconClass: "i-lucide-sparkles",
                    group: text("ai.mention.skillsGroup"),
                    insertText: promptSkillText(skill.name) ?? promptSkillText(skill.id) ?? `$${skill.name}`,
                });
            }
            return {
                title: text("ai.mention.title"),
                items,
                loading,
                emptyText: text("ai.mention.empty"),
            };
        }
        if (context.trigger === "$") {
            const matchedSkills = needle === ""
                ? skills
                : skills.filter((item) => item.name.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle));
            return {
                title: text("ai.mention.skillsTitle"),
                items: matchedSkills.map((skill) => ({
                    id: `skill:${skill.id}`,
                    label: skill.name,
                    description: skill.description,
                    iconClass: "i-lucide-sparkles",
                    insertText: promptSkillText(skill.name) ?? promptSkillText(skill.id) ?? `$${skill.name}`,
                })),
                emptyText: text("ai.mention.skillsEmpty"),
            };
        }
        return {items: []};
    };
});

/** 递归收集 PromptEditor 解析树中的文件引用与技能标签。 */
function collectPromptTokens(node: PromptNodeJSON, out: {refs: Array<{label: string; target: string}>; skills: string[]}): void {
    if (node.type === "promptToken" && node.attrs !== undefined) {
        const kind = node.attrs.kind;
        if (kind === "reference" && typeof node.attrs.target === "string" && typeof node.attrs.label === "string") {
            out.refs.push({label: node.attrs.label, target: node.attrs.target});
        } else if (kind === "skill" && typeof node.attrs.label === "string") {
            out.skills.push(node.attrs.label);
        }
    }
    for (const child of node.content ?? []) collectPromptTokens(child, out);
}

/** 发送前按预算读取 `@` 引用文件与 `$` 技能说明；无引用/技能时同步发出以保持零延迟。 */
function dispatchSend(next: boolean): void {
    if (sending) return;
    const parsed = parsePromptText(input.value, {commands: []});
    const tokens = {refs: [] as Array<{label: string; target: string}>, skills: [] as string[]};
    collectPromptTokens(parsed, tokens);
    if ((tokens.refs.length === 0 && tokens.skills.length === 0) || referencesHost === null) {
        emit("send", next);
        return;
    }
    sending = true;
    void (async () => {
        try {
            const refs: InlineReference[] = [];
            const seenRef = new Set<string>();
            for (const item of tokens.refs) {
                if (refs.length >= INLINE_REFERENCES_MAX) break;
                const classified = classifyTarget(item.target, props.address);
                if (!isFileTarget(classified.kind) || classified.address === null || seenRef.has(classified.address)) continue;
                seenRef.add(classified.address);
                const content = await referencesHost.read(classified.address).catch(() => null);
                if (content !== null && content.trim() !== "") {
                    refs.push({
                        label: item.label || classified.name,
                        address: classified.address,
                        excerpt: content.slice(0, INLINE_REFERENCE_EXCERPT_MAX),
                    });
                }
            }
            const skills: InlineSkillRef[] = [];
            if (tokens.skills.length > 0) {
                const catalog = await referencesHost.skills().catch(() => []);
                const seenSkill = new Set<string>();
                for (const name of tokens.skills) {
                    if (skills.length >= INLINE_SKILLS_MAX) break;
                    const matched = catalog.find((entry) => entry.name === name || entry.id === name);
                    if (matched === undefined || seenSkill.has(matched.id)) continue;
                    seenSkill.add(matched.id);
                    const content = await referencesHost.read(matched.address).catch(() => null);
                    if (content !== null && content.trim() !== "") {
                        skills.push({
                            id: matched.id,
                            name: matched.name,
                            instructions: content.slice(0, INLINE_SKILL_INSTRUCTIONS_MAX),
                        });
                    }
                }
            }
            if (unmounted) return;
            emit("send", next, {
                ...(refs.length > 0 ? {references: refs} : {}),
                ...(skills.length > 0 ? {skills} : {}),
            });
        } finally {
            sending = false;
        }
    })();
}

// ── 互斥抽屉切换动效 ──

const drawerOpen = computed(() => activeDrawer.value !== null && !showNoModelGuide.value);
/** 保留收起过渡期间的最后展开抽屉，避免 `activeDrawer -> null` 抢先卸载内容吃掉 `.nb-ui-expand` 高度收起动画。 */
const shownDrawer = ref<InlineDrawer | null>(activeDrawer.value);
watch(activeDrawer, (now) => {
    if (now !== null) shownDrawer.value = now;
}, {immediate: true, flush: "sync"});
/** 空态且无展开抽屉、无思考预览带、非流式态时顶栏与输入区融为一体不画线；其余态画渐隐发丝线。 */
const railDivided = computed(() => drawerOpen.value || showLiveThinking.value || isStreamingNow.value || props.phase !== "prompt" || cited.value.length > 0 || showNoModelGuide.value);
/** 单会话且尚无历史轮次时不暴露无意义下拉与新建钮；有历史或多会话时自动显露。 */
const hasSessionControls = computed(() => props.sessions.length > 1 || past.value.length > 0 || props.activeChat !== null);
/** 空态顶栏右侧收起钮左侧是否存在其他按钮，决定是否显示竖隔线。 */
const hasEmptyRailTools = computed(() => props.comments > 0 || props.activeChat !== null || thinkingBody.value !== "" || queue.value.length > 0 || past.value.length > 0);
const isMultiline = computed(() => input.value.includes("\n"));

function toggleDrawer(name: InlineDrawer): void {
    drawerAutoFollow = true;
    activeDrawer.value = activeDrawer.value === name ? null : name;
}

/** 抽屉开始收起时立刻设为 inert 与 aria-hidden，避免过渡期间内部输入框仍可聚焦或暴露给无障碍树。 */
function onDrawerBeforeLeave(el: Element): void {
    if (el instanceof HTMLElement) {
        el.inert = true;
        el.setAttribute("aria-hidden", "true");
    }
}

function onDrawerBeforeEnter(el: Element): void {
    if (el instanceof HTMLElement) {
        el.inert = false;
        el.removeAttribute("aria-hidden");
    }
}

watch(activeDrawer, async (now, before) => {
    if (now === null || (before === "places" && now !== "places")) {
        // 抽屉关闭或离开多处总览时清理悬停高亮，避免元素卸载不触发 mouseleave 导致正文残留高亮。
        emit("hover", null);
    }
    if (now === null) return;
    presetsOpen.value = false;
    if (before !== null && before !== now) {
        await nextTick();
        if (drawerBodyRef.value !== null) playContentEnter(drawerBodyRef.value);
    }
});

// ── 焦点、预设填充与按键 ──

const SETTLE_MS = 400;
let readyAt = 0;
watch(() => [props.draft?.place, props.running] as const, () => void (readyAt = performance.now()), {flush: "sync"});

function replaceInput(next: string): void {
    lastEmittedText = next;
    input.value = next;
    draftVersion.value += 1;
}

function focus(): void {
    promptRef.value?.focus("end");
}

onMounted(() => {
    if (!props.quiet) focus();
});

function fill(id: InlinePresetId): void {
    presetsOpen.value = false;
    const before = input.value;
    const presetText = text(`ai.preset.${id}.text`);
    const empty = before.trim() === "";
    const untouched = empty || INLINE_PRESETS.some((preset) => before === text(`ai.preset.${preset.id}.text`));
    const added = `${untouched || before.endsWith("\n") ? "" : "\n"}${presetText}`;
    if ((untouched ? 0 : before.length) + added.length > INLINE_INSTRUCTION_MAX) return;
    if (empty && promptRef.value !== null) {
        promptRef.value.focus("end");
        promptRef.value.insertText(presetText);
    } else if (untouched) {
        replaceInput(presetText);
    } else if (promptRef.value !== null) {
        promptRef.value.focus("end");
        promptRef.value.insertText(added);
    } else {
        replaceInput(before + added);
    }
    void nextTick(focus);
}

defineExpose({focus, fill});

function onBoxKeydownCapture(event: KeyboardEvent): void {
    if (event.key === "Enter" && event.repeat) {
        event.preventDefault();
        event.stopPropagation();
    }
}

function onPromptSubmit(payload: {mod: boolean}): void {
    if (sayable.value) {
        dispatchSend(payload.mod);
        return;
    }
    if (props.tooLong || props.tooMany) return;
    if (props.phase === "streaming" && props.draft === null) {
        emit("rush");
        return;
    }
    if (takable.value && performance.now() - readyAt > SETTLE_MS) {
        emit("accept");
        return;
    }
    if (props.phase === "prompt" && !typed.value && hasHeldQueue.value) {
        emit("resume");
    }
}

function onBoxKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" && !event.altKey && !typed.value && !presetsOpen.value) {
        const target = event.target;
        if (target instanceof HTMLElement && target.closest("[data-inline-ai-line]") !== null) {
            event.preventDefault();
            presetsOpen.value = true;
        }
    }
}

function onNoteKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    focus();
}

function openMentionTrigger(): void {
    fetchFiles("");
    fetchSkills();
    promptRef.value?.openTrigger("@");
}

function spotStatusLabel(spot: InlineSpot): string {
    if (spot.state === "writing") return text("ai.places.statusWriting");
    if (spot.state === "waiting" || spot.state === "queued") return text("ai.places.statusWaiting");
    if (spot.state === "ready") return text("ai.places.statusReady");
    if (spot.state === "missing") return text("ai.places.statusMissing");
    return "";
}
</script>

<template>
    <div
        ref="root"
        class="markdown-ai-box nb-inline-cite-scope"
        :class="{'is-floating': !props.docked, 'is-streaming': props.phase === 'streaming' || isChatStreaming, 'is-expanded': expanded}"
        role="group"
        :aria-label="label"
        :data-phase="props.phase"
        :data-docked="props.docked ? '' : undefined"
        :data-inline-ai-prompt="props.phase === 'prompt' ? '' : undefined"
        :data-inline-ai-review="props.phase === 'prompt' ? undefined : props.phase === 'streaming' ? 'streaming' : 'ready'"
        data-inline-ai-box
        @keydown.capture="onBoxKeydownCapture"
        @keydown="onBoxKeydown"
    >
        <!-- ==================== 单处选区轻浮条顶栏（非停底态） ==================== -->
        <header v-if="!props.docked" class="markdown-ai-box__float-head" data-inline-ai-float-head>
            <div class="markdown-ai-box__float-cite">
                <span class="markdown-ai-box__orb" :data-tone="props.phase === 'streaming' ? 'streaming' : props.phase === 'review' ? 'diff' : 'accent'" aria-hidden="true" />
                <span class="markdown-ai-box__float-snippet" :title="activeSpot?.quote ?? ''">
                    {{ activeSpot?.quote ? `“${activeSpot.quote}”` : label }}
                </span>
            </div>
            <div class="markdown-ai-box__rail-right">
                <button
                    v-if="queue.length > 0"
                    type="button"
                    class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                    :class="{'is-active': activeDrawer === 'queue', 'is-warning': activeDrawer !== 'queue' && hasHeldQueue, 'is-flash': queueFlash}"
                    :aria-expanded="activeDrawer === 'queue'"
                    data-inline-ai-drawer-queue
                    @click="toggleDrawer('queue')"
                >
                    <span class="markdown-ai-box__tabular">{{ text("ai.rail.queue", {count: queue.length}) }}</span>
                    <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                </button>
                <button
                    v-if="past.length > 0"
                    type="button"
                    class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                    :class="{'is-active': activeDrawer === 'history'}"
                    :aria-expanded="activeDrawer === 'history'"
                    data-inline-ai-history
                    @click="toggleDrawer('history')"
                >
                    <span class="i-lucide-history markdown-ai-box__rail-icon" aria-hidden="true" />
                    <span>{{ text("ai.rail.history", {count: past.length}) }}</span>
                </button>
                <button
                    v-if="past.length > 0"
                    type="button"
                    class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                    :disabled="props.running || queue.length > 0"
                    data-inline-ai-renew
                    @click="emit('renew')"
                >
                    {{ text("ai.rail.newTopic") }}
                </button>
                <Tooltip :text="text('ai.float.dockHint')" side="top">
                    <button
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        data-inline-ai-dock-down
                        @click="emit('dock')"
                    >
                        {{ text("ai.float.dock") }}
                    </button>
                </Tooltip>
                <Tooltip :text="`${text('ai.cancel')} (Esc)`" side="top">
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-x"
                        :aria-label="text('ai.cancel')"
                        data-inline-ai-cancel
                        @click="emit('cancel')"
                    />
                </Tooltip>
            </div>
        </header>

        <!-- ==================== Zone 1: 停底轻舱单行活态脉搏轨（34px，全态统一三区节律） ==================== -->
        <header v-else class="markdown-ai-box__rail" :data-divided="railDivided ? '' : undefined" data-inline-ai-rail>
            <div class="markdown-ai-box__rail-left">
                <!-- ① 未接模型前置引导态 -->
                <template v-if="showNoModelGuide">
                    <span class="markdown-ai-box__orb" data-tone="danger" aria-hidden="true" />
                    <span class="markdown-ai-box__rail-status">{{ text("ai.noModel.railTitle") }}</span>
                </template>

                <!-- ② 生成态（改稿流式或纯回答流式均呈现活态脉搏与思考读秒，绝不死静） -->
                <template v-else-if="isStreamingNow">
                    <span class="markdown-ai-box__orb" data-tone="streaming" aria-hidden="true" />
                    <span class="markdown-ai-box__rail-status" data-inline-ai-now>
                        <template v-if="isChatStreaming">
                            {{ (props.activeChat?.reply ?? "").trim() !== "" ? text("ai.rail.replying") : text("ai.rail.thinkingNow") }}
                        </template>
                        <template v-else-if="!props.streamingOutputReady">
                            {{ writingPosition.total > 1 ? text("ai.rail.generatingAt", writingPosition) : text("ai.rail.thinkingNow") }}
                        </template>
                        <template v-else>
                            {{ writingPosition.total > 1 ? text("ai.rail.generatingAt", writingPosition) : text("ai.writing") }}
                        </template>
                    </span>
                    <div v-if="activeSpots.length > 0 && !isChatStreaming" class="markdown-ai-box__beads" role="group" :aria-label="text('ai.places.label')">
                        <button
                            v-for="spot in activeSpots"
                            :key="spot.id"
                            type="button"
                            class="markdown-ai-box__bead nb-ui-focus-ring"
                            :data-state="spot.state"
                            :data-selected="spot.id === props.current ? '' : undefined"
                            :data-inline-ai-bead="spot.number"
                            @mouseenter="emit('hover', spot.id)"
                            @mouseleave="emit('hover', null)"
                            @click="emit('pick', spot.id)"
                        >
                            <span>{{ spot.number }}</span>
                            <span v-if="spot.state === 'ready'" aria-hidden="true">✓</span>
                        </button>
                    </div>
                </template>

                <!-- ③ 对照态（重点减负） -->
                <template v-else-if="props.phase === 'review'">
                    <span class="markdown-ai-box__orb" data-tone="diff" aria-hidden="true" />
                    <span class="markdown-ai-box__rail-status" data-inline-ai-left>
                        {{ ready.length > 0 && props.draft?.kind !== "insert" ? text("ai.rail.pendingDiff", {count: ready.length}) : text("ai.reviewInsert") }}
                    </span>
                    <div v-if="activeSpots.length > 0" class="markdown-ai-box__beads" role="group" :aria-label="text('ai.places.label')">
                        <button
                            v-for="spot in activeSpots"
                            :key="spot.id"
                            type="button"
                            class="markdown-ai-box__bead nb-ui-focus-ring"
                            :data-state="spot.state"
                            :data-selected="spot.id === props.current ? '' : undefined"
                            :data-inline-ai-bead="spot.number"
                            @mouseenter="emit('hover', spot.id)"
                            @mouseleave="emit('hover', null)"
                            @click="emit('pick', spot.id)"
                        >
                            <span>{{ spot.number }}</span>
                        </button>
                    </div>
                </template>

                <!-- ④ 批注/多处圈选态 -->
                <template v-else-if="cited.length > 0">
                    <span class="markdown-ai-box__orb" :data-tone="fromComments ? 'annot' : 'accent'" aria-hidden="true" />
                    <span class="markdown-ai-box__rail-status">
                        {{ fromComments ? text("ai.rail.loadedComments", {count: cited.length}) : text("ai.rail.selectedPlaces", {count: cited.length}) }}
                    </span>
                    <div class="markdown-ai-box__beads" role="group" :aria-label="text('ai.places.label')">
                        <button
                            v-for="spot in cited"
                            :key="spot.id"
                            type="button"
                            class="markdown-ai-box__bead nb-ui-focus-ring"
                            :data-selected="spot.id === props.current ? '' : undefined"
                            :data-inline-ai-bead="spot.number"
                            @mouseenter="emit('hover', spot.id)"
                            @mouseleave="emit('hover', null)"
                            @click="emit('pick', spot.id)"
                        >
                            <span>{{ spot.number }}</span>
                        </button>
                    </div>
                </template>

                <!-- ⑤ 空态 / 对话态：无历史单会话时显轻盈静息标识，有历史或多会话时自动显露完整切换与新开话题 -->
                <template v-else>
                    <template v-if="hasSessionControls">
                        <span class="i-lucide-sparkles markdown-ai-box__crest-icon" :data-streaming="isChatStreaming ? '' : undefined" aria-hidden="true" />
                        <DropdownMenu
                            :items="sessionMenuItems"
                            side="bottom"
                            align="start"
                            :side-offset="6"
                            menu-class="w-[256px]"
                            :disabled="props.running || queue.length > 0"
                            @update:open="onSessionMenuOpen"
                            @select="onSelectSession"
                        >
                            <button
                                type="button"
                                class="markdown-ai-box__rail-btn markdown-ai-box__session-trigger nb-ui-focus-ring"
                                data-inline-ai-session-menu
                            >
                                <span class="markdown-ai-box__session-name">{{ props.sessionTitle || text("ai.session.current") }}</span>
                                <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                            </button>
                        </DropdownMenu>
                        <Tooltip :text="text('ai.session.newHint')" side="top">
                            <IconButton
                                size="xs"
                                icon-class="i-lucide-plus"
                                :disabled="props.running || queue.length > 0"
                                :aria-label="text('ai.session.newHint')"
                                data-inline-ai-new-session
                                @click="emit('renew')"
                            />
                        </Tooltip>
                    </template>
                    <span v-else class="markdown-ai-box__crest" data-inline-ai-crest>
                        <span class="i-lucide-sparkles markdown-ai-box__crest-icon" :data-streaming="isChatStreaming ? '' : undefined" aria-hidden="true" />
                        <span class="markdown-ai-box__crest-label">{{ text("ai.session.current") }}</span>
                    </span>
                </template>
            </div>

            <div class="markdown-ai-box__rail-right">
                <template v-if="showNoModelGuide">
                    <Tooltip :text="text('ai.rail.collapseHint')" side="top">
                        <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="text('ai.handle.close')" data-inline-ai-collapse @click="emit('collapse')" />
                    </Tooltip>
                </template>

                <template v-else-if="isStreamingNow">
                    <button
                        v-if="activeSpots.length > 0 && !isChatStreaming"
                        type="button"
                        class="markdown-ai-box__rail-btn markdown-ai-box__hide-narrow nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'places'}"
                        :aria-expanded="activeDrawer === 'places'"
                        data-inline-ai-drawer-places
                        @click="toggleDrawer('places')"
                    >
                        <span>{{ text("ai.rail.overview") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="isChatStreaming && (props.activeChat?.reply ?? '').trim() !== ''"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'reply'}"
                        :aria-expanded="activeDrawer === 'reply'"
                        data-inline-ai-drawer-reply
                        @click="toggleDrawer('reply')"
                    >
                        <span>{{ text("ai.rail.reply") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="activeDrawer === 'thinking' ? 'is-active' : 'is-info'"
                        :aria-expanded="activeDrawer === 'thinking'"
                        data-inline-ai-drawer-thinking
                        @click="toggleDrawer('thinking')"
                    >
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.thinkingSeconds", {seconds: thinkingSeconds.toFixed(1)}) }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="queue.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'queue', 'is-warning': activeDrawer !== 'queue' && hasHeldQueue, 'is-flash': queueFlash}"
                        :aria-expanded="activeDrawer === 'queue'"
                        data-inline-ai-drawer-queue
                        @click="toggleDrawer('queue')"
                    >
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.queue", {count: queue.length}) }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <Tooltip v-if="props.phase === 'streaming' && props.streamingOutputReady" :text="text('ai.rail.rushHint')" side="top">
                        <button
                            type="button"
                            class="markdown-ai-box__rail-btn markdown-ai-box__hide-narrow nb-ui-focus-ring"
                            data-inline-ai-rush
                            @click="emit('rush')"
                        >
                            {{ text("ai.rail.rush") }}
                        </button>
                    </Tooltip>
                    <span class="markdown-ai-box__rail-sep" aria-hidden="true" />
                    <Tooltip :text="text('ai.rail.collapseHint')" side="top">
                        <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="text('ai.handle.close')" data-inline-ai-collapse @click="emit('collapse')" />
                    </Tooltip>
                </template>

                <template v-else-if="props.phase === 'review'">
                    <button
                        v-if="activeSpots.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'places'}"
                        :aria-expanded="activeDrawer === 'places'"
                        data-inline-ai-drawer-places
                        @click="toggleDrawer('places')"
                    >
                        <span>{{ text("ai.rail.overview") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'thinking'}"
                        :aria-expanded="activeDrawer === 'thinking'"
                        data-inline-ai-drawer-thinking
                        @click="toggleDrawer('thinking')"
                    >
                        <span>{{ text("ai.rail.notes") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="queue.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'queue', 'is-warning': activeDrawer !== 'queue' && hasHeldQueue}"
                        :aria-expanded="activeDrawer === 'queue'"
                        data-inline-ai-drawer-queue
                        @click="toggleDrawer('queue')"
                    >
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.queue", {count: queue.length}) }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="past.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn markdown-ai-box__hide-narrow nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'history'}"
                        :aria-expanded="activeDrawer === 'history'"
                        data-inline-ai-history
                        @click="toggleDrawer('history')"
                    >
                        <span class="i-lucide-history markdown-ai-box__rail-icon" aria-hidden="true" />
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.history", {count: past.length}) }}</span>
                    </button>
                    <span class="markdown-ai-box__rail-sep" aria-hidden="true" />
                    <Tooltip :text="text('ai.rail.collapseHint')" side="top">
                        <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="text('ai.handle.close')" data-inline-ai-collapse @click="emit('collapse')" />
                    </Tooltip>
                </template>

                <template v-else-if="cited.length > 0">
                    <button
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'places'}"
                        :aria-expanded="activeDrawer === 'places'"
                        data-inline-ai-drawer-places
                        @click="toggleDrawer('places')"
                    >
                        <span>{{ fromComments ? text("ai.rail.tuneNotes") : text("ai.rail.overview") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="props.activeChat !== null"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'reply'}"
                        :aria-expanded="activeDrawer === 'reply'"
                        data-inline-ai-drawer-reply
                        @click="toggleDrawer('reply')"
                    >
                        <span>{{ text("ai.rail.reply") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="thinkingBody !== ''"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'thinking'}"
                        :aria-expanded="activeDrawer === 'thinking'"
                        data-inline-ai-drawer-thinking
                        @click="toggleDrawer('thinking')"
                    >
                        <span class="markdown-ai-box__tabular">{{ thinkingSeconds > 0 ? text("ai.rail.thoughtSeconds", {seconds: thinkingSeconds.toFixed(1)}) : text("ai.rail.thought") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="canContinue"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        data-inline-ai-switch-continue
                        @click="emit('continue')"
                    >
                        {{ text("ai.places.switchContinue") }}
                    </button>
                    <button
                        v-if="queue.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'queue', 'is-warning': activeDrawer !== 'queue' && hasHeldQueue, 'is-flash': queueFlash}"
                        :aria-expanded="activeDrawer === 'queue'"
                        data-inline-ai-drawer-queue
                        @click="toggleDrawer('queue')"
                    >
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.queue", {count: queue.length}) }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="past.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn markdown-ai-box__hide-narrow nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'history'}"
                        :aria-expanded="activeDrawer === 'history'"
                        data-inline-ai-history
                        @click="toggleDrawer('history')"
                    >
                        <span class="i-lucide-history markdown-ai-box__rail-icon" aria-hidden="true" />
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.history", {count: past.length}) }}</span>
                    </button>
                    <span class="markdown-ai-box__rail-sep" aria-hidden="true" />
                    <Tooltip :text="text('ai.rail.collapseHint')" side="top">
                        <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="text('ai.handle.close')" data-inline-ai-collapse @click="emit('collapse')" />
                    </Tooltip>
                </template>

                <template v-else>
                    <button
                        v-if="props.comments > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        data-inline-ai-switch-comments
                        @click="emit('comments')"
                    >
                        <span class="markdown-ai-box__comment-dot" aria-hidden="true" />
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.loadComments", {count: props.comments}) }}</span>
                    </button>
                    <button
                        v-if="props.activeChat !== null"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'reply'}"
                        :aria-expanded="activeDrawer === 'reply'"
                        data-inline-ai-drawer-reply
                        @click="toggleDrawer('reply')"
                    >
                        <span>{{ text("ai.rail.reply") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="thinkingBody !== ''"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'thinking'}"
                        :aria-expanded="activeDrawer === 'thinking'"
                        data-inline-ai-drawer-thinking
                        @click="toggleDrawer('thinking')"
                    >
                        <span class="markdown-ai-box__tabular">{{ thinkingSeconds > 0 ? text("ai.rail.thoughtSeconds", {seconds: thinkingSeconds.toFixed(1)}) : text("ai.rail.thought") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="queue.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'queue', 'is-warning': activeDrawer !== 'queue' && hasHeldQueue}"
                        :aria-expanded="activeDrawer === 'queue'"
                        data-inline-ai-drawer-queue
                        @click="toggleDrawer('queue')"
                    >
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.queue", {count: queue.length}) }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                    <button
                        v-if="past.length > 0"
                        type="button"
                        class="markdown-ai-box__rail-btn nb-ui-focus-ring"
                        :class="{'is-active': activeDrawer === 'history'}"
                        :aria-expanded="activeDrawer === 'history'"
                        data-inline-ai-history
                        @click="toggleDrawer('history')"
                    >
                        <span class="i-lucide-history markdown-ai-box__rail-icon" aria-hidden="true" />
                        <span class="markdown-ai-box__tabular">{{ text("ai.rail.history", {count: past.length}) }}</span>
                    </button>
                    <span v-if="hasEmptyRailTools" class="markdown-ai-box__rail-sep" aria-hidden="true" />
                    <Tooltip :text="text('ai.rail.collapseHint')" side="top">
                        <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="text('ai.handle.close')" data-inline-ai-collapse @click="emit('collapse')" />
                    </Tooltip>
                </template>
            </div>
        </header>

        <!-- ==================== 生成中默认可见的实时滚动思考预览带（思考结束吐出正文/回复后平滑自动收折） ==================== -->
        <Transition name="nb-ui-expand" @before-enter="onDrawerBeforeEnter" @before-leave="onDrawerBeforeLeave" @after-leave="onLiveThinkAfterLeave">
            <div v-if="showLiveThinking" class="nb-ui-expand markdown-ai-box__live-think-shell" data-inline-ai-live-thinking>
                <div class="markdown-ai-box__live-think">
                    <div
                        ref="liveThinkScroll"
                        class="markdown-ai-box__live-think-viewport"
                        role="button"
                        tabindex="0"
                        :aria-label="text('ai.thinking.expandFull')"
                        @scroll.passive="onLiveThinkScroll"
                        @click="toggleDrawer('thinking')"
                        @keydown.enter.prevent="toggleDrawer('thinking')"
                    >
                        <p class="markdown-ai-box__live-think-text">{{ shownLiveThinking }}</p>
                    </div>
                    <button
                        type="button"
                        class="markdown-ai-box__live-think-more nb-ui-focus-ring"
                        data-inline-ai-live-thinking-expand
                        @click="toggleDrawer('thinking')"
                    >
                        <span>{{ text("ai.thinking.expandFull") }}</span>
                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                    </button>
                </div>
            </div>
        </Transition>

        <!-- ==================== 严格互斥抽屉区（.nb-ui-expand 平滑展开，最高 214px） ==================== -->
        <Transition name="nb-ui-expand" @before-enter="onDrawerBeforeEnter" @before-leave="onDrawerBeforeLeave">
            <div v-if="drawerOpen" class="nb-ui-expand markdown-ai-box__drawer-shell" :data-inline-ai-drawer="shownDrawer">
                <div ref="drawerScroll" class="markdown-ai-box__drawer-scroll" @scroll.passive="onDrawerScroll">
                    <div ref="drawerBody" class="markdown-ai-box__drawer-inner">
                        <!-- 1. 多处总览 / 批注原地可编辑意见 -->
                        <section v-if="shownDrawer === 'places'" class="markdown-ai-box__places" data-inline-ai-places>
                            <header class="markdown-ai-box__drawer-head">
                                <span class="markdown-ai-box__drawer-title">
                                    {{ props.phase === "prompt" && fromComments ? text("ai.drawer.placesCommentsTitle") : text("ai.drawer.placesOverviewTitle") }}
                                </span>
                            </header>
                            <div class="markdown-ai-box__drawer-content">
                                <div
                                    v-for="spot in activeSpots"
                                    :key="spot.id"
                                    class="markdown-ai-box__place-row"
                                    :data-state="spot.state"
                                    :data-selected="spot.id === props.current ? '' : undefined"
                                    :data-inline-ai-place="spot.number"
                                    @mouseenter="emit('hover', spot.id)"
                                    @mouseleave="emit('hover', null)"
                                >
                                    <button type="button" class="markdown-ai-box__place-num nb-ui-focus-ring" @click="emit('pick', spot.id)">{{ spot.number }}</button>
                                    <button type="button" class="markdown-ai-box__place-quote nb-ui-focus-ring" :title="spot.quote" @click="emit('pick', spot.id)">{{ spot.quote }}</button>
                                    <template v-if="spot.state === 'cited'">
                                        <label class="markdown-ai-box__place-note-wrap">
                                            <span class="i-lucide-pencil markdown-ai-box__place-note-icon" aria-hidden="true" />
                                            <input
                                                type="text"
                                                class="markdown-ai-box__place-note-input"
                                                :value="spot.note ?? ''"
                                                :placeholder="text('ai.places.ownNote')"
                                                :aria-label="text('ai.places.noteLabel', {number: spot.number})"
                                                :maxlength="INLINE_INSTRUCTION_MAX"
                                                data-inline-ai-place-note
                                                @input="emit('note', spot.id, ($event.target as HTMLInputElement).value)"
                                                @keydown="onNoteKeydown"
                                            >
                                        </label>
                                        <IconButton
                                            size="2xs"
                                            icon-class="i-lucide-x"
                                            :aria-label="text('ai.places.drop')"
                                            data-inline-ai-place-drop
                                            @click="emit('drop', spot.id)"
                                        />
                                    </template>
                                    <template v-else>
                                        <span class="markdown-ai-box__place-note-text" :title="spot.note ?? ''">{{ spot.note || "" }}</span>
                                        <span v-if="spotStatusLabel(spot) !== ''" class="markdown-ai-box__place-status" :data-state="spot.state">{{ spotStatusLabel(spot) }}</span>
                                    </template>
                                </div>
                            </div>
                        </section>

                        <!-- 2. 思考与修改说明 -->
                        <section v-else-if="shownDrawer === 'thinking'" class="markdown-ai-box__thinking" data-inline-ai-thinking>
                            <header class="markdown-ai-box__drawer-head">
                                <span class="markdown-ai-box__drawer-title">
                                    <span class="markdown-ai-box__orb" :data-tone="props.phase === 'streaming' ? 'streaming' : 'diff'" aria-hidden="true" />
                                    <span>{{ text("ai.drawer.thinkingTitle") }}</span>
                                    <span v-if="effectiveModelName" class="markdown-ai-box__drawer-sub">· {{ effectiveModelName }}</span>
                                    <span v-if="thinkingSeconds > 0" class="markdown-ai-box__drawer-sub markdown-ai-box__tabular">({{ thinkingSeconds.toFixed(1) }}s)</span>
                                </span>
                            </header>
                            <div class="markdown-ai-box__drawer-content">
                                <p v-if="summaryBody !== ''" class="markdown-ai-box__summary-text">{{ summaryBody }}</p>
                                <p v-if="thinkingBody !== ''" class="markdown-ai-box__thinking-text">{{ thinkingBody }}</p>
                                <p v-if="summaryBody === '' && thinkingBody === ''" class="markdown-ai-box__drawer-empty">
                                    {{ props.phase === "streaming" ? text("ai.drawer.thinkingWaiting") : text("ai.drawer.thinkingEmpty") }}
                                </p>
                            </div>
                        </section>

                        <!-- 3. 队列管理（复用 AgentQueuedMessages） -->
                        <section v-else-if="shownDrawer === 'queue'" class="markdown-ai-box__queue-drawer" data-inline-ai-queue>
                            <header class="markdown-ai-box__drawer-head">
                                <span class="markdown-ai-box__drawer-title">
                                    {{ hasHeldQueue ? text("ai.drawer.queuePausedTitle", {count: queue.length}) : text("ai.drawer.queueTitle", {count: queue.length}) }}
                                </span>
                            </header>
                            <div class="markdown-ai-box__drawer-content">
                                <AgentQueuedMessages
                                    compact
                                    :queued="queue"
                                    @edit="(id) => emit('takeBack', id)"
                                    @remove="(id) => emit('discard', id)"
                                    @continue="emit('resume')"
                                />
                            </div>
                        </section>

                        <!-- 4. 多行完整可读历史（MarkdownAiSaid） -->
                        <MarkdownAiSaid
                            v-else-if="shownDrawer === 'history'"
                            :said="past"
                            :renewable="!props.running && queue.length === 0 && props.phase === 'prompt'"
                            :session-title="props.sessionTitle"
                            :sessions="props.sessions"
                            :active-session-id="props.sessionId"
                            @renew="emit('renew')"
                            @switch-session="(id) => emit('switchSession', id)"
                        />

                        <!-- 5. 对话模式舱内回复 -->
                        <section v-else-if="shownDrawer === 'reply'" class="markdown-ai-box__reply" data-inline-ai-reply>
                            <header class="markdown-ai-box__drawer-head">
                                <span class="markdown-ai-box__drawer-title">
                                    <span>{{ text("ai.drawer.replyTitle") }}</span>
                                    <span v-if="effectiveModelName" class="markdown-ai-box__drawer-sub">· {{ effectiveModelName }}</span>
                                </span>
                                <div class="markdown-ai-box__drawer-head-actions">
                                    <Button v-if="(props.activeChat?.reply ?? '').trim() !== ''" size="xs" variant="ghost" @click="void copyReply()">
                                        {{ replyCopied ? text("ai.lost.copied") : text("ai.history.copy") }}
                                    </Button>
                                </div>
                            </header>
                            <div class="markdown-ai-box__drawer-content">
                                <p v-if="(props.activeChat?.reply ?? '').trim() !== ''" class="markdown-ai-box__reply-text">{{ props.activeChat?.reply }}</p>
                                <p v-else class="markdown-ai-box__drawer-empty">
                                    {{ isChatStreaming ? text("ai.drawer.replyStreaming") : text("ai.drawer.replyEmpty") }}
                                </p>
                            </div>
                        </section>
                    </div>
                </div>
            </div>
        </Transition>

        <!-- ==================== 没接模型前置引导主体 ==================== -->
        <div v-if="showNoModelGuide" class="markdown-ai-box__nomodel" data-inline-ai-nomodel>
            <div class="markdown-ai-box__nomodel-copy">
                <span class="markdown-ai-box__nomodel-title">{{ text("ai.noModel.title") }}</span>
                <span class="markdown-ai-box__nomodel-desc">{{ text("ai.noModel.desc") }}</span>
            </div>
            <div class="markdown-ai-box__nomodel-actions">
                <Button size="sm" variant="secondary" data-inline-ai-retry-models @click="emit('retryModels')">{{ text("ai.noModel.retry") }}</Button>
                <Button size="sm" variant="primary" class="markdown-ai-box__primary-btn" data-inline-ai-setup-models @click="emit('settings', 'unconfigured')">{{ text("ai.noModel.setup") }}</Button>
            </div>
        </div>

        <!-- ==================== Zone 2: 主输入区（PromptEditor + ⤢ 一键放大） ==================== -->
        <template v-else>
            <p v-if="batchNotice !== ''" class="markdown-ai-box__batch" role="status" :data-inline-ai-overflow="props.overflow > 0 ? '' : undefined" :data-inline-ai-overlap="props.overlapDeferred > 0 ? '' : undefined">{{ batchNotice }}</p>
            <p v-if="props.beat !== null" class="markdown-ai-box__beat">{{ props.beat }}</p>

            <div class="markdown-ai-box__composer" data-inline-ai-line>
                <div class="markdown-ai-box__input-row">
                    <div class="markdown-ai-box__editor-wrap" :class="{'is-expanded': expanded}" data-inline-ai-input>
                        <PromptEditor
                            ref="promptRef"
                            :draft="editorDraft"
                            bare
                            :fill="expanded"
                            :enter-submits="!expanded"
                            :triggers="['@', '$']"
                            :resolve-menu="resolvePromptMenu"
                            :placeholder="placeholder"
                            :aria-label="placeholder"
                            :min-height="32"
                            :max-height="120"
                            @change="onPromptChange"
                            @submit="onPromptSubmit"
                            @escape="emit('escape')"
                            @menu-open="onPromptMenuOpen"
                        />
                    </div>
                    <Tooltip v-if="props.docked" :text="expanded ? text('ai.editor.collapse') : text('ai.editor.expand')" side="top">
                        <IconButton
                            size="xs"
                            :icon-class="expanded ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
                            :variant="expanded ? 'secondary' : 'default'"
                            :aria-pressed="expanded"
                            :aria-label="expanded ? text('ai.editor.collapse') : text('ai.editor.expand')"
                            class="markdown-ai-box__expand-btn"
                            :data-typed="typed ? '' : undefined"
                            :data-active="expanded || isMultiline ? '' : undefined"
                            data-inline-ai-expand
                            @click="expanded = !expanded"
                        />
                    </Tooltip>
                </div>
            </div>

            <!-- 状态/异常提示行 -->
            <p v-if="props.draft !== null && (same || props.draft.missing || props.draft.cut || (props.draft.kind === 'insert' && !props.draft.missing && !props.draft.cut))" class="markdown-ai-box__stat" role="status" data-inline-ai-stat>
                <span v-if="props.draft.missing" class="markdown-ai-box__cut">{{ text("ai.missing") }}</span>
                <span v-else-if="same">{{ text("ai.same") }}</span>
                <span v-else-if="props.draft.kind === 'insert' && !props.draft.cut">{{ text("ai.statInsert", {count: props.draft.length}) }}</span>
                <span v-if="props.draft.cut" class="markdown-ai-box__cut" data-inline-ai-cut>{{ text("ai.cut") }}</span>
            </p>
            <p v-if="alert !== null" class="markdown-ai-box__note" role="alert" :data-inline-ai-accept-blocked="props.acceptBlocked !== null ? '' : undefined">
                <span class="i-lucide-circle-alert" aria-hidden="true" />
                <span>{{ alert }}</span>
            </p>
            <MarkdownAiFailure v-if="props.failure !== null" class="markdown-ai-box__failure" :failure="props.failure" @settings="emit('settings', props.failure)" />

            <!-- ==================== Zone 3: 底工具栏（左模型与工具、右意图与执行，28px 统一行高） ==================== -->
            <footer class="markdown-ai-box__footer" data-inline-ai-footer>
                <div class="markdown-ai-box__footer-left">
                    <!-- 共用模型 + 思考深度选择器（停底态直接嵌入 AgentRoleModelPicker align="start"，左缘齐平 14px 线） -->
                    <div v-if="props.docked && showModelPicker" class="markdown-ai-box__model-slot" data-inline-ai-model-picker>
                        <AgentRoleModelPicker
                            :roles="pickerRoles"
                            :models="pickerModels"
                            :model-key="props.override.model ?? ''"
                            :effective-model="effectiveModelName"
                            :thinking-levels="[]"
                            :thinking="resolvedForPicker?.effort ?? null"
                            :effort="pickerEffort"
                            :groups="pickerGroups"
                            :handy="pickerHandy"
                            :anchor="root"
                            align="start"
                            :show-image-support="false"
                            :can-manage="true"
                            :can-manage-external="false"
                            :fault-tone="pickerFaultTone"
                            @open="onPickerOpen"
                            @select-model="onPickerSelectModel"
                            @select-thinking="onPickerSelectThinking"
                            @reset-thinking="onPickerResetThinking"
                            @star-model="onPickerStarModel"
                            @manage="emit('settings', 'unconfigured')"
                        />
                    </div>

                    <span v-if="props.docked && showModelPicker" class="markdown-ai-box__footer-sep" aria-hidden="true" />

                    <!-- 单处浮条：存为批注 -->
                    <Tooltip v-if="!props.docked && props.phase === 'prompt' && rewriting" :text="text('ai.float.saveCommentHint')" side="top">
                        <button type="button" class="markdown-ai-box__tool-btn nb-ui-focus-ring" data-inline-ai-save-comment @click="emit('saveComment')">
                            <span class="i-lucide-message-square-plus markdown-ai-box__tool-icon" aria-hidden="true" />
                            <span>{{ text("ai.float.saveComment") }}</span>
                        </button>
                    </Tooltip>

                    <!-- `@` 引用与技能触发按钮 -->
                    <Tooltip v-if="props.docked" :text="text('ai.mention.triggerHint')" side="top">
                        <button
                            type="button"
                            class="markdown-ai-box__tool-btn is-icon nb-ui-focus-ring"
                            :aria-label="text('ai.mention.triggerHint')"
                            data-inline-ai-mention
                            @click="openMentionTrigger"
                        >
                            <span class="i-lucide-at-sign markdown-ai-box__tool-icon" aria-hidden="true" />
                        </button>
                    </Tooltip>

                    <!-- 预设下拉（共用 DropdownMenu，只填字不直接发送） -->
                    <DropdownMenu
                        v-model:open="presetsOpen"
                        :items="presetMenuItems"
                        side="top"
                        align="start"
                        :side-offset="6"
                        menu-class="min-w-[248px]"
                        :content-props="presetContentProps"
                        :return-focus="() => false"
                        @select="onSelectPreset"
                    >
                        <button
                            type="button"
                            class="markdown-ai-box__tool-btn nb-ui-focus-ring"
                            :class="{'is-active': presetsOpen}"
                            :aria-expanded="presetsOpen"
                            :aria-label="text('ai.presetsHint')"
                            data-inline-ai-presets
                        >
                            <span class="i-lucide-bookmark markdown-ai-box__tool-icon" aria-hidden="true" />
                            <span class="markdown-ai-box__hide-medium">{{ text("ai.presets") }}</span>
                        </button>
                    </DropdownMenu>

                    <!-- 转交写作搭子按钮（对照态隐去减负，聚焦定稿与微调） -->
                    <Tooltip v-if="props.canHandoff && props.draft === null" :text="text('ai.handoffHint')" side="top">
                        <button
                            type="button"
                            class="markdown-ai-box__tool-btn nb-ui-focus-ring"
                            :class="{'is-icon': props.docked}"
                            :aria-label="text('ai.handoff')"
                            data-inline-ai-handoff
                            @click="emit('handoff')"
                        >
                            <span class="i-lucide-arrow-up-right markdown-ai-box__tool-icon" aria-hidden="true" />
                            <span v-if="!props.docked">{{ text("ai.handoffShort") }}</span>
                        </button>
                    </Tooltip>
                </div>

                <div class="markdown-ai-box__footer-right">
                    <!-- ① 生成态（无打字优先停下，有打字转为紧凑赤陶入队发送印章） -->
                    <template v-if="props.phase === 'streaming' || isChatStreaming">
                        <span class="markdown-ai-box__whisper markdown-ai-box__hide-narrow">{{ text("ai.footer.queueWhisper", {mod: props.modKey}) }}</span>
                        <Button
                            v-if="showStop"
                            size="sm"
                            variant="danger"
                            icon-class="i-lucide-square"
                            class="markdown-ai-box__action-btn"
                            data-inline-ai-stop
                            @click="emit('stop')"
                        >
                            {{ text("ai.stop") }}
                        </Button>
                        <Tooltip v-else :text="`${text('ai.footer.enqueue')} (${sendShortcutHint})`" side="top">
                            <button
                                type="button"
                                class="markdown-ai-box__send-seal nb-ui-focus-ring"
                                :disabled="!sayable"
                                :aria-label="text('ai.footer.enqueue')"
                                data-inline-ai-send
                                @click="(event: MouseEvent) => dispatchSend(event.ctrlKey || event.metaKey)"
                            >
                                <span class="i-lucide-arrow-up markdown-ai-box__send-icon" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    </template>

                    <!-- ② 对照态：追问输入为空只放对照操作（解放左侧模型名）；打字追问或有退回引用时切为任务切换 + 赤陶发送印章（保留版本翻页与次级收下） -->
                    <template v-else-if="props.draft !== null">
                        <template v-if="sayable">
                            <span v-if="!props.draft.missing && props.draft.versions > 1" class="markdown-ai-box__pager" role="group" :aria-label="text('ai.version', {at: props.draft.version, total: props.draft.versions})">
                                <Tooltip :text="text('ai.previous')" side="top">
                                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :aria-label="text('ai.previous')" :disabled="props.draft.version <= 1" @click="emit('step', -1)" />
                                </Tooltip>
                                <span class="markdown-ai-box__tabular" data-inline-ai-version>{{ props.draft.version }}/{{ props.draft.versions }}</span>
                                <Tooltip :text="text('ai.next')" side="top">
                                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :aria-label="text('ai.next')" :disabled="props.draft.version >= props.draft.versions" @click="emit('step', 1)" />
                                </Tooltip>
                            </span>
                            <Button
                                size="sm"
                                variant="secondary"
                                class="markdown-ai-box__action-btn"
                                data-inline-ai-reject
                                @click="emit('reject')"
                            >
                                {{ text("ai.reject") }}
                            </Button>
                            <Button
                                v-if="!props.draft.missing"
                                size="sm"
                                variant="secondary"
                                class="markdown-ai-box__action-btn"
                                :disabled="!takable"
                                data-inline-ai-accept
                                @click="emit('accept')"
                            >
                                {{ acceptLabel }}
                            </Button>
                            <DropdownMenu
                                v-if="ready.length > 1"
                                :items="batchMenuItems"
                                side="top"
                                align="end"
                                :side-offset="6"
                                menu-class="min-w-[168px]"
                                @select="onBatchSelect"
                            >
                                <Tooltip :text="text('ai.footer.batchHint')" side="top">
                                    <button
                                        type="button"
                                        class="markdown-ai-box__tool-btn is-outlined is-icon nb-ui-focus-ring"
                                        :aria-label="text('ai.footer.batchHint')"
                                        data-inline-ai-batch
                                    >
                                        <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                                    </button>
                                </Tooltip>
                            </DropdownMenu>
                            <DropdownMenu
                                :items="taskMenuItems"
                                side="top"
                                align="end"
                                :side-offset="6"
                                menu-class="min-w-[228px]"
                                @select="onSelectTask"
                            >
                                <button type="button" class="markdown-ai-box__task-chip nb-ui-focus-ring" data-inline-ai-task>
                                    <span :class="activeTaskMeta.icon" class="markdown-ai-box__tool-icon" aria-hidden="true" />
                                    <span>{{ text(`ai.mode.${activeTaskMeta.id}.label`) }}</span>
                                    <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                                </button>
                            </DropdownMenu>
                            <Tooltip :text="`${text('ai.refineSend')} (${sendShortcutHint})`" side="top">
                                <button
                                    type="button"
                                    class="markdown-ai-box__send-seal nb-ui-focus-ring"
                                    :aria-label="text('ai.refineSend')"
                                    data-inline-ai-send
                                    @click="(event: MouseEvent) => dispatchSend(event.ctrlKey || event.metaKey)"
                                >
                                    <span class="i-lucide-arrow-up markdown-ai-box__send-icon" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        </template>
                        <template v-else>
                            <span v-if="ready.length > 4" class="markdown-ai-box__pager" role="group" :aria-label="text('ai.places.label')" data-inline-ai-place-pager>
                                <Tooltip :text="text('ai.places.previous')" side="top">
                                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :aria-label="text('ai.places.previous')" data-inline-ai-prev @click="emit('move', -1)" />
                                </Tooltip>
                                <span class="markdown-ai-box__tabular">{{ readyIndex }}/{{ ready.length }}</span>
                                <Tooltip :text="text('ai.places.next')" side="top">
                                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :aria-label="text('ai.places.next')" data-inline-ai-next @click="emit('move', 1)" />
                                </Tooltip>
                            </span>
                            <template v-if="!props.draft.missing">
                                <span v-if="props.draft.versions > 1" class="markdown-ai-box__pager" role="group" :aria-label="text('ai.version', {at: props.draft.version, total: props.draft.versions})">
                                    <Tooltip :text="text('ai.previous')" side="top">
                                        <IconButton size="xs" icon-class="i-lucide-chevron-left" :aria-label="text('ai.previous')" :disabled="props.draft.version <= 1" @click="emit('step', -1)" />
                                    </Tooltip>
                                    <span class="markdown-ai-box__tabular" data-inline-ai-version>{{ props.draft.version }}/{{ props.draft.versions }}</span>
                                    <Tooltip :text="text('ai.next')" side="top">
                                        <IconButton size="xs" icon-class="i-lucide-chevron-right" :aria-label="text('ai.next')" :disabled="props.draft.version >= props.draft.versions" @click="emit('step', 1)" />
                                    </Tooltip>
                                </span>
                                <Tooltip v-if="props.draft.kind === 'insert' || props.draft.total > 0" :text="text('ai.showPlain')" side="top">
                                    <button
                                        type="button"
                                        class="markdown-ai-box__tool-btn nb-ui-focus-ring"
                                        :class="{'is-active': props.draft.plain}"
                                        :aria-pressed="props.draft.plain"
                                        :aria-label="text('ai.showPlain')"
                                        data-inline-ai-plain
                                        @click="emit('plain', !props.draft.plain)"
                                    >
                                        <span class="i-lucide-eye markdown-ai-box__tool-icon" aria-hidden="true" />
                                        <span class="markdown-ai-box__hide-medium">{{ text("ai.showPlainShort") }}</span>
                                    </button>
                                </Tooltip>
                                <Tooltip :text="text('ai.again')" side="top">
                                    <button
                                        type="button"
                                        class="markdown-ai-box__tool-btn is-icon nb-ui-focus-ring"
                                        :aria-label="text('ai.again')"
                                        data-inline-ai-again
                                        @click="emit('again')"
                                    >
                                        <span class="i-lucide-refresh-cw markdown-ai-box__tool-icon" aria-hidden="true" />
                                    </button>
                                </Tooltip>
                            </template>

                            <Button
                                size="sm"
                                variant="secondary"
                                class="markdown-ai-box__action-btn"
                                data-inline-ai-reject
                                @click="emit('reject')"
                            >
                                {{ text("ai.reject") }}
                            </Button>

                            <div v-if="props.draft.missing && ready.length > 1" class="markdown-ai-box__split">
                                <button
                                    type="button"
                                    class="markdown-ai-box__split-main nb-ui-focus-ring"
                                    data-inline-ai-write
                                    @click="emit('again')"
                                >
                                    <span>{{ text("ai.writeMissing") }}</span>
                                </button>
                                <DropdownMenu
                                    :items="batchMenuItems"
                                    side="top"
                                    align="end"
                                    :side-offset="6"
                                    menu-class="min-w-[168px]"
                                    @select="onBatchSelect"
                                >
                                    <Tooltip :text="text('ai.footer.batchHint')" side="top">
                                        <button
                                            type="button"
                                            class="markdown-ai-box__split-caret nb-ui-focus-ring"
                                            :aria-label="text('ai.footer.batchHint')"
                                            data-inline-ai-batch
                                        >
                                            <span class="i-lucide-chevron-down" aria-hidden="true" />
                                        </button>
                                    </Tooltip>
                                </DropdownMenu>
                            </div>
                            <Button
                                v-else-if="props.draft.missing"
                                size="sm"
                                variant="primary"
                                class="markdown-ai-box__action-btn markdown-ai-box__primary-btn"
                                data-inline-ai-write
                                @click="emit('again')"
                            >
                                {{ text("ai.writeMissing") }}
                            </Button>
                            <!-- 多处对照态：一体式“收下第 N 处 ↵ | ▾”拆分按钮（批量菜单复用 DropdownMenu） -->
                            <div v-else-if="ready.length > 1" class="markdown-ai-box__split" :data-disabled="!takable ? '' : undefined">
                                <button
                                    type="button"
                                    class="markdown-ai-box__split-main nb-ui-focus-ring"
                                    :disabled="!takable"
                                    data-inline-ai-accept
                                    @click="emit('accept')"
                                >
                                    <span>{{ acceptLabel }}</span>
                                    <span class="markdown-ai-box__enter-hint" aria-hidden="true">↵</span>
                                </button>
                                <DropdownMenu
                                    :items="batchMenuItems"
                                    side="top"
                                    align="end"
                                    :side-offset="6"
                                    menu-class="min-w-[168px]"
                                    @select="onBatchSelect"
                                >
                                    <Tooltip :text="text('ai.footer.batchHint')" side="top">
                                        <button
                                            type="button"
                                            class="markdown-ai-box__split-caret nb-ui-focus-ring"
                                            :aria-label="text('ai.footer.batchHint')"
                                            data-inline-ai-batch
                                        >
                                            <span class="i-lucide-chevron-down" aria-hidden="true" />
                                        </button>
                                    </Tooltip>
                                </DropdownMenu>
                            </div>
                            <Button
                                v-else
                                size="sm"
                                variant="primary"
                                class="markdown-ai-box__action-btn markdown-ai-box__primary-btn"
                                :disabled="!takable"
                                data-inline-ai-accept
                                @click="emit('accept')"
                            >
                                <span>{{ acceptLabel }}</span>
                                <span class="markdown-ai-box__enter-hint" aria-hidden="true">↵</span>
                            </Button>
                        </template>
                    </template>

                    <!-- ③ 提示词 / 批注 / 对话输入态：右侧意图（轻盈任务切换）与执行（赤陶发送印章）成组，彻底消灭双「续写」 -->
                    <template v-else>
                        <span v-if="expanded" class="markdown-ai-box__whisper markdown-ai-box__hide-narrow">{{ text("ai.footer.expandedSendWhisper", {mod: props.modKey}) }}</span>
                        <DropdownMenu
                            :items="taskMenuItems"
                            side="top"
                            align="end"
                            :side-offset="6"
                            menu-class="min-w-[228px]"
                            @select="onSelectTask"
                        >
                            <button type="button" class="markdown-ai-box__task-chip nb-ui-focus-ring" data-inline-ai-task>
                                <span :class="activeTaskMeta.icon" class="markdown-ai-box__tool-icon" aria-hidden="true" />
                                <span>{{ text(`ai.mode.${activeTaskMeta.id}.label`) }}</span>
                                <span class="i-lucide-chevron-down markdown-ai-box__chevron" aria-hidden="true" />
                            </button>
                        </DropdownMenu>
                        <Tooltip v-if="!sayable && hasHeldQueue" :text="`${text('ai.footer.resumeQueue')} (Enter)`" side="top">
                            <button
                                type="button"
                                class="markdown-ai-box__send-seal nb-ui-focus-ring"
                                :aria-label="text('ai.footer.resumeQueue')"
                                data-inline-ai-resume
                                @click="emit('resume')"
                            >
                                <span class="i-lucide-play markdown-ai-box__send-icon" aria-hidden="true" />
                            </button>
                        </Tooltip>
                        <Tooltip v-else :text="`${primarySendLabel} (${sendShortcutHint})`" side="top">
                            <button
                                type="button"
                                class="markdown-ai-box__send-seal nb-ui-focus-ring"
                                :disabled="!sayable"
                                :aria-label="primarySendLabel"
                                data-inline-ai-submit
                                @click="(event: MouseEvent) => dispatchSend(event.ctrlKey || event.metaKey)"
                            >
                                <span class="i-lucide-arrow-up markdown-ai-box__send-icon" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    </template>
                </div>
            </footer>
        </template>
    </div>
</template>

<style scoped>
/* 乙·暖陶宣纸轻舱局部配色令牌（零字面色，由 nbook L1 语义色派生） */
.markdown-ai-box {
    --cabin-terracotta: color-mix(in srgb, var(--status-danger) 88%, var(--text-main));
    --cabin-terracotta-soft: color-mix(in srgb, var(--status-danger) 11%, transparent);
    --cabin-terracotta-ring: color-mix(in srgb, var(--status-danger) 24%, transparent);
    --cabin-primary-bg: color-mix(in srgb, var(--status-danger) 84%, var(--text-main));
    --cabin-primary-hover: color-mix(in srgb, var(--status-danger) 74%, var(--text-main));
    --cabin-primary-fg: var(--text-inverse);
    --cabin-primary-shadow: 0 1px 3px color-mix(in srgb, var(--status-danger) 26%, transparent);
    --cabin-drawer-bg: color-mix(in srgb, var(--bg-subtle) 92%, var(--bg-main));
    --cabin-bead-bg: color-mix(in srgb, var(--shadow-color) 7.5%, transparent);

    display: flex;
    min-height: 0;
    flex-direction: column;
    color: var(--text-main);
    font-family: var(--font-ui);
}

:root[data-nb-appearance="dark"] .markdown-ai-box {
    --cabin-terracotta: color-mix(in srgb, var(--status-danger) 90%, var(--text-main));
    --cabin-terracotta-soft: color-mix(in srgb, var(--status-danger) 16%, transparent);
    --cabin-terracotta-ring: color-mix(in srgb, var(--status-danger) 32%, transparent);
    --cabin-primary-bg: color-mix(in srgb, var(--status-danger) 78%, var(--bg-panel));
    --cabin-primary-hover: color-mix(in srgb, var(--status-danger) 86%, var(--bg-panel));
    --cabin-primary-fg: var(--text-inverse);
    --cabin-primary-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 36%, transparent);
    --cabin-drawer-bg: color-mix(in srgb, var(--bg-panel) 78%, var(--bg-input));
    --cabin-bead-bg: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.markdown-ai-box > * {
    flex-shrink: 0;
}

.markdown-ai-box__tabular {
    font-variant-numeric: tabular-nums;
}

/* ── Zone 1: 活态脉搏轨 & 单处浮条头栏（统一 14px/10px 对齐网，无通栏硬线） ── */
.markdown-ai-box__rail,
.markdown-ai-box__float-head {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.markdown-ai-box__rail[data-divided]::after,
.markdown-ai-box__float-head::after,
.markdown-ai-box__live-think-shell::after,
.markdown-ai-box__drawer-shell::after {
    position: absolute;
    right: 14px;
    bottom: 0;
    left: 14px;
    height: 1px;
    background: linear-gradient(
        to right,
        transparent,
        color-mix(in srgb, var(--divider) 78%, transparent) 12%,
        color-mix(in srgb, var(--divider) 78%, transparent) 88%,
        transparent
    );
    content: "";
    pointer-events: none;
}

.markdown-ai-box__rail {
    min-height: 34px;
    padding: 6px 10px 4px 14px;
}

.markdown-ai-box__float-head {
    min-height: 34px;
    padding: 4px 10px 4px 14px;
    font-size: var(--text-xs);
}

.markdown-ai-box__rail-left,
.markdown-ai-box__float-cite {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 6px;
}

.markdown-ai-box__rail-right {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
}

.markdown-ai-box__rail-sep {
    flex-shrink: 0;
    width: 1px;
    height: 12px;
    margin-inline: 2px;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.markdown-ai-box__crest {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.markdown-ai-box__crest-icon {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--cabin-terracotta);
}

.markdown-ai-box__crest-icon[data-streaming] {
    color: var(--status-info);
    animation: markdown-ai-orb-pulse calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-box__crest-label {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.markdown-ai-box__float-snippet {
    max-width: 210px;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-emphasis);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__orb {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--cabin-terracotta);
}

.markdown-ai-box__orb[data-tone="streaming"] {
    background: var(--status-info);
    box-shadow: 0 0 0 3px var(--status-info-bg);
    animation: markdown-ai-orb-pulse calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-box__orb[data-tone="diff"] {
    background: var(--status-success);
    box-shadow: 0 0 0 3px var(--status-success-bg);
}

.markdown-ai-box__orb[data-tone="annot"] {
    background: var(--status-warning);
    box-shadow: 0 0 0 3px var(--status-warning-bg);
}

.markdown-ai-box__orb[data-tone="danger"] {
    background: var(--status-danger);
    box-shadow: 0 0 0 3px var(--status-danger-bg);
}

.markdown-ai-box__rail-status {
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

.markdown-ai-box__rail-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__rail-btn:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.markdown-ai-box__rail-btn:disabled {
    opacity: 0.45;
    cursor: default;
}

.markdown-ai-box__rail-btn.is-active {
    background-color: var(--cabin-terracotta-soft);
    color: var(--cabin-terracotta);
    font-weight: var(--weight-medium);
}

.markdown-ai-box__rail-btn.is-info {
    background-color: var(--status-info-bg);
    color: var(--status-info);
}

.markdown-ai-box__rail-btn.is-warning {
    background-color: var(--status-warning-bg);
    color: var(--status-warning);
}

.markdown-ai-box__rail-btn.is-flash {
    background-color: var(--cabin-terracotta-soft);
    box-shadow: 0 0 0 2px var(--cabin-terracotta-ring);
    color: var(--cabin-terracotta);
    transition:
        background-color var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-base) var(--ease-layout),
        color var(--motion-base) var(--ease-layout);
}

.markdown-ai-box__rail-icon {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
}

.markdown-ai-box__chevron {
    width: 10px;
    height: 10px;
    flex-shrink: 0;
    opacity: 0.55;
    transition:
        transform var(--motion-base) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__rail-btn.is-active .markdown-ai-box__chevron {
    opacity: 1;
    transform: rotate(180deg);
}

.markdown-ai-box__session-trigger {
    max-width: 186px;
    margin-inline-start: -4px;
}

.markdown-ai-box__session-name {
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ── 进度珠（20px 精收，实心朱陶选中态） ── */
.markdown-ai-box__beads {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.markdown-ai-box__bead {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: var(--radius-tag);
    background: var(--cabin-bead-bg);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__bead:hover {
    background: var(--cabin-terracotta-soft);
    color: var(--cabin-terracotta);
}

.markdown-ai-box__bead:active {
    transform: scale(0.94);
}

.markdown-ai-box__bead[data-state="writing"] {
    background: var(--status-info-bg);
    box-shadow: 0 0 0 1px var(--status-info-border);
    color: var(--status-info);
    animation: markdown-ai-bead-breathe calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-box__bead[data-state="ready"] {
    background: var(--status-success-bg);
    color: var(--status-success);
}

.markdown-ai-box__bead[data-selected] {
    background: var(--cabin-primary-bg);
    box-shadow: none;
    color: var(--cabin-primary-fg);
}

/* ── 默认实时滚动思考预览带（2–3 行柔底墨痕视口，顶部极轻渐隐遮罩，零信息重复、零 border-left 色条） ── */
.markdown-ai-box__live-think-shell {
    position: relative;
    background: var(--cabin-drawer-bg);
}

.markdown-ai-box__live-think {
    position: relative;
    display: flex;
    min-height: 0;
    align-items: flex-end;
    gap: 8px;
    padding: 6px 10px 8px 14px;
}

.markdown-ai-box__live-think-more {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 20px;
    padding: 0 6px;
    border-radius: var(--radius-tag);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__live-think-more:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.markdown-ai-box__live-think-viewport {
    min-width: 0;
    flex: 1;
    max-height: 56px;
    overflow-y: auto;
    cursor: pointer;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 30%, var(--text-main) 100%);
    mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 30%, var(--text-main) 100%);
}

.markdown-ai-box__live-think-viewport::-webkit-scrollbar {
    display: none;
}

.markdown-ai-box__live-think-text {
    margin: 0;
    color: color-mix(in srgb, var(--text-secondary) 82%, var(--text-muted));
    font-size: var(--text-xs);
    line-height: 1.54;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* ── 互斥抽屉区 ── */
.markdown-ai-box__drawer-shell {
    position: relative;
    background: var(--cabin-drawer-bg);
}

.markdown-ai-box__drawer-scroll {
    max-height: 214px;
    overflow-y: auto;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-box__drawer-inner {
    display: flex;
    flex-direction: column;
}

.markdown-ai-box__drawer-head {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 28px;
    padding: 6px 10px 4px 14px;
    background: var(--cabin-drawer-bg);
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.markdown-ai-box__drawer-title {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.markdown-ai-box__drawer-sub {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.markdown-ai-box__drawer-head-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.markdown-ai-box__drawer-content {
    padding: 2px 10px 10px 14px;
}

.markdown-ai-box__drawer-empty {
    margin: 0;
    padding: 4px 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* 多处总览 & 批注原地可编辑意见 */
.markdown-ai-box__place-row {
    display: grid;
    grid-template-columns: 20px minmax(104px, 0.9fr) minmax(132px, 1.3fr) auto;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding: 4px;
    border-radius: var(--radius-tag);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__place-row + .markdown-ai-box__place-row {
    border-top: 1px solid color-mix(in srgb, var(--divider) 85%, transparent);
}

.markdown-ai-box__place-row:hover {
    background-color: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.markdown-ai-box__place-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: calc(var(--radius-tag) - 1px);
    background: var(--cabin-terracotta-soft);
    color: var(--cabin-terracotta);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
    cursor: pointer;
}

.markdown-ai-box__place-quote {
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-emphasis);
    font-size: var(--text-xs);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
}

.markdown-ai-box__place-note-wrap {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 5px;
    padding: 3px 7px;
    border: 1px solid transparent;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__place-note-wrap:hover {
    background: color-mix(in srgb, var(--text-main) 6.5%, transparent);
}

.markdown-ai-box__place-note-wrap:focus-within {
    border-color: color-mix(in srgb, var(--status-danger) 42%, var(--border-color));
    background: var(--bg-input);
    box-shadow: 0 0 0 2px var(--cabin-terracotta-soft);
}

.markdown-ai-box__place-note-icon {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    color: var(--text-muted);
    opacity: 0.72;
}

.markdown-ai-box__place-note-input {
    min-width: 0;
    width: 100%;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    outline: none;
}

.markdown-ai-box__place-note-input::placeholder {
    color: var(--text-muted);
}

.markdown-ai-box__place-note-text {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__place-status {
    padding: 1px 6px;
    border-radius: calc(var(--radius-tag) - 1px);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
}

.markdown-ai-box__place-status[data-state="writing"] {
    background: var(--status-info-bg);
    color: var(--status-info);
}

.markdown-ai-box__place-status[data-state="ready"] {
    background: var(--status-success-bg);
    color: var(--status-success);
}

.markdown-ai-box__place-status[data-state="missing"] {
    background: var(--status-warning-bg);
    color: var(--status-warning);
}

.markdown-ai-box__thinking-text,
.markdown-ai-box__summary-text,
.markdown-ai-box__reply-text {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.64;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.markdown-ai-box__thinking-text {
    color: var(--text-secondary);
}

.markdown-ai-box__summary-text {
    margin-bottom: 6px;
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.markdown-ai-box__reply-text {
    color: var(--text-main);
}

/* ── 没接模型引导 ── */
.markdown-ai-box__nomodel {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
}

.markdown-ai-box__nomodel-copy {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.markdown-ai-box__nomodel-title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.markdown-ai-box__nomodel-desc {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.5;
}

.markdown-ai-box__nomodel-actions {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

/* ── Zone 2: 主输入区（14px 左对齐 / 10px 右对齐，⤢ 静息淡隐） ── */
.markdown-ai-box__batch,
.markdown-ai-box__beat {
    margin: 0;
    padding: 6px 10px 0 14px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.5;
}

.markdown-ai-box__composer {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 2px 10px 4px 14px;
}

.markdown-ai-box__input-row {
    display: flex;
    align-items: flex-start;
    gap: 6px;
}

.markdown-ai-box__editor-wrap {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 32px;
    max-height: 120px;
    transition:
        min-height var(--motion-move) var(--ease-layout),
        max-height var(--motion-move) var(--ease-layout);
}

.markdown-ai-box__editor-wrap.is-expanded {
    min-height: 210px;
    max-height: 210px;
}

.markdown-ai-box__editor-wrap :deep(.prompt-editor__prosemirror) {
    padding: 3px 0;
    font-size: var(--text-sm);
    line-height: 1.55;
}

.markdown-ai-box__editor-wrap :deep(.prompt-editor__prosemirror p.is-editor-empty:first-child::before) {
    color: color-mix(in srgb, var(--text-muted) 76%, transparent);
}

.markdown-ai-box__expand-btn {
    flex-shrink: 0;
    margin-top: 4px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__expand-btn[data-typed] {
    opacity: 0.5;
}

.markdown-ai-box:hover .markdown-ai-box__expand-btn,
.markdown-ai-box__expand-btn:focus-visible,
.markdown-ai-box__expand-btn[data-active] {
    opacity: 1;
}

@media (hover: none) {
    .markdown-ai-box__expand-btn {
        opacity: 1;
    }
}

.markdown-ai-box__comment-dot {
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent);
}

/* ── Zone 3: 底工具栏（去顶线，左模型与工具齐平 14px 线，右意图与执行齐平 10px 线） ── */
.markdown-ai-box__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 36px;
    padding: 4px 10px 8px 14px;
}

.markdown-ai-box__footer-left {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    gap: 4px;
}

.markdown-ai-box__footer-right {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
}

.markdown-ai-box__footer-sep {
    flex-shrink: 0;
    width: 1px;
    height: 13px;
    margin-inline: 2px;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.markdown-ai-box__tool-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: var(--control-h-sm);
    height: var(--control-h-sm);
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__tool-btn:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

/* 右侧轻盈任务切换钮（对标 AgentConversationComposer .acv-composer__chip，去重灰框，常态透明底、悬停浮出淡暖晕） */
.markdown-ai-box__task-chip {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    height: var(--control-h-sm);
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__task-chip:hover,
.markdown-ai-box__task-chip[aria-expanded="true"] {
    background-color: color-mix(in srgb, var(--text-main) 6.5%, transparent);
    color: var(--text-main);
}

/* 右侧紧凑赤陶发送印章钮（28×28，对标 AgentConversationComposer .acv-composer__primary，彻底消灭文字重复） */
.markdown-ai-box__send-seal {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: var(--control-h-sm);
    height: var(--control-h-sm);
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-button-sm);
    background: var(--cabin-primary-bg);
    box-shadow: var(--cabin-primary-shadow);
    color: var(--cabin-primary-fg);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__send-seal:hover:not(:disabled) {
    background: var(--cabin-primary-hover);
}

.markdown-ai-box__send-seal:active:not(:disabled) {
    transform: scale(0.95);
}

.markdown-ai-box__send-seal:disabled {
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    box-shadow: none;
    color: var(--text-muted);
    cursor: default;
}

.markdown-ai-box__send-icon {
    width: 14px;
    height: 14px;
}

.markdown-ai-box__tool-btn.is-outlined {
    border-color: var(--control-outline);
    background-color: color-mix(in srgb, var(--bg-panel) 84%, var(--bg-subtle));
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.markdown-ai-box__tool-btn.is-outlined:hover {
    border-color: var(--control-outline-hover);
}

.markdown-ai-box__tool-btn.is-active {
    border-color: var(--cabin-terracotta-ring);
    background-color: var(--cabin-terracotta-soft);
    color: var(--cabin-terracotta);
}

.markdown-ai-box__tool-btn.is-icon {
    min-width: var(--control-h-sm);
    width: var(--control-h-sm);
    padding: 0;
    color: var(--text-muted);
}

.markdown-ai-box__tool-btn.is-icon:hover {
    color: var(--text-main);
}

.markdown-ai-box__tool-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}

.markdown-ai-box__model-slot {
    display: inline-flex;
    min-width: 0;
    align-items: center;
}

.markdown-ai-box__model-slot :deep(.acv-role-picker__trigger) {
    border-color: color-mix(in srgb, var(--border-color) 62%, transparent);
    background: color-mix(in srgb, var(--text-main) 3.5%, transparent);
}

.markdown-ai-box__model-slot :deep(.acv-role-picker__trigger:hover:not(:disabled)),
.markdown-ai-box__model-slot :deep(.acv-role-picker__trigger[aria-expanded="true"]) {
    border-color: color-mix(in srgb, var(--border-strong) 82%, transparent);
    background: color-mix(in srgb, var(--text-main) 6.5%, transparent);
}

.markdown-ai-box__whisper {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
}

.markdown-ai-box__pager {
    display: inline-flex;
    align-items: center;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.markdown-ai-box__pager :deep(button) {
    width: 20px;
    min-width: 20px;
    padding: 0;
}

.markdown-ai-box__action-btn {
    height: var(--control-h-sm);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.markdown-ai-box__primary-btn:not(:disabled) {
    border-color: transparent;
    background-color: var(--cabin-primary-bg);
    box-shadow: var(--cabin-primary-shadow);
    color: var(--cabin-primary-fg);
}

.markdown-ai-box__primary-btn:hover:not(:disabled) {
    background-color: var(--cabin-primary-hover);
}

.markdown-ai-box__action-btn:disabled {
    border-color: transparent;
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    box-shadow: none;
    color: var(--text-muted);
    opacity: 1;
}

.markdown-ai-box__enter-hint {
    margin-inline-start: 2px;
    font-size: var(--text-2xs);
    opacity: 0.68;
}

/* 一体式“收下第 N 处 ↵ | ▾”拆分主按钮（乙套沉稳朱陶，与退回按钮统一 7px 圆角，内线替代硬 border-left） */
.markdown-ai-box__split {
    display: inline-flex;
    align-items: stretch;
    border-radius: var(--radius-button-sm);
    background: var(--cabin-primary-bg);
    box-shadow: var(--cabin-primary-shadow);
    color: var(--cabin-primary-fg);
}

.markdown-ai-box__split[data-disabled] {
    opacity: 0.55;
}

.markdown-ai-box__split-main {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: var(--control-h-sm);
    padding: 0 8px 0 9px;
    border-radius: var(--radius-button-sm) 0 0 var(--radius-button-sm);
    color: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__split-main:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-inverse) 10%, transparent);
}

.markdown-ai-box__split-main:disabled {
    cursor: default;
}

.markdown-ai-box__split-caret {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: var(--control-h-sm);
    border-radius: 0 var(--radius-button-sm) var(--radius-button-sm) 0;
    box-shadow: inset 1px 0 0 color-mix(in srgb, var(--text-inverse) 24%, transparent);
    color: inherit;
    font-size: var(--text-2xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__split-caret:hover {
    background: color-mix(in srgb, var(--text-inverse) 14%, transparent);
}

/* ── 状态与错误提示（对齐 14px 网格） ── */
.markdown-ai-box__stat {
    display: flex;
    gap: 10px;
    margin: 0;
    padding: 0 10px 6px 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.5;
}

.markdown-ai-box__cut {
    color: color-mix(in srgb, var(--status-warning) 70%, var(--text-main));
}

.markdown-ai-box__note {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 14px 6px;
    padding: 6px 10px;
    border-radius: var(--radius-button-sm);
    background: var(--status-danger-bg);
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 1.5;
}

.markdown-ai-box__note > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.markdown-ai-box > .markdown-ai-box__failure {
    margin: 0 14px 6px;
    padding: 6px 10px;
    border-radius: var(--radius-button-sm);
}

/* ── 容器响应式（900px / 520px 零溢出） ── */
@container (max-width: 580px) {
    .markdown-ai-box__hide-medium {
        display: none;
    }
}

@container (max-width: 500px) {
    .markdown-ai-box__hide-narrow {
        display: none;
    }

    .markdown-ai-box__session-trigger {
        max-width: 112px;
    }

    .markdown-ai-box__footer {
        flex-wrap: wrap;
        row-gap: 6px;
    }

    .markdown-ai-box__editor-wrap.is-expanded {
        min-height: 170px;
        max-height: 170px;
    }

    .markdown-ai-box__place-row {
        grid-template-columns: 20px 1fr auto;
    }

    .markdown-ai-box__place-note-wrap {
        grid-column: 2 / -1;
    }
}

@keyframes markdown-ai-orb-pulse {
    0%, 100% {
        opacity: 1;
    }

    50% {
        opacity: 0.48;
    }
}

@keyframes markdown-ai-bead-breathe {
    0%, 100% {
        box-shadow: 0 0 0 1px var(--status-info-border);
    }

    50% {
        box-shadow: 0 0 0 3px var(--status-info-bg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-box__orb[data-tone="streaming"],
    .markdown-ai-box__crest-icon[data-streaming],
    .markdown-ai-box__bead[data-state="writing"] {
        animation: none;
    }

    .markdown-ai-box__editor-wrap,
    .markdown-ai-box__expand-btn,
    .markdown-ai-box__bead,
    .markdown-ai-box__send-seal,
    .markdown-ai-box__rail-btn.is-flash,
    .markdown-ai-box__chevron {
        transition: none;
    }

    .markdown-ai-box__bead:active,
    .markdown-ai-box__send-seal:active:not(:disabled) {
        transform: none;
    }
}
</style>
