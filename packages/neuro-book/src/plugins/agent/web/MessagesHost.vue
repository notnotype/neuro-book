<script setup lang="ts">
/**
 * “消息”视图（docs/specs/agent/conversation.md 输出 1–3、53、57，docs/specs/bots/view.md）：nb-agent-ui 的 `AgentMessages` 外框，聊天区是右栏
 * 这个位置的对话（`ConversationHost`），视图段借给右轨（docs/specs/workbench/views.md 输出 21，常驻）：收着是 bot 头像，展开是各归属插件的
 * 联系人名单，顶行有搜索与加号（bots/view.md 输出 10）。会话面板在单独的“会话”视图（conversation.md 输出 82）。
 *
 * 视图段在哪、展开没有由工作台给（`viewRailOf`）：停靠时送进右轨的 `main`、`foot`，浮成只有它一个标签的窗时画在窗的右边缘，别的时候不画。
 * 展开只经 `request` 向工作台要：要过预算，窗口太窄时不展开。停靠时对话的头总是接管面板头的标题区（输出 44），左列不画“新建”（挪进了视图段），
 * 按标题不开列表；浮成窗时自绘整个头（`VIEW_OWN_HEAD`，见 `plugin.ts`），工作台此刻不看 `claim`。
 *
 * 点联系人到聊天出现之间（没有模型、正在取主对话、取不到、联系人不能用），以及按会话 id 进的主对话的 bot 已删除（“找不到这个 bot”，
 * 带“全部 bot”）时在聊天区上面盖一层（`ContactCover`），选择由插件交进来的联系人打开流程（`opener`）持有；盖层与聊天区是兄弟元素，宿主的对话不卸载，盖着时设 `inert`，焦点与读屏只到盖层。
 */
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {ShallowRef} from "vue";

import type {MessagesAddBot, MessagesTreeAction} from "@notnotype/nb-agent-ui";

import {IconButton} from "@notnotype/nb-ui/components";
import {AgentMessages} from "@notnotype/nb-agent-ui/vue";
import type {MessagesSegmentPlacement} from "@notnotype/nb-agent-ui/vue";

