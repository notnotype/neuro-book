<script setup lang="ts">
/**
 * “消息”视图（docs/specs/agent/conversation.md 输出 1–3、53、57，docs/specs/bots/view.md）：nb-agent-ui 的 `AgentMessages` 外框，聊天区是右栏
 * 这个位置的对话（`ConversationHost`），视图段借给右轨（docs/specs/workbench/views.md 输出 21，常驻）：收着是 bot 头像，展开是各归属插件的
 * 联系人名单，顶行有搜索与加号（bots/view.md 输出 10）。会话面板在单独的“会话”视图（conversation.md 输出 82）。
 *
 * 停靠在 IDE 右栏时（`popupRoster`）：对话头接管面板头标题区（输出 44），紧挨当前名牌在第二层对话头内展示最多 3–4 位高频 Bot 圆角方小头像
 * 一键快切（`BotQuickSwitch`，窄于 380px 自动收起仅留当前名牌与未读点），点当前名牌仍展开完整三层名单浮层。
 * 右端常驻只有“新建”与“⋯”：浮出窗口、最大化收在“⋯”里（`hostMenu`），面板头自己随鼠标出现的那两个框架按钮不再画。
 * 浮成独立单标签窗时（`ownHead`，`VIEW_OWN_HEAD`）：自绘整个头并升级为 QQ 式双栏暖纸浮窗（`BotFloatShell`：宽于等于 640px 左侧 236px 常驻
 * `AgentMessagesList` 名单 + 右侧完整 `ConversationHost`，窄于 640px 自动收成抽屉开关），与右栏共享同一份会话与外部 Agent 状态、不卸载对话。
 *
 * 点联系人到聊天出现之间（没有模型、正在取主对话、取不到、联系人不能用），以及按会话 id 进的主对话的 bot 已删除（“找不到这个 bot”，
 * 带“全部 bot”）时在聊天区上面盖一层（`ContactCover`），选择由插件交进来的联系人打开流程（`opener`）持有；盖层与聊天区是兄弟元素，宿主的对话不卸载，盖着时设 `inert`，焦点与读屏只到盖层。
 */
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {ShallowRef} from "vue";

import type {MessagesAddBot, MessagesTreeAction} from "@notnotype/nb-agent-ui";

