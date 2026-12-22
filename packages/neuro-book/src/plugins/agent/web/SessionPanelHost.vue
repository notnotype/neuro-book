<script setup lang="ts">
/**
 * 把会话面板接到数据（`session-list.ts`）与这个位置的宿主；下拉和左栏视图放的都是它，面板动作（选 Profile、改名小窗、刷新）只写在这里。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from "vue";

import {AgentSessionPanel} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewAction} from "@notnotype/nb-agent-ui";
import {Button, Input, Popover} from "@notnotype/nb-ui/components";

import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";

const props = defineProps<{
    store: SessionListStore;
    host: SessionHost;
    /** 新建：Profile 多于一个时先让用户选；null 是取消，undefined 是用缺省。 */
    pickProfile: () => Promise<string | null | undefined>;
    labels: {readonly renameTitle: string; readonly rename: string; readonly cancel: string};
    /** 列表上面的小标题（“会话”视图写“自己开的”）。 */
    listTitle?: string | null;
}>();
defineSlots<{lead?: () => unknown}>();

/**
 * 切到了一个会话（选中或新建）：下拉要关，“会话”视图要把对话带到前面。新建时带上新建之前开着的会话 id：宿主据此等聊天区换成新会话
 * 再给焦点（换之前给的焦点会跟着旧的输入框丢掉）；选中时是 null。
 */
const emit = defineEmits<{opened: [created: {readonly from: string | null} | null]}>();

const scope = computed(() => (props.store.canScope ? {value: props.store.scope.value} : null));
const renaming = ref<{sessionId: string; title: string} | null>(null);
const renameOpen = ref(false);
/** 改名小浮层贴在被改名的那一行上；打开时定下，浮层开着时列表重画也不换。 */
const renameAnchor = ref<HTMLElement | null>(null);
const panel = ref<{$el: unknown} | null>(null);

/** 找被改名的那一行（打开会话的按钮带 `data-session`，见 AgentSessionPanel.md）；找不到（行已不在列表里）就贴在整个面板上。 */
function rowOf(sessionId: string): HTMLElement | null {
    const root = panel.value?.$el;
    if (!(root instanceof HTMLElement)) return null;
    return [...root.querySelectorAll<HTMLElement>("[data-session]")].find((row) => row.dataset.session === sessionId) ?? root;
}

let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
    void props.store.refresh();
    // 进来之后别处新建、改名的不走这里：看着的时候隔一会儿重取一次。
    timer = setInterval(() => void props.store.refresh(), 15_000);
});
onBeforeUnmount(() => {
    if (timer !== null) clearInterval(timer);
});

async function onAction(action: AgentViewAction): Promise<void> {
    if (action.type === "session.rename") {
        renaming.value = {sessionId: action.sessionId, title: action.title};
        renameAnchor.value = rowOf(action.sessionId);
        renameOpen.value = renameAnchor.value !== null;
        return;
    }
    if (action.type === "session.create" && action.profileKey === undefined) {
        const profile = await props.pickProfile();
        if (profile === null) return;
        const from = props.host.sessionId.value;
        props.host.act(profile === undefined ? action : {...action, profileKey: profile});
        emit("opened", {from});
        return;
    }
    const from = props.host.sessionId.value;
    props.host.act(action);
    if (action.type === "session.select") emit("opened", null);
    else if (action.type === "session.create") emit("opened", {from});
    else if (action.type === "session.archive" || action.type === "session.restore") void props.store.refresh();
}

async function confirmRename(): Promise<void> {
    const current = renaming.value;
    renameOpen.value = false;
    if (current === null || current.title.trim() === "") return;
    props.host.act({type: "session.rename", sessionId: current.sessionId, title: current.title.trim()});
    await props.store.refresh();
    // 改名算一次活动，列表按最近活动重排：这一行被挪走时焦点掉到 body，还给它（浮层还开着、焦点还在浮层里时不动）。
    await nextTick();
    const active = document.activeElement;
    if (active === null || active === document.body) rowOf(current.sessionId)?.focus({preventScroll: true});
}
</script>

<template>
    <AgentSessionPanel
        ref="panel"
        :items="props.store.items.value"
        :selected-id="props.host.sessionId.value"
        :now="props.store.now.value"
        :query="props.store.query.value"
        :scope="scope"
        :profiles="props.store.profiles.value"
        :show-archived="props.store.showArchived.value"
        :loading="props.store.loading.value"
        :error="props.store.error.value"
        :expanded="props.store.expanded.value"
        :list-title="props.listTitle ?? null"
        @update:expanded="props.store.expanded.value = $event"
        @action="onAction"
        @update:query="props.store.query.value = $event"
        @update:scope="props.store.setScope($event)"
        @update:show-archived="props.store.setShowArchived($event)"
        @toggle-profile="props.store.toggleProfile($event)"
    >
        <template v-if="$slots.lead" #lead>
            <slot name="lead" />
        </template>
    </AgentSessionPanel>
    <Popover v-model:open="renameOpen" :anchor="renameAnchor" side="bottom" align="start" :label="props.labels.renameTitle" content-class="w-72">
        <div v-if="renaming !== null" class="flex flex-col gap-2" data-session-rename>
            <Input v-model="renaming.title" size="sm" :aria-label="props.labels.renameTitle" data-session-rename-input @keydown.enter="confirmRename" />
            <div class="flex items-center justify-end gap-1.5">
                <Button size="sm" variant="subtle" @click="renameOpen = false">{{ props.labels.cancel }}</Button>
                <Button size="sm" variant="primary" data-session-rename-confirm @click="confirmRename">{{ props.labels.rename }}</Button>
            </div>
        </div>
    </Popover>
</template>
