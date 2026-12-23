<script setup lang="ts">
/**
 * “Codex”视图（同名 `.md`，docs/specs/agent/external-sessions.md）：现成的对话视图接上外部对话的数据。状态都在插件级的 `external-chats.ts`
 * 里，这里只接视图的位置：标题区、看不看得见、列表的下拉。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {AgentConversationView} from "@notnotype/nb-agent-ui/vue";
import type {AgentConversationServices, AgentViewAction, AgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";

import {CODEX_ICON, CODEX_NAME} from "./external-chats";
import type {ExternalChats} from "./external-chats";
import ExternalChatsPanel from "./ExternalChatsPanel.vue";

const props = defineProps<{
    context: ViewContext;
    chats: ExternalChats;
    registry: AgentViewRegistry;
    renderers: AgentViewRenderers;
    services: AgentConversationServices;
}>();

const view = ref<InstanceType<typeof AgentConversationView> | null>(null);

const head = viewHeadOf(props.context);
const headTargets = computed(() => {
    const slots = head?.slots.value ?? null;
    if (slots === null) return null;
    const {start, title, end, handle} = slots;
    return start instanceof HTMLElement && title instanceof HTMLElement && end instanceof HTMLElement && handle instanceof HTMLElement ? {start, title, end, anchor: handle} : null;
});
const listOpen = ref(false);
watch(listOpen, (open) => {
    if (head !== null) head.titlePopup.value = {expanded: open};
}, {immediate: true});

const pageVisible = ref(document.visibilityState === "visible");
const onVisibility = (): void => {
    pageVisible.value = document.visibilityState === "visible";
};
watch([() => props.context.visible.value, pageVisible] as const, ([drawn, watched]) => props.chats.setVisible({drawn, watched}), {immediate: true});

let stopTitlePress: (() => void) | null = null;
onMounted(() => {
    document.addEventListener("visibilitychange", onVisibility);
    stopTitlePress = head?.onTitlePress(() => {
        listOpen.value = !listOpen.value;
    }) ?? null;
});
onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    stopTitlePress?.();
    if (head !== null) head.titlePopup.value = null;
    props.chats.setVisible({drawn: false, watched: false});
});

function onAction(action: AgentViewAction): void {
    props.chats.act(action);
    // 新对话接着就要写字。
    if (action.type === "session.create") void nextTick(() => view.value?.focusComposer());
}
</script>

<template>
    <AgentConversationView
        ref="view"
        class="h-full w-full"
        data-external-chats
        :ctx="props.chats.ctx.value"
        :services="props.services"
        :registry="props.registry"
        :renderers="props.renderers"
        :welcome="props.chats.welcome.value"
        :draft-profile="{name: CODEX_NAME, icon: CODEX_ICON}"
        :head-targets="headTargets"
        :sessions-open="listOpen"
        new-session
        status-bar
        @update:sessions-open="(open: boolean) => (listOpen = open)"
        @action="onAction"
    >
        <template #sessions="{close}">
            <ExternalChatsPanel :chats="props.chats" @opened="close()" />
        </template>
    </AgentConversationView>
</template>