import {IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {AgentMessages, AgentMessagesList} from "@notnotype/nb-agent-ui/vue";
import type {MessagesSegmentPlacement} from "@notnotype/nb-agent-ui/vue";

import {viewHeadOf, viewRailOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

import BotFloatShell from "./components/BotFloatShell.vue";
import BotQuickSwitch from "./components/BotQuickSwitch.vue";
import {pickQuickSwitchContacts} from "./components/quick-switch";
import ContactCover from "./components/ContactCover.vue";
import type {ContactCoverState} from "./components/ContactCover.vue";
import ConversationHost from "./ConversationHost.vue";
import type {ContactOpener} from "./contact-opener";
import type {ChatTrees, ChatTreesHost} from "./chat-trees";
import {MESSAGES_HEAD_BAND} from "./messages-head";
import {contactKey} from "./contact-opener";
import {createMessagesModel} from "./messages-model";
import {pinFailedText} from "./pin-failure";
import type {OwnerProvider} from "./owner-providers";
import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";
import {useAgentPageText} from "./text";
import {useWindowFocus} from "./window-focus";
import {noModelDoorOf, type ModelConnect} from "./model-gate";

const props = defineProps<{
    context: ViewContext;
    /** 交给 `ConversationHost` 的全部属性（不含 `head`、`titleAction` 与 `hostMenu`，这里给）。 */
    conversation: Omit<InstanceType<typeof ConversationHost>["$props"], "head" | "titleAction" | "hostMenu">;
    host: SessionHost;
    /** 这个宿主的联系人打开流程（插件随宿主建一份：`focus-session` 与恢复也经它，盖层不随视图挂卸丢掉）。 */
    opener: ContactOpener;
    list: SessionListStore;
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    /** 有没有模型（`model-gate.ts`）：为 false 且没有打开的会话时聊天区盖第一屏（conversation.md 输出 79）。 */
    hasModel: boolean | null;
    /** 窗口的“接上模型”（`model-gate.ts`）与这个位置在其中的名字。 */
    modelConnect: ModelConnect;
    connectPosition: string;
    /** 揭示通道：把消息视图带到前面（区域显示、退出盖着它的最大化），交回成功没有（`plugin.ts` 的 `revealMessages`）。 */
    reveal: () => Promise<boolean>;
    /** 要展开名单并聚焦搜索：这里取走（写回 false）后展开。 */
    listRequest: ShallowRef<boolean>;
    /** 联系人第二行的状态（`dispatch.ts` 的 `contactStatusOf` 写成文字）。 */
    statusOf: (sessionId: string | null) => {readonly kind: "waiting" | "running"; readonly text: string} | null;
    /** 名单里联系人下面的一层（`chat-trees.ts`，插件级一份），与它要工作台做的两样。 */
    trees: ChatTrees;
    treesHost: Pick<ChatTreesHost, "showWork" | "stopWork" | "openFile">;
    /** 停靠着的消息视图浮出窗口与最大化；`null` 是此刻不提供（场景模式：那是 IDE 布局的事，在场景里做会改到另一个模式的布局）。 */
    frame: {readonly maximized: boolean; float(): void; toggleMaximized(panelId: string | null): void} | null;
    /** 插件的诊断出口（`plugin.ts` 的 `report`）。 */
    report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 发警告通知（置顶失败）。 */
    notify: (message: string) => void;
}>();

const t = useAgentPageText();

// ─── 头 ──────────────────────────────────────────────────────────────────

const head = viewHeadOf(props.context);
const ownHead = computed(() => head?.ownHead.value === true);
/**
 * 自绘头（QQ 式双栏独立浮窗）时给 nb-agent-ui 的头高与右端让位（工作台把盖在右上角的“回到停靠”按钮宽度写在内容上）。
 */
const ownHeadStyle = computed(() => {
    if (!ownHead.value) return undefined;
    const insetEnd = placement.value.kind === "edge" ? "0px" : "var(--workbench-own-head-inset-end, 0px)";
    return {"--acv-head-height": `${MESSAGES_HEAD_BAND}px`, "--acv-head-inset-end": insetEnd, "--acv-segment-inset-top": `${MESSAGES_HEAD_BAND}px`};
});
// 停靠时总是接管面板头（输出 44、57）；浮成窗时工作台不看它。在 setup 里同步写，首帧不翻。
if (head !== null) {
    head.claim.value = true;
    head.titlePopup.value = null;
}
onBeforeUnmount(() => {
    if (head !== null) head.titlePopup.value = null;
});

// ─── 视图段 ───────────────────────────────────────────────────────────────

const rail = viewRailOf(props.context);
/** 独立浮窗态由 `BotFloatShell` 自持 QQ 式双栏名单，`AgentMessages` 不再额外画旧右缘 48px 条；停靠态按工作台给的侧轨/浮层位置。 */
const placement = computed((): MessagesSegmentPlacement => {
    if (ownHead.value) return {kind: "none"};
    const current = rail?.placement.value ?? {kind: "none" as const};
    return current.kind === "window" ? {kind: "edge", width: current.width, tooNarrow: current.tooNarrow} : current;
});
const expanded = computed(() => rail?.expanded.value === true);
/** 停靠着、区域隐藏或拖到零（视图此刻不可见）：“当前”退成弱描边。 */
const weak = computed(() => placement.value.kind === "rail" && !props.context.visible.value);
/** 名单的搜索词：视图段收起或切换浮窗窄宽时列表可能重建，留在这里；同步给 `chat-trees` 让搜索框同时搜聊天标题。 */
const botQuery = ref("");
watch(botQuery, (query) => props.trees.setSearchQuery(query), {immediate: true});
onBeforeUnmount(() => props.trees.setSearchQuery(""));

// ─── 联系人、选择与“看到”（`messages-model.ts`） ─────────────────────────

const model = createMessagesModel({
    host: props.host,
    opener: props.opener,
    providers: () => props.providers,
    selectSession: (id) => props.host.act({type: "session.select", sessionId: id}),
    statusOf: (sessionId) => props.statusOf(sessionId),
    treeOf: (plugin, provider, contact) => props.trees.treeOf(plugin, provider, contact),
    texts: {contactsFailed: (code) => t("conversation.messages.contactsFailed", {code}), pinFailed: (pinned, code) => pinFailedText(pinned, code, t)},
    notify: (message) => props.notify(message),
});
const {sections, selected, selectedSession, pending, pickBot} = model;
const allContacts = computed(() => sections.value.flatMap((section) => section.contacts));
const currentContactKey = computed(() => (selected.value?.kind === "contact" ? selected.value.key : null));
const otherBotWaiting = computed(() => allContacts.value.some((contact) => contact.key !== currentContactKey.value && contact.activity === "waiting"));

// 场景把消息视图升格成主舞台（Agent 景），或 IDE 右栏没有常驻侧轨且已接入模型：没有打开会话时自动直达第一位主 Bot。
const isStage = computed(() => props.context.stage?.value === true);
const hasFixedRail = computed(() => placement.value.kind === "edge" || (placement.value.kind === "rail" && placement.value.overlay !== true));
const popupRoster = computed(() => !ownHead.value && !hasFixedRail.value);
const autoOpenFirst = computed(() => isStage.value || (popupRoster.value && props.hasModel === true));
let stageAutoOpened: string | null = null;
const firstContactKey = computed(() => allContacts.value[0]?.key ?? null);
watch([autoOpenFirst, firstContactKey] as const, ([autoOpen, first], [wasAuto]) => {
    if (autoOpen) {
        if (props.host.sessionId.value === null && pending.value === null) {
            if (first !== null) {
                stageAutoOpened = first;
                void model.openContact(first);
            }
        }
        return;
    }
    if (wasAuto && props.host.sessionId.value === null) {
        if (pending.value !== null && stageAutoOpened !== null && pending.value.key === stageAutoOpened && pending.value.step === "no-model") {
            props.opener.cancel();
        }
    }
    stageAutoOpened = null;
}, {immediate: true});
/** 第一屏的图：星璃画立绘（ModelDoor 自带），别的 bot 用自己的头像（conversation.md 输出 79）。 */
const cover = computed((): ContactCoverState | null => {
    const contacts = allContacts.value;
    // 点了联系人才发现没有模型：第一屏写这个联系人。
    if (pending.value?.step === "no-model") {
        const key = pending.value.key;
        return noModelDoorOf(contacts.find((contact) => contact.key === key) ?? {key, name: pending.value.name});
    }
    // 从提示卡打开的接上模型面板盖在开着的会话上，返回就回到会话（conversation.md 输出 79）。
    if (props.modelConnect.panelAt(props.connectPosition) !== null && pending.value === null) return noModelDoorOf(contacts[0]);
    // 还没有模型、没有打开的会话、也没有在途的联系人：第一屏先于“选一个 bot”（conversation.md 输出 79）。名字取第一位联系人。
    if (props.hasModel === false && props.host.sessionId.value === null && pending.value === null) return noModelDoorOf(contacts[0]);
    if (pickBot.value) return {kind: "pick-bot"};
    return pending.value === null ? null : {kind: "pending", pending: pending.value};
});

const messagesRef = ref<InstanceType<typeof AgentMessages> | null>(null);
const floatListRef = ref<InstanceType<typeof AgentMessagesList> | null>(null);
const conversationRef = ref<InstanceType<typeof ConversationHost> | null>(null);
const floatDrawerOpen = ref(false);
const floatNarrow = ref(false);
/** 快切条此刻最多露几位（含当前 Bot），0 是收起。 */
const quickSwitchLimit = ref(0);

const focusComposer = (): void => {
    void nextTick(() => conversationRef.value?.focusComposer());
};

/** “+N”与盖层上的“全部 bot”：浮窗态直接展开左栏/抽屉并聚焦搜索；停靠态向工作台请求展开。 */
async function showList(): Promise<void> {
    if (ownHead.value) {
        if (floatNarrow.value) floatDrawerOpen.value = true;
        await nextTick();
        floatListRef.value?.focusSearch();
        return;
    }
    if (await requestRail(true) === "done") messagesRef.value?.focusSearch();
}

/** 向工作台要展开或收起；工作台的处理抛了错（`ViewRail.request` 交回失败的 Promise）时当作没要到，留一条诊断。 */
async function requestRail(expanded: boolean): Promise<"done" | "too-narrow" | "revoked"> {
    if (rail === null) return "revoked";
    try {
        return await rail.request(expanded);
    } catch (error) {
        props.report("rail-request-failed", "消息视图段的展开请求失败", {error: error instanceof Error ? error.message : String(error)});
        return "revoked";
    }
}

// 要展开名单的请求（盖层以外的入口）：插件那边先揭示了视图，这里取走请求、展开名单（视图这时才挂上的话，挂上时取）。
watch(() => props.listRequest.value, (wanted) => {
    if (!wanted) return;
    props.listRequest.value = false;
    void showList();
}, {immediate: true});

/**
 * 视图段与列表里打开、新建之后走揭示通道（输出 57 的“打开”）：区域隐藏、拖到零或被别的面板最大化盖着时，侧轨还在、聊天区看不到。先选会话再揭示：
 * 揭示要等，在途的那次不能在用户的新选择之后再改选择。揭示完了焦点交给聊天输入框，只有最后一次揭示给；这时聊天区上还盖着（点了 bot、
 * 主对话还在取，聊天区 `inert`）就等盖层撤掉再给。打开失败、没有模型时盖层留着、不再等，之后撤掉也不抢焦点。
 */
let reveals = 0;
const focusWanted = ref(false);
/** `settled`：还要等它落定再给焦点（新建、换到另一场聊天：落定前聊天区还会换成新会话的第一屏，先给的焦点会跟着旧的输入框丢掉）。 */
async function revealAndFocus(settled: Promise<unknown> = Promise.resolve()): Promise<void> {
    const seq = ++reveals;
    focusWanted.value = false;
    const [shown] = await Promise.all([props.reveal(), settled]);
    if (shown && seq === reveals) focusWanted.value = true;
}
watch([focusWanted, cover], ([wanted, current]) => {
    if (!wanted) return;
    if (current === null) {
        focusWanted.value = false;
        focusComposer();
    } else if (current.kind === "pending" && current.pending.step !== "opening") {
        focusWanted.value = false;
    }
});

/** 名单盖在对话上（IDE 右栏面板头下方的浮层）：选好了就收起，不挡着刚打开的那一场。 */
const overlaid = computed(() => rail?.placement.value.kind === "rail" && rail.placement.value.overlay === true);
watch([popupRoster, overlaid], ([canPopup, open]) => {
    if (head !== null) head.titlePopup.value = canPopup ? {expanded: open} : null;
}, {immediate: true});
const titleAction = (): void => {
    if (popupRoster.value) void requestRail(!overlaid.value);
};
function leaveList(): void {
    if (overlaid.value) void requestRail(false);
    if (floatDrawerOpen.value) floatDrawerOpen.value = false;
}

/** 名单收在浮层里时（IDE 单视图与多视图两层态）：标题按钮末尾补下拉箭头与窄栏提醒数，紧挨名牌补高频 Bot 小头像快切条，右端补“新开一场对话”。 */
const headTitleSlot = computed((): HTMLElement | null => {
    const slots = head?.slots.value ?? null;
    return popupRoster.value && slots?.title instanceof HTMLElement ? slots.title : null;
});
const headAfterSlot = computed((): HTMLElement | null => {
    const slots = head?.slots.value ?? null;
    return popupRoster.value && slots?.afterTitle instanceof HTMLElement ? slots.afterTitle : null;
});
const headEndSlot = computed((): HTMLElement | null => {
    const slots = head?.slots.value ?? null;
    return popupRoster.value && slots?.end instanceof HTMLElement ? slots.end : null;
});
const waitingTotal = computed(() => allContacts.value.reduce((sum, contact) => {
    const treeWaiting = contact.tree?.chats.filter((chat) => chat.activity === "waiting").length ?? 0;
    return sum + Math.max(treeWaiting, contact.activity === "waiting" ? 1 : 0);
}, 0));
const quickSwitchVisibleKeys = computed(() => {
    if (quickSwitchLimit.value === 0 || allContacts.value.length <= 1) return new Set<string>();
    return new Set(pickQuickSwitchContacts(allContacts.value, currentContactKey.value, quickSwitchLimit.value, {includeCurrent: true}).map((contact) => contact.key));
});
const hasHiddenWaiting = computed(() => allContacts.value.some((contact) => contact.activity === "waiting" && !quickSwitchVisibleKeys.value.has(contact.key)));
/** 窄栏收起快切头像、只有 1 位 Bot 或没露出来的搭子在等你处理时在名牌上显示待处理计数。 */
const showNameplateWaiting = computed(() => waitingTotal.value > 0 && (quickSwitchLimit.value === 0 || allContacts.value.length <= 1 || hasHiddenWaiting.value));

/**
 * 浮出窗口与最大化放进“⋯”。只在名单收成浮层的停靠态给（IDE 右栏）：这时顶头要让给名牌、快切与分区切换；别的位置面板头的框架按钮照旧。
 */
const hostMenu = computed(() => {
    const frame = props.frame;
    if (!popupRoster.value || frame === null) return null;
    const items: DropdownMenuItemData[] = [
        ...(frame.maximized ? [] : [{id: "float", label: t("conversation.messages.float"), iconClass: "i-lucide-picture-in-picture-2"}]),
        frame.maximized
            ? {id: "maximize", label: t("conversation.messages.restore"), iconClass: "i-lucide-minimize-2"}
            : {id: "maximize", label: t("conversation.messages.maximize"), iconClass: "i-lucide-maximize-2"},
    ];
    return {
        items,
        select: (id: string): void => {
            if (id === "float") frame.float();
            // 面板 id 在分节换位、重建后会变，点的那一刻从面板头上读。
            else if (id === "maximize") frame.toggleMaximized(headEndSlot.value?.closest("[data-panel-head]")?.getAttribute("data-panel-head") ?? null);
        },
    };
});

function newChat(): void {
    const owner = props.host.rootOwner.value;
    const key = owner === null ? firstContactKey.value : contactKey(owner);
    const provider = key === null ? undefined : props.providers.find((entry) => key.startsWith(`${entry.plugin}/`))?.provider;
    if (key !== null && provider?.chatty === true) onTree(key, {type: "chat.create"});
    else props.host.act({type: "session.create"});
}

function openContact(key: string): void {
    leaveList();
    stageAutoOpened = null;
    // 盖着委托单或记忆文件时点它就是要看聊天，已经开着那一场也一样。
    props.conversation.delegates?.hide();
    props.conversation.botFiles?.hide();
    void model.openContact(key);
    void revealAndFocus();
}

/** 名单里联系人下面那一层的动作：打开一场走同一条揭示通道，别的交给 `chat-trees.ts`。 */
function openChat(sessionId: string): void {
    leaveList();
    stageAutoOpened = null;
    props.conversation.delegates?.hide();
    props.conversation.botFiles?.hide();
    // 认出是哪一场之前聊天区还是上一场，那时给的焦点会跟着旧的输入框丢掉。
    void revealAndFocus(model.openChat(sessionId));
}
function onTree(key: string, action: MessagesTreeAction): void {
    props.trees.handle(key, action, {
        ...props.treesHost,
        openChat,
        chatRemoved: (contact, sessionId) => {
            if (selectedSession.value === sessionId) void model.openContact(contact);
        },
    });
}

// ─── 名单的加号（bots/view.md 输出 10） ─────────────────────────────────

/** 能添联系人的第一个提供者；没有时名单上没有加号。 */
const creator = computed(() => props.providers.find((entry) => entry.provider.creatable) ?? null);
const addOpen = ref(false);
const presets = shallowRef<MessagesAddBot["presets"]>({kind: "loading"});
const creating = ref<string | null>(null);
const addProblem = shallowRef<MessagesAddBot["problem"]>(null);
const addBot = computed((): MessagesAddBot | null => (creator.value === null ? null : {open: addOpen.value, presets: presets.value, creating: creating.value, problem: addProblem.value}));
/** 建好以后等联系人出现的时限：过了写“建好了，但还没出现在名单里”。 */
const APPEAR_WITHIN_MS = 10_000;
let presetReads = 0;

async function readPresets(): Promise<void> {
    const entry = creator.value;
    if (entry === null) return;
    const seq = ++presetReads;
    presets.value = {kind: "loading"};
    const result = await entry.provider.presets();
    if (seq !== presetReads) return;
    presets.value = result.ok ? {kind: "ready", items: result.items} : {kind: "failed", message: t("conversation.messages.addBotFailed", {code: result.code})};
}

function setAddOpen(open: boolean): void {
    // 建的过程中不收：建好之后要在这里接着打开它。
    if (!open && creating.value !== null) return;
    addOpen.value = open;
    addProblem.value = null;
    if (open) void readPresets();
}

/** 建一位：成功后等它出现在名单里，收起浮层并打开它；失败写在那一行下面。 */
async function createBot(presetId: string): Promise<void> {
    const entry = creator.value;
    if (entry === null || creating.value !== null) return;
    creating.value = presetId;
    addProblem.value = null;
    const created = await entry.provider.create(presetId);
    if (!created.ok) {
        creating.value = null;
        addProblem.value = {presetId, message: t("conversation.messages.addBotFailed", {code: created.code})};
        return;
    }
    const key = contactKey({plugin: entry.plugin, id: created.id});
    const appeared = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
            stop();
            resolve(false);
        }, APPEAR_WITHIN_MS);
        const stop = watch(sections, (current) => {
            if (!current.some((section) => section.contacts.some((contact) => contact.key === key))) return;
            clearTimeout(timer);
            queueMicrotask(() => stop());
            resolve(true);
        }, {immediate: true});
    });
    creating.value = null;
    if (!appeared) {
        addProblem.value = {presetId, message: t("conversation.messages.addBotLate")};
        return;
    }
    addOpen.value = false;
    openContact(key);
}

