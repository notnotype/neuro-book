<script setup lang="ts">
/**
 * “外部 Agent”视图（同名 `.md`，docs/specs/agent/external-sessions.md）：现成的对话视图接上外部对话的数据，支持在 Codex 与 Antigravity
 * 之间切换新对话引擎。状态都在插件级的 `external-chats.ts` 里，这里只接视图的位置：标题区、看不看得见、列表的下拉。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {AgentConversationView} from "@notnotype/nb-agent-ui/vue";
import type {AgentConversationServices, AgentViewAction, AgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";
import {SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlValue} from "@notnotype/nb-ui/components";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";

import {externalRuntimes} from "../shared/external-chats";
import {EXTERNAL_RUNTIME_META} from "./external-chats";
import type {ExternalChats} from "./external-chats";
import ExternalChatsPanel from "./ExternalChatsPanel.vue";
import {useAgentPageText} from "./text";

const props = defineProps<{
    context: ViewContext;
    chats: ExternalChats;
    registry: AgentViewRegistry;
    renderers: AgentViewRenderers;
    services: AgentConversationServices;
}>();

const t = useAgentPageText();
const view = ref<InstanceType<typeof AgentConversationView> | null>(null);

const runtimeOptions = externalRuntimes.map((value) => ({
    value,
    label: EXTERNAL_RUNTIME_META[value].name,
    iconClass: EXTERNAL_RUNTIME_META[value].icon,
}));
const draftProfile = computed(() => {
    const meta = EXTERNAL_RUNTIME_META[props.chats.activeRuntime.value];
    return {name: meta.name, icon: meta.icon};
});

const head = viewHeadOf(props.context);
const headTargets = computed(() => {
    const slots = head?.slots.value ?? null;
    if (slots === null) return null;
    const {start, title, afterTitle, end, handle} = slots;
    return start instanceof HTMLElement && title instanceof HTMLElement && end instanceof HTMLElement && handle instanceof HTMLElement
        ? {start, title, ...(afterTitle instanceof HTMLElement ? {afterTitle} : {}), end, anchor: handle}
        : null;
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

function onSelectRuntime(value: SegmentedControlValue): void {
    if (value !== "codex" && value !== "antigravity") return;
    props.chats.selectRuntime(value);
    void nextTick(() => view.value?.focusComposer());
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
        :draft-profile="draftProfile"
        head-align="start"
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
        <template #composer-top>
            <div v-if="props.chats.selected.value === null" class="external-chats-runtime">
                <SegmentedControl
                    size="sm"
                    full-width
                    :model-value="props.chats.draftRuntime.value"
                    :options="runtimeOptions"
                    :aria-label="t('externalChats.runtimeSwitch')"
                    data-external-runtime-switch
                    @update:model-value="onSelectRuntime"
                />
            </div>
        </template>
    </AgentConversationView>
</template>

<style scoped>
.external-chats-runtime {
    flex-shrink: 0;
    padding: 4px 12px 0;
}
</style>
