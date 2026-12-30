<script setup lang="ts">
/**
 * 对话位置的组件：右栏的视图和编辑区的页面是同一个。状态都在插件级的宿主里（`session-host.ts`），这里借用它，把视图接上，再放切换会话的面板。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch} from "vue";

import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {AgentConversationView, AgentDelegates} from "@notnotype/nb-agent-ui/vue";
import type {AgentConversationServices, AgentViewAction, AgentViewRegistry, AgentWelcomeView, StatusLineSetting} from "@notnotype/nb-agent-ui";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import SkillInitDialog from "./components/SkillInitDialog.vue";
import type {SessionHost} from "./session-host";
import type {SkillInit} from "./skill-init";
import type {RecentSessions, SessionListStore} from "./session-list";
import {subagentStoreKey, toolActionKey, toolActionOf} from "./subagent-store";
import SessionPanelHost from "./SessionPanelHost.vue";
import {watchPaint} from "./paint-metric";
import type {PaintPosition, PaintRecord} from "./paint-metric";
import SubagentsEntry from "./components/SubagentsEntry.vue";
import LessonBar from "./components/LessonBar.vue";
import type {Lesson, LessonState} from "./lesson";
import type {ProfileEntry} from "../shared/contracts";
import type {RunResults, SeenErrors} from "./subagents-panel";
import {WORKBENCH_REFERENCE_DROP} from "nbook/plugins/workbench/shared/contracts";
import type {ViewHead, WorkbenchReferenceDropHost} from "nbook/plugins/workbench/shared/contracts";
import {useDropTarget} from "@notnotype/nb-layout/vue";
import BotFaceSwitch from "./components/BotFaceSwitch.vue";
import type {BotFaceOption} from "./components/BotFaceSwitch.vue";
import BotFilesPane from "./components/BotFilesPane.vue";
import type {BotFiles} from "./bot-files";
import SubchatBar from "./components/SubchatBar.vue";
import type {SubchatBar as SubchatBarController} from "./subchat-bar";
import {referenceText} from "./mentions";
import type {WorkTray} from "./work-tray";
import type {Delegates} from "./delegates";
import {useAgentPageText} from "./text";

const props = defineProps<{
    host: SessionHost;
    list: SessionListStore;
    /** 第一屏的最近对话，第一屏出现时这里刷新它。 */
    recent: RecentSessions;
    welcome: AgentWelcomeView;
    draftProfile: {readonly name: string; readonly icon: string} | null;
    registry: AgentViewRegistry;
    renderers: AgentViewRenderers;
    services: AgentConversationServices;
    pickProfile: () => Promise<string | null | undefined>;
    labels: {readonly renameTitle: string; readonly rename: string; readonly cancel: string};
    /** 选了未初始化的 Skill 时的确认框（skills.md 输出 27）。 */
    skillInit: SkillInit;
    /** 子代理入口要的（conversation.md 输出 43）：Profile 名、插件作用域的出错看过没有与收口结果。 */
    subagents: {readonly profiles: readonly ProfileEntry[]; readonly seen: SeenErrors; readonly results: RunResults};
    /** 右栏的视图接管了面板头时工作台给的标题区（views.md 输出 19）；编辑区页面没有。 */
    head?: ViewHead | null;
    /** 状态栏的设置与它的两个动作（conversation.md 输出 45）：勾选改设置、“状态栏设置…”打开设置分区。 */
    statusLine: {readonly setting: StatusLineSetting; toggle(id: string): void; openSettings(): void};
    /**
     * 按面板头的标题做什么：不给时开头里的会话列表下拉（编辑区页面）；消息视图给开抽屉，列表在消息视图里，没有下拉，`titlePopup` 也由它写。
     */
    titleAction?: (() => void) | null;
    /** 放在可关的面板里（书房的看板娘面板）：头的右列最后画“关闭”，点它与输入框里按 Esc 都调它。 */
    close?: (() => void) | null;
    /**
     * 输入框里按 Esc 调它，头里不画“关闭”：外框自己已有收起按钮的位置（写作助手）用它，免得两个按钮做同一件事。
     * 与 `close` 同给时 Esc 调它。
     */
    escape?: (() => void) | null;
    /** 不放会话列表（头的标题下拉）：书房的面板里只开 bot 的主对话。没传的布尔属性 Vue 当成 false，所以写成反向的。 */
    noSessionList?: boolean;
    /** 这个位置放进头上“⋯”的几项（消息视图的浮出窗口、最大化）。 */
    hostMenu?: {readonly items: readonly DropdownMenuItemData[]; select(id: string): void} | null;
    /** 头的左列不画“新建”：消息视图把新对话挪进了视图段（conversation.md 输出 44、57）。写成反向的，理由同上。 */
    noNewSession?: boolean;
    /** 首屏指标（conversation.md 输出 56）：这个位置叫什么、记到哪。 */
    paint?: {readonly position: PaintPosition; readonly now: () => number; readonly record: (level: "info" | "warning", record: PaintRecord) => void} | null;
    /** 资源管理器的行拖到输入框上时拖影写的字；给了才收拖进来的引用。 */
    referenceLabel?: string | null;
    /** “学一遍”（conversation.md 输出 80）：给了就在输入框上面画那一条、给要点的按钮加光。只有消息视图的位置给。 */
    lesson?: Lesson | null;
    /** “派出去的活”（conversation.md 输出 83，`work-tray.ts`）：bot 的主对话里画在输入框上面，并取代顶栏的子代理入口（输出 43）。 */
    workTray?: WorkTray | null;
    /** 委托单（bots/delegates.md，`delegates.ts`）：开着 bot 的聊天时头上多一个“聊天、委托单”的切换，委托单盖在聊天上。 */
    delegates?: Delegates | null;
    /** 记忆与文件（`bot-files.ts`）：开着带文件能力的 bot 时头上多出“记忆与文件”，切过来翻阅、就地改人设与记忆。 */
    botFiles?: BotFiles | null;
    /** 副聊天顶部轻标题流（`subchat-bar.ts`，fidelity.md T11）：仅在副聊天出现，主聊天为 null。 */
    subchat?: SubchatBarController | null;
}>();