const focused = useWindowFocus();
model.watchSeen(() => props.context.visible.value && focused.value);

defineExpose({
    /** 把引用插进聊天区的输入框；聊天区被盖住（选 bot、主对话还在取）时输入框用不了，交回 false。 */
    composerReady: (): boolean => cover.value === null && conversationRef.value !== null,
    insertIntoComposer: (text: string): boolean => cover.value === null && (conversationRef.value?.insertIntoComposer(text) ?? false),
    /** 别的视图里打开、新建了对话（“会话”视图，conversation.md 输出 82）：走同一条揭示通道，揭示完、`settled` 落定后焦点交给输入框。 */
    revealAndFocus: (settled?: Promise<unknown>): void => void revealAndFocus(settled),
});
</script>

<template>
    <div class="h-full w-full" :style="ownHeadStyle" data-messages-host>
        <AgentMessages
            ref="messagesRef"
            v-model:bot-query="botQuery"
            :placement="placement"
            :expanded="expanded"
            :weak="weak"
            :sections="sections"
            :selected="selected"
            :selected-session="selectedSession"
            :add-bot="addBot"
            :now="props.list.now.value"
            @open-contact="openContact"
            @tree="onTree"
            @retry-contacts="model.retryContacts"
            @pin-contact="(key, pinned, settled) => void model.pinContact(key, pinned).finally(settled)"
            @show-list="() => void showList()"
            @add-bot-open="setAddOpen"
            @add-bot="(presetId: string) => void createBot(presetId)"
            @escape-search="focusComposer"
            @toggle-expanded="() => void requestRail(!expanded)"
        >
            <!-- 浮窗态启用 QQ 式双栏壳（236px 左名单 + 右聊天，窄于 640px 自动退回单栏抽屉），停靠态透明透传、切态不卸载 ConversationHost。 -->
            <BotFloatShell
                v-model:drawer-open="floatDrawerOpen"
                :active="ownHead"
                :sidebar-title="t('conversation.messages.floatSidebarTitle')"
                :open-roster-label="t('conversation.messages.openRoster')"
                :close-roster-label="t('conversation.messages.closeRoster')"
                :waiting-others="otherBotWaiting"
                @update:narrow="(v: boolean) => (floatNarrow = v)"
            >
                <template #sidebar>
                    <AgentMessagesList
                        ref="floatListRef"
                        v-model:bot-query="botQuery"
                        :sections="sections"
                        :selected-contact="currentContactKey"
                        :selected-session="selectedSession"
                        :now="props.list.now.value"
                        :add-bot="addBot"
                        @open-contact="openContact"
                        @add-bot-open="setAddOpen"
                        @add-bot="(presetId: string) => void createBot(presetId)"
                        @retry-contacts="model.retryContacts"
                        @escape-search="focusComposer"
                        @pin-contact="(key, pinned, settled) => void model.pinContact(key, pinned).finally(settled)"
                        @tree="onTree"
                    />
                </template>
                <div class="relative flex h-full min-h-0 w-full flex-col">
                    <!-- 盖着时下面的对话不可用并淡出：焦点与读屏只到盖层，透明盖层下露出外壳工具岛的面（ConversationHost 有两个根，`inert` 透传不下去，包一层）。 -->
                    <div class="messages-host__conversation flex h-full min-h-0 w-full flex-col" :class="{'messages-host__conversation--covered': cover !== null}" :inert="cover !== null">
                        <ConversationHost ref="conversationRef" v-bind="props.conversation" :head="head" :title-action="titleAction" :host-menu="hostMenu" no-new-session />
                        <Teleport v-if="headTitleSlot !== null" :to="headTitleSlot">
                            <span v-if="showNameplateWaiting" class="messages-host__waiting" aria-hidden="true" data-messages-waiting>{{ waitingTotal > 99 ? "99+" : waitingTotal }}</span>
                            <span class="messages-host__chevron i-lucide-chevron-down" :class="{'is-open': overlaid}" aria-hidden="true" />
                        </Teleport>
                        <Teleport v-if="headAfterSlot !== null" :to="headAfterSlot">
                            <BotQuickSwitch
                                class="messages-host__quick-switch"
                                :contacts="allContacts"
                                :current-key="currentContactKey"
                                :include-current="false"
                                :host-el="headAfterSlot"
                                :label="t('conversation.messages.quickSwitch')"
                                @select="openContact"
                                @update:limit="(limit: number) => (quickSwitchLimit = limit)"
                            />
                        </Teleport>
                        <Teleport v-if="headEndSlot !== null" :to="headEndSlot">
                            <IconButton class="messages-host__new" size="xs" icon-class="i-lucide-plus" :title="t('conversation.messages.newChat')" :aria-label="t('conversation.messages.newChat')" data-messages-new-chat :data-messages-frame-in-menu="hostMenu === null ? undefined : ''" @click="newChat" />
                        </Teleport>
                    </div>
                    <Transition name="contact-cover-fade">
                        <ContactCover v-if="cover !== null" :cover="cover" :window-drag="ownHead" :connect-panel="props.modelConnect.panelAt(props.connectPosition)" @connect="props.modelConnect.open(props.connectPosition)" @leave-connect="props.modelConnect.leave()" @retry="(key: string) => void model.retry(key)" @show-bots="() => void showList()" />
                    </Transition>
                </div>
            </BotFloatShell>
        </AgentMessages>
    </div>
