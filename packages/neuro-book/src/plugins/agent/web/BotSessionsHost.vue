<script setup lang="ts">
/**
 * “Bot 对话”视图（docs/specs/agent/conversation.md 输出 82）：全部 Bot、它们名下的聊天与派出去的活，和消息视图的名单是同一个组件、同一份数据。
 * 打开哪一场都落在消息视图里：这里只改消息视图宿主（`host`）的选择，揭示与焦点交给插件（`opened`）。
 */
import {computed, onBeforeUnmount, ref, watch} from "vue";
import type {ShallowRef} from "vue";

import {AgentMessagesList} from "@notnotype/nb-agent-ui/vue";
import type {AgentHostView, MessagesTreeAction} from "@notnotype/nb-agent-ui";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

import {useAddBot} from "./add-bot";
import type {ChatTrees, ChatTreesHost} from "./chat-trees";
import type {ContactOpener} from "./contact-opener";
import {createMessagesModel} from "./messages-model";
import type {OwnerProvider} from "./owner-providers";
import {pinFailedText} from "./pin-failure";
import {listToolsTarget} from "./list-tools-target";
import type {SessionHost} from "./session-host";
import {useAgentPageText} from "./text";

const props = defineProps<{
    context: ViewContext;
    host: SessionHost;
    opener: ContactOpener;
    now: number;
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    externalUnread: (sessionId: string) => boolean;
    hostOf: (sessionId: string | null) => AgentHostView;
    statusOf: (sessionId: string | null) => {readonly kind: "waiting" | "running"; readonly text: string} | null;
    trees: ChatTrees;
    treesHost: Pick<ChatTreesHost, "showWork" | "stopWork" | "openFile">;
    /** 要标出来的那一件（“在会话里看”）；点了别的或离开视图时这里写回 null。 */
    highlight: ShallowRef<{readonly contact: string; readonly sessionId: string; readonly workId: string} | null>;
    /** 要打开一场了：盖着聊天的委托单与记忆文件先让开。 */
    opening: () => void;
    /** 选好了：把消息视图带到前面，`settled` 落定后焦点给输入框。 */
    opened: (settled: Promise<unknown>) => void;
    notify: (message: string) => void;
}>();

const t = useAgentPageText();
const SURFACE = "bot-sessions";

const toolsTarget = listToolsTarget(props.context);

const query = ref("");
watch(query, (next) => props.trees.setSearchQuery(next, SURFACE), {immediate: true, flush: "sync"});
onBeforeUnmount(() => props.trees.setSearchQuery("", SURFACE));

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
const selectedContact = computed(() => (selected.value?.kind === "contact" ? selected.value.key : null));

function openWith(open: () => Promise<unknown>): void {
    props.highlight.value = null;
    props.opening();
    props.opened(open());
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

// 要标出的那一行藏在两层折叠里：清掉搜索词，把 Bot 与那一场聊天都展开。行滚进可见处由名单自己做。
watch(() => props.highlight.value, (wanted) => {
    if (wanted === null) return;
    query.value = "";
    onTree(wanted.contact, {type: "tree.toggle", open: true});
    onTree(wanted.contact, {type: "chat.toggle", sessionId: wanted.sessionId, open: true});
}, {immediate: true});
watch(() => props.context.visible.value, (shown) => {
    if (!shown) props.highlight.value = null;
});
</script>

<template>
    <div class="h-full w-full" data-bot-sessions>
        <AgentMessagesList
            v-model:bot-query="query"
            :tools-target="toolsTarget"
            :sections="sections"
            :selected-contact="selectedContact"
            :selected-session="selectedSession"
            :now="props.now"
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
</template>
