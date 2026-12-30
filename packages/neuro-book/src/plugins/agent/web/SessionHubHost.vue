<script setup lang="ts">
/**
 * “会话”视图（docs/specs/agent/conversation.md 输出 82）：会话枢纽里放两份名单，上面全部 Bot 与它们名下的聊天、下面不归 Bot 的会话，互不重复
 * （归 Bot 的，服务端列普通会话时就没有给）。打开哪一场都落在消息视图里：这里只改消息视图宿主（`host`）的选择，揭示与焦点交给插件。
 */
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";
import type {ShallowRef} from "vue";

import {AgentMessagesList, AgentSessionHub} from "@notnotype/nb-agent-ui/vue";
import type {AgentHostView, MessagesTreeAction} from "@notnotype/nb-agent-ui";

import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

import {useAddBot} from "./add-bot";
import type {ChatTrees, ChatTreesHost} from "./chat-trees";
import type {ContactOpener} from "./contact-opener";
import type {HubState} from "./hub-state";
import {createMessagesModel} from "./messages-model";
import type {OwnerProvider} from "./owner-providers";
import {pinFailedText} from "./pin-failure";
import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";
import SessionPanelHost from "./SessionPanelHost.vue";
import {useAgentPageText} from "./text";

const props = defineProps<{
    context: ViewContext;
    host: SessionHost;
    opener: ContactOpener;
    list: SessionListStore;
    state: HubState;
    pickProfile: () => Promise<string | null | undefined>;
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    externalUnread: (sessionId: string) => boolean;
    hostOf: (sessionId: string | null) => AgentHostView;
    statusOf: (sessionId: string | null) => {readonly kind: "waiting" | "running"; readonly text: string} | null;
    trees: ChatTrees;
    treesHost: Pick<ChatTreesHost, "showWork" | "stopWork" | "openFile">;
    /** 要标出来的那一件（“在会话里看”）；点了别的或离开视图时这里写回 null。 */
    highlight: ShallowRef<{readonly contact: string; readonly sessionId: string; readonly workId: string} | null>;
    /** 命令“搜索会话”每来一次加一：视图挂着或挂上时打开搜索框。 */
    searchRequest: ShallowRef<number>;
    /** 要打开一场 Bot 的聊天了：盖着聊天的委托单与记忆文件先让开。 */
    opening: () => void;
    /** 选好了：把消息视图带到前面、焦点给输入框。`settled` 是还要等它落定的；`created` 是新建之前开着的会话。 */
    opened: (created: {readonly from: string | null} | null, settled?: Promise<unknown>) => void;
    notify: (message: string) => void;
}>();

const t = useAgentPageText();
const SURFACE = "session-hub";
const {scope, query, botsOpen, plainOpen} = props.state;

const head = viewHeadOf(props.context);
if (head !== null) {
    head.claim.value = true;
    head.titlePopup.value = null;
}
const headTargets = computed(() => {
    const slots = head?.slots.value ?? null;
    return slots?.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});

/** 一个搜索框搜两份名单。离开时清掉：下次进来不会莫名少了几行。 */
watch(query, (next) => {
    props.trees.setSearchQuery(next, SURFACE);
    props.list.query.value = next;
}, {immediate: true, flush: "sync"});
const focus = computed(() => (scope.value.kind === "bot" ? scope.value.key : null));
watch(focus, (key) => props.trees.setFocus(key, SURFACE), {immediate: true, flush: "sync"});
onBeforeUnmount(() => {
    query.value = "";
    props.trees.setFocus(null, SURFACE);
});

const model = createMessagesModel({
    host: props.host,
    opener: props.opener,
    providers: () => props.providers,
    selectSession: (id) => props.host.act({type: "session.select", sessionId: id}),
    statusOf: (sessionId) => props.statusOf(sessionId),
    externalUnread: (sessionId) => props.externalUnread(sessionId),
    hostOf: (sessionId) => props.hostOf(sessionId),
    treeOf: (plugin, provider, contact) => props.trees.treeOf(plugin, provider, contact, SURFACE),
    texts: {contactsFailed: (code) => t("conversation.messages.contactsFailed", {code}), pinFailed: (pinned, code) => pinFailedText(pinned, code, t)},
    notify: (message) => props.notify(message),
});
const {sections, selected, selectedSession} = model;
const contacts = computed(() => sections.value.flatMap((section) => section.contacts));
const selectedContact = computed(() => (selected.value?.kind === "contact" ? selected.value.key : null));
const plain = computed(() => ({
    waiting: props.list.items.value.some((item) => item.status === "waiting" || item.childWaiting === true),
    unread: props.list.items.value.some((item) => item.unread === true),
}));