import {viewHeadOf, viewRailOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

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
import type {ModelConnect} from "./model-gate";

const props = defineProps<{
    context: ViewContext;
    /** 交给 `ConversationHost` 的全部属性（不含 `head` 与 `titleAction`，这里给）。 */
    conversation: Omit<InstanceType<typeof ConversationHost>["$props"], "head" | "titleAction">;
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
 * 自绘头时给 nb-agent-ui 的头高与右端让位（工作台把盖在右端的按钮宽度写在内容上）；视图段画在窗的右边缘时顶上让出头那一格，给“回到停靠”
 * （ui/workbench-layout.md 输出 51）。
 */
const ownHeadStyle = computed(() => {
    if (!ownHead.value) return undefined;
    // 视图段画在窗的右边缘时“回到停靠”在它的顶格里（输出 51），聊天头右端不用再给框架按钮让位。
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
/** 工作台给的位置换成 nb-agent-ui 的：浮动窗是右边缘，侧轨的两个位置原样交过去（两边都写成 `object`，外框按元素收下）。 */
const placement = computed((): MessagesSegmentPlacement => {
    const current = rail?.placement.value ?? {kind: "none" as const};
    return current.kind === "window" ? {kind: "edge", width: current.width, tooNarrow: current.tooNarrow} : current;
});
const expanded = computed(() => rail?.expanded.value === true);
/** 停靠着、区域隐藏或拖到零（视图此刻不可见）：“当前”退成弱描边。 */
const weak = computed(() => placement.value.kind === "rail" && !props.context.visible.value);
/** 名单的搜索词：视图段收起时列表拿掉，留在这里；同步给 `chat-trees` 让搜索框同时搜聊天标题。 */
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
// 场景把消息视图升格成主舞台（Agent 景），或 IDE 右栏没有常驻侧轨且已接入模型：没有打开会话时自动直达第一位主 Bot。
const isStage = computed(() => props.context.stage?.value === true);
const hasFixedRail = computed(() => placement.value.kind === "edge" || (placement.value.kind === "rail" && placement.value.overlay !== true));
const popupRoster = computed(() => !ownHead.value && !hasFixedRail.value);
const autoOpenFirst = computed(() => isStage.value || (popupRoster.value && props.hasModel === true));
let stageAutoOpened: string | null = null;
const firstContactKey = computed(() => sections.value.flatMap((section) => section.contacts)[0]?.key ?? null);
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
const LYRA = "nbook.bots/lyra";
const doorOf = (contact: {readonly key: string; readonly name: string; readonly avatar?: string} | undefined): ContactCoverState => ({kind: "no-model", name: contact?.name ?? "", avatar: contact === undefined || contact.key === LYRA ? null : contact.avatar ?? null});
const cover = computed((): ContactCoverState | null => {
    const contacts = sections.value.flatMap((section) => section.contacts);
    // 点了联系人才发现没有模型：第一屏写这个联系人。
    if (pending.value?.step === "no-model") {
        const key = pending.value.key;
        return doorOf(contacts.find((contact) => contact.key === key) ?? {key, name: pending.value.name});
    }
    // 从提示卡打开的接上模型面板盖在开着的会话上，返回就回到会话（conversation.md 输出 79）。
    if (props.modelConnect.panelAt(props.connectPosition) !== null && pending.value === null) return doorOf(contacts[0]);
    // 还没有模型、没有打开的会话、也没有在途的联系人：第一屏先于“选一个 bot”（conversation.md 输出 79）。名字取第一位联系人。
    if (props.hasModel === false && props.host.sessionId.value === null && pending.value === null) return doorOf(contacts[0]);
    if (pickBot.value) return {kind: "pick-bot"};
    return pending.value === null ? null : {kind: "pending", pending: pending.value};
});

const messagesRef = ref<InstanceType<typeof AgentMessages> | null>(null);
const conversationRef = ref<InstanceType<typeof ConversationHost> | null>(null);
const focusComposer = (): void => {
    void nextTick(() => conversationRef.value?.focusComposer());
};

/** “+N”与盖层上的“全部 bot”：请求展开，展开好了聚焦名单（输出 57 的“展开”）。窗口太窄时工作台不展开、按钮上给“窗口太窄”。 */
async function showList(): Promise<void> {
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
}

/** 名单收在浮层里时（IDE 单视图与多视图两层态）：标题按钮末尾补下拉箭头与待处理提醒数，右端补一枚“新开一场对话”。 */
const headTitleSlot = computed((): HTMLElement | null => {
    const slots = head?.slots.value ?? null;
    return popupRoster.value && slots?.title instanceof HTMLElement ? slots.title : null;
});
const headEndSlot = computed((): HTMLElement | null => {
    const slots = head?.slots.value ?? null;
    return popupRoster.value && slots?.end instanceof HTMLElement ? slots.end : null;
});
const waitingTotal = computed(() => sections.value.reduce((sum, section) => sum + section.contacts.reduce((inner, contact) => inner + (contact.chats?.waiting ?? (contact.activity === "waiting" ? 1 : 0)), 0), 0));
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
            <div class="relative flex h-full min-h-0 w-full flex-col">
                <!-- 盖着时下面的对话不可用并淡出：焦点与读屏只到盖层，透明盖层下露出外壳工具岛的面（ConversationHost 有两个根，`inert` 透传不下去，包一层）。 -->
                <div class="messages-host__conversation flex h-full min-h-0 w-full flex-col" :class="{'messages-host__conversation--covered': cover !== null}" :inert="cover !== null">
                    <ConversationHost ref="conversationRef" v-bind="props.conversation" :head="head" :title-action="titleAction" no-new-session />
                    <Teleport v-if="headTitleSlot !== null" :to="headTitleSlot">
                        <span v-if="waitingTotal > 0" class="messages-host__waiting" aria-hidden="true" data-messages-waiting>{{ waitingTotal > 99 ? "99+" : waitingTotal }}</span>
                        <span class="messages-host__chevron i-lucide-chevron-down" :class="{'is-open': overlaid}" aria-hidden="true" />
                    </Teleport>
                    <Teleport v-if="headEndSlot !== null" :to="headEndSlot">
                        <IconButton class="messages-host__new" size="xs" icon-class="i-lucide-plus" :title="t('conversation.messages.newChat')" :aria-label="t('conversation.messages.newChat')" data-messages-new-chat @click="newChat" />
                    </Teleport>
                </div>
                <Transition name="contact-cover-fade">
                    <ContactCover v-if="cover !== null" :cover="cover" :window-drag="ownHead" :connect-panel="props.modelConnect.panelAt(props.connectPosition)" @connect="props.modelConnect.open(props.connectPosition)" @leave-connect="props.modelConnect.leave()" @retry="(key: string) => void model.retry(key)" @show-bots="() => void showList()" />
                </Transition>
            </div>
        </AgentMessages>
    </div>
</template>

<style scoped>
/* 几个组件往同一处送：这一枚排在“⋯”之前或最右。 */
.messages-host__new {
    order: 9;
}

.messages-host__waiting {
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