const t = useAgentPageText();

// ─── 委托单与记忆文件 ────────────────────────────────────────────────────

const delegatesView = computed(() => props.delegates?.view.value ?? null);
const delegatesShown = computed(() => props.delegates?.shown.value === true);
const botFilesView = computed(() => props.botFiles?.view.value ?? null);
const botFilesShown = computed(() => props.botFiles?.shown.value === true);
const subchatView = computed(() => props.subchat?.view.value ?? null);
const activeFace = computed(() => (delegatesShown.value ? "delegates" : botFilesShown.value ? "files" : "chat"));
const covered = computed(() => delegatesShown.value || botFilesShown.value);
/**
 * 普通「会话」页保留完整状态栏；Bot 聊天页（含委托单或派活托盘）默认收起常驻工程遥测状态栏，
 * 仅在断连、费用告警、宿主提醒或运行中按需浮现，避免窄栏与书房聊天出现双层底栏噪音（P0-8）。
 */
const showStatusBar = computed(() => {
    if (props.delegates == null && props.workTray == null) return true;
    const ctx = props.host.ctx.value;
    return ctx.connection.status !== "connected"
        || ctx.usage.costState === "warned"
        || (ctx.reminders?.length ?? 0) > 0
        || ctx.run.status !== "idle";
});
const faces = computed<readonly BotFaceOption[]>(() => {
    const waiting = props.delegates?.waiting.value ?? 0;
    const list: BotFaceOption[] = [
        {value: "chat", label: t("conversation.delegates.chat"), iconClass: "i-lucide-message-square"},
        {value: "delegates", label: t("conversation.delegates.delegates"), iconClass: "i-lucide-clipboard-list", ...(waiting > 0 ? {count: waiting} : {})},
    ];
    if (botFilesView.value !== null) {
        list.push({
            value: "files",
            label: t("conversation.delegates.files"),
            title: t("conversation.delegates.filesTitle"),
            iconClass: "i-lucide-book-open",
            ...(props.botFiles?.attention.value === true ? {attention: true} : {}),
        });
    }
    return list;
});
function showFace(face: string): void {
    if (face === "delegates") {
        props.botFiles?.hide();
        props.delegates?.show();
    } else if (face === "files") {
        props.delegates?.hide();
        props.botFiles?.show();
    } else {
        props.delegates?.hide();
        props.botFiles?.hide();
    }
}
// 外部入口（如批活条或名单点一件活）直接展开委托单时，同步收起“记忆与文件”盖层。
watch(delegatesShown, (shown) => {
    if (shown) props.botFiles?.hide();
});