function openWith(open: () => Promise<unknown>): void {
    props.highlight.value = null;
    props.opening();
    props.opened(null, open());
}
const openContact = (key: string): void => openWith(() => model.openContact(key));

function onTree(key: string, action: MessagesTreeAction): void {
    if (action.type === "work.show") props.highlight.value = null;
    props.trees.handle(key, action, {
        ...props.treesHost,
        surface: SURFACE,
        openChat: (sessionId) => openWith(() => model.openChat(sessionId)),
        chatRemoved: (contact, sessionId) => {
            if (selectedSession.value === sessionId) void model.openContact(contact);
        },
    });
}

const addBot = useAddBot({providers: () => props.providers, sections, openContact, t});
/** 添 Bot 的浮层挂在 Bot 那一段的加号上：先让那一段露出来。 */
function startAddBot(): void {
    scope.value = {kind: "all"};
    botsOpen.value = true;
    // 菜单这时还在退场，会把浮层刚拿到的焦点收走、连带关掉它：等它收完。
    setTimeout(() => addBot.setOpen(true), 0);
}

const hub = ref<InstanceType<typeof AgentSessionHub> | null>(null);
const panel = ref<InstanceType<typeof SessionPanelHost> | null>(null);
/** 窄轨的“新会话”：名单这时可能没画着（只看一位 Bot），先换到看得见它的地方。 */
async function newSession(): Promise<void> {
    if (panel.value === null) {
        scope.value = {kind: "all"};
        await nextTick();
    }
    await panel.value?.create();
}
let handled = 0;
watch([() => props.searchRequest.value, hub] as const, ([request, mounted]) => {
    if (request === handled || mounted === null) return;
    handled = request;
    mounted.openSearch();
}, {immediate: true, flush: "post"});

// 要标出的那一行藏在折叠里：回到全部、清掉搜索词，把 Bot 与那一场聊天都展开。行滚进可见处由名单自己做。
watch(() => props.highlight.value, (wanted) => {
    if (wanted === null) return;
    query.value = "";
    scope.value = {kind: "all"};
    botsOpen.value = true;
    onTree(wanted.contact, {type: "tree.toggle", open: true});
    onTree(wanted.contact, {type: "chat.toggle", sessionId: wanted.sessionId, open: true});
}, {immediate: true});
watch(() => props.context.visible.value, (shown) => {
    if (!shown) props.highlight.value = null;
});
</script>

<template>
    <div class="h-full w-full" data-session-groups>
        <AgentSessionHub
            ref="hub"
            v-model:scope="scope"
            v-model:query="query"
            :contacts="contacts"
            :plain="plain"
            :head="headTargets"
            :can-add-bot="addBot.state.value !== null"
            @new-session="newSession"
            @new-chat="onTree($event, {type: 'chat.create'})"
            @add-bot="startAddBot"
        >
            <template #default="{scope: shown, tools}">
                <div v-if="shown.kind !== 'plain'" data-bot-sessions>
                    <AgentMessagesList
                        v-model:section-open="botsOpen"
                        embedded
                        :bot-query="query"
                        :focus="focus"
                        :tools-target="tools"
                        :sections="sections"
                        :selected-contact="selectedContact"
                        :selected-session="selectedSession"
                        :now="props.list.now.value"
                        :add-bot="addBot.state.value"
                        :highlight-work="props.highlight.value"
                        @open-contact="openContact"
                        @add-bot-open="addBot.setOpen"
                        @add-bot="(presetId: string) => void addBot.create(presetId)"
                        @retry-contacts="model.retryContacts"
                        @pin-contact="(key, pinned, settled) => void model.pinContact(key, pinned).finally(settled)"
                        @tree="onTree"
                    />
                </div>
                <SessionPanelHost
                    v-if="shown.kind !== 'bot'"
                    ref="panel"
                    v-model:section-open="plainOpen"
                    embedded
                    :solo="shown.kind === 'plain'"
                    :tools-target="tools"
                    :store="props.list"
                    :host="props.host"
                    :pick-profile="props.pickProfile"
                    @opened="(created) => props.opened(created)"
                />
            </template>
        </AgentSessionHub>
    </div>
</template>