</template>

<style scoped>
/* 高频 Bot 小头像紧挨当前名牌排在分隔线与分区切换之前。 */
.messages-host__quick-switch {
    order: -2;
    padding-inline-end: 2px;
}

/* 新建对话排在溢出“⋯”之前，确保“⋯”始终锚在最右端。 */
.messages-host__new {
    order: -1;
}

.messages-host__waiting {
    order: 10;
    flex-shrink: 0;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 10px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: center;
}

.messages-host__chevron {
    order: 11;
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.messages-host__chevron.is-open {
    transform: rotate(180deg);
}

.messages-host__conversation {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.messages-host__conversation--covered {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}
</style>

<!-- 面板头是工作台画的，下面几条只在它装着消息视图的头时生效。 -->
<style>
/*
 * 浮出窗口、最大化已经在“⋯”里（`hostMenu`），面板头随鼠标出现的同两个按钮不再画，免得指针一到就盖住分区切换。
 * 最大化着时的“还原”是按下态，仍留在头上：它是这块面板此刻状态的唯一指示（docs/specs/workbench/views.md 输出 10）。
 */
[data-panel-head]:has([data-messages-frame-in-menu]) [data-hover-actions="frame"]:not(:has([aria-pressed="true"])) {
    display: none;
}

/*
 * 三段：左边是谁（名牌与快切），右边是看什么（分区），再一道细线隔开新建与“⋯”。分区推到右边，左边名字长短变化时它不动。
 * 细线原本画在名牌之后，这里挪到分区之后。
 */
[data-panel-head]:has([data-messages-new-chat]) [data-panel-head-after] {
    flex: 1 1 auto;
    min-width: 0;
}

[data-panel-head]:has([data-messages-new-chat]) [data-delegates-switch] {
    margin-left: auto;
}

[data-panel-head]:has([data-messages-new-chat]) .acv-head__sep {
    order: 1;
    height: 14px;
}

/* 名牌头像与快切头像同一档圆角。 */
[data-panel-head]:has([data-bot-quick-switch]) [data-header-avatar] {
    border-radius: 6px;
}
</style>