/** bot 的主对话（开着的会话有归属）：子代理入口不画，派出去的活在输入框上面管（输出 43、83）。 */
const ownedChat = computed(() => props.workTray != null && props.host.owner.value != null);

const rootRef = ref<InstanceType<typeof AgentConversationView> | null>(null);

/**
 * 拖进来的引用（conversation.md）：登记在整个对话上，只有指针在能写的输入框上才收，别处交给外壳照旧在编辑区打开。反馈是输入框
 * 根上的 `data-agent-reference-drop`。
 */
const viewEl = computed((): Element | null => (rootRef.value?.$el as Element | undefined) ?? null);
const composerAt = (top: unknown): Element | null => {
    const composer = top instanceof Element ? top.closest("[data-agent-composer]") : null;
    return composer !== null && viewEl.value?.contains(composer) === true && !composer.hasAttribute("data-readonly") ? composer : null;
};
const referenceDrop: WorkbenchReferenceDropHost = {
    label: (top) => (props.referenceLabel == null || composerAt(top) === null ? null : props.referenceLabel),
    show: (active) => {
        const composer = viewEl.value?.querySelector("[data-agent-composer]") ?? null;
        composer?.toggleAttribute("data-agent-reference-drop", active);
    },
    commit: (addresses) => {
        rootRef.value?.insertIntoComposer(referenceText(addresses));
    },
};
useDropTarget(viewEl, [WORKBENCH_REFERENCE_DROP], () => referenceDrop);

// 子代理与后台命令卡片的数据：按宿主（这个对话位置的当前会话）一份，卡片注入，不进 ctx。
provide(subagentStoreKey, props.host.subagents);
provide(toolActionKey, (tool, toolId) => toolActionOf(props.registry, tool, toolId));

/**
 * 头送进面板头的三列（视图的 `headTargets`）：面板头画出位置时送过去，成了标签条、浮动窗等不给位置时回到内容里。位置是工作台的
 * 元素，共用合同里写成 `object`，这里按元素收下。
 */
const headTargets = computed(() => {
    const slots = props.head?.slots.value ?? null;
    if (slots === null) return null;
    const {start, title, afterTitle, end, handle} = slots;
    return start instanceof HTMLElement && title instanceof HTMLElement && end instanceof HTMLElement && handle instanceof HTMLElement
        ? {start, title, ...(afterTitle instanceof HTMLElement ? {afterTitle} : {}), end, anchor: handle}
        : null;
});
/** 会话列表开着没有：本地持有，按面板头的标题切换、写回标题按钮的 `aria-expanded`；头回到内容里时照旧开着。 */
const sessionsOpen = ref(false);
const ownList = computed(() => !props.noSessionList && (props.titleAction === undefined || props.titleAction === null));
watch(sessionsOpen, (open) => {
    if (props.head && ownList.value) props.head.titlePopup.value = {expanded: open};
}, {immediate: true});

let giveBack: (() => void) | null = null;
let stopTitlePress: (() => void) | null = null;
let stopPaint: (() => void) | null = null;
/** 视图画出下一帧：Vue 先把这次的改动写进 DOM，再等浏览器画一帧、下一帧开始时就画过了。 */
const afterPaint = (): Promise<void> => nextTick().then(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const page = {
    visible: () => document.visibilityState === "visible",
    onHidden: (listener: () => void) => {
        const onChange = (): void => {
            if (document.visibilityState === "hidden") listener();
        };
        document.addEventListener("visibilitychange", onChange);
        return () => document.removeEventListener("visibilitychange", onChange);
    },
};
onMounted(() => {
    // 先挂上指标再借用：借用可能就地开始重新订阅（`reattach`），起点要被看到。
    if (props.paint) stopPaint = watchPaint({host: props.host, position: props.paint.position, now: props.paint.now, afterPaint, page, record: props.paint.record});
    giveBack = props.host.borrow();
    void props.host.restore();
    stopTitlePress = props.head?.onTitlePress(() => {
        if (props.titleAction) props.titleAction();
        else sessionsOpen.value = !sessionsOpen.value;
    }) ?? null;
});
onBeforeUnmount(() => {
    stopPaint?.();
    giveBack?.();
    stopTitlePress?.();
    if (props.head && ownList.value) props.head.titlePopup.value = null;
});

// 第一屏出现时（切到没有消息的会话、新建、没选会话）重取最近对话：别处新建、改名、归档过，这里不知道（conversation.md 输出 41）。
// 两个源分别比较：getter 交回新数组时 ctx 每变一次都算变了，第一屏开着期间会一直重取。
watch([() => props.host.ctx.value.session?.id ?? null, () => props.host.ctx.value.messages.length === 0], ([, empty]) => {
    if (empty) void props.recent.refresh();
}, {immediate: true});

/** 顶栏的新建也要先选 Profile；一行托盘与批活条的 `work.show` 交给委托单详情。 */
async function onAction(action: AgentViewAction): Promise<void> {
    if (action.type === "work.show") {
        if (props.delegates != null) {
            if (action.id === null) props.delegates.show();
            else props.delegates.showWork(action.id);
            return;
        }
        if (action.id !== null) {
            props.host.act({type: "session.select", sessionId: action.id});
            return;
        }
    }
    if (props.workTray?.handle(action) === true) return;
    if (action.type === "statusLine.toggle") {
        props.statusLine.toggle(action.id);
        return;
    }
    if (action.type === "statusLine.openSettings") {
        props.statusLine.openSettings();
        return;
    }
    if (action.type !== "session.create" || action.profileKey !== undefined) {
        props.host.act(action);
        return;
    }
    const profile = await props.pickProfile();
    if (profile !== null) props.host.act(profile === undefined ? action : {...action, profileKey: profile});
}

/** 这一刻要画的教学状态；不画时为 null。 */
const lessonShown = computed((): Exclude<LessonState, {kind: "off"}> | null => {
    const lesson = props.lesson;
    if (lesson == null || !lesson.visible.value) return null;
    const state = lesson.state.value;
    return state.kind === "off" ? null : state;
});
// 收掉这个对话位置（关掉视图、切走页面）时教学结束（conversation.md 输出 80）。还在等会话打开、没开始的不算：接好模型的那一刻
// 消息视图可能正被揭示而重挂。
onBeforeUnmount(() => {
    if (props.lesson != null && props.lesson.state.value.kind !== "off") props.lesson.close();
});
/** 点“跳过”“关掉”后那个按钮就没了：焦点回到输入框，不掉到页面上。 */
const leaveLesson = (leave: () => void): void => {
    leave();
    void nextTick(() => rootRef.value?.focusComposer());
};

defineExpose({
    focusComposer: () => rootRef.value?.focusComposer(),
    /** 把引用插进输入框（“引用到对话”与拖入的引用）；输入框不在或只读时交回 false。 */
    insertIntoComposer: (text: string): boolean => rootRef.value?.insertIntoComposer(text) ?? false,
});
</script>

<template>
    <AgentConversationView
        ref="rootRef"
        class="h-full w-full"
        :ctx="props.host.ctx.value"
        :services="props.services"
        :registry="props.registry"
        :renderers="props.renderers"
        :status-bar="showStatusBar"
        :host-menu="props.hostMenu?.items ?? []"
        :new-session="!props.noNewSession"
        :welcome="props.welcome"
        :draft-profile="props.draftProfile"
        :status-line="props.statusLine.setting"
        head-align="start"
        :head-targets="headTargets"
        :head-window-drag="props.head?.ownHead.value === true"
        :sessions-open="sessionsOpen"
        :closable="typeof props.close === 'function'"
        :attention="props.lesson?.attention.value ?? null"
        :tray="props.workTray?.tray.value ?? null"
        :covered="covered"
        @update:sessions-open="(open: boolean) => (sessionsOpen = open)"
        @action="onAction"
        @host-menu="(id: string) => props.hostMenu?.select(id)"
        @close="props.close?.()"
        @escape="(props.escape ?? props.close)?.()"
    >
        <template v-if="ownList" #sessions="{close}">
            <SessionPanelHost :store="props.list" :host="props.host" :pick-profile="props.pickProfile" :labels="props.labels" @opened="close()" />
        </template>
        <template v-if="subchatView !== null" #stream-top>
            <SubchatBar
                :view="subchatView"
                @open-main="props.subchat?.openMain()"
                @rename="(title: string) => void props.subchat?.rename(title)"
            />
        </template>
        <template #composer-top>
            <Transition name="lesson-rise">
                <LessonBar
                    v-if="lessonShown !== null"
                    :state="lessonShown"
                    @skip="leaveLesson(() => props.lesson?.skip())"
                    @close="leaveLesson(() => props.lesson?.close())"
                    @starter="(text: string) => props.lesson?.starter(text)"
                />
            </Transition>
        </template>
        <template v-if="delegatesView !== null || botFilesView !== null" #cover>
            <Transition name="delegates-fade">
                <div v-if="delegatesShown && delegatesView !== null" class="delegates-cover">
                    <AgentDelegates :view="delegatesView" :renderers="props.renderers" @action="(action) => props.delegates?.handle(action)" />
                </div>
                <div v-else-if="botFilesShown && botFilesView !== null" class="delegates-cover">
                    <BotFilesPane
                        :view="botFilesView"
                        :renderers="props.renderers"
                        @action="(action) => void props.botFiles?.handle(action)"
                    />
                </div>
            </Transition>
        </template>
        <template v-if="delegatesView !== null" #head-after>
            <BotFaceSwitch
                :model-value="activeFace"
                :options="faces"
                :label="t('conversation.delegates.switch')"
                :host-el="headTargets?.afterTitle ?? headTargets?.end ?? null"
                @update:model-value="showFace"
            />
        </template>
        <template v-if="!ownedChat" #head-trailing>
            <SubagentsEntry
                :profiles="props.subagents.profiles"
                :seen="props.subagents.seen"
                :results="props.subagents.results"
                @select="(sessionId: string) => props.host.act({type: 'session.select', sessionId})"
            />
        </template>
    </AgentConversationView>
    <SkillInitDialog
        :open="props.skillInit.state.value.open"
        :name="props.skillInit.state.value.name"
        :phase="props.skillInit.state.value.phase"
        :plan="props.skillInit.state.value.plan"
        :failure="props.skillInit.state.value.failure"
        @update:open="(open: boolean) => open || props.skillInit.close()"
        @confirm="void props.skillInit.confirm()"
    />
</template>

<style scoped>
/* 委托单盖在聊天上，交叠淡入淡出：聊天不卸载，切回来滚动位置与草稿都在。 */
.delegates-cover {
    position: absolute;
    inset: 0;
    z-index: 10;
    isolation: isolate;
    /* 和它盖住的聊天白纸同一个底色（fusion.md 第 1 批）。 */
    background: var(--panel-surface);
}
.delegates-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.delegates-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}
.delegates-fade-enter-from,
.delegates-fade-leave-to {
    opacity: 0;
}

/* 教学那一条：从下往上浮出（它贴着输入框，来处在下面），收起只淡出。 */
.lesson-rise-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.lesson-rise-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}
.lesson-rise-enter-from {
    opacity: 0;
    transform: translateY(8px);
}
.lesson-rise-leave-to {
    opacity: 0;
}
</style>
