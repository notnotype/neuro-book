<script setup lang="ts">
/**
 * 把会话面板接到数据（`session-list.ts`）与这个位置的宿主；下拉和左栏视图放的都是它，面板动作（选 Profile、刷新）只写在这里，改名与删除经 `SessionManage`。
 */
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import {AgentSessionPanel} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewAction} from "@notnotype/nb-agent-ui";

import SessionManage from "./components/SessionManage.vue";
import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";

const props = defineProps<{
    store: SessionListStore;
    host: SessionHost;
    /** 新建：Profile 多于一个时先让用户选；null 是取消，undefined 是用缺省。 */
    pickProfile: () => Promise<string | null | undefined>;
    /** 嵌在会话枢纽里（AgentSessionPanel.md）。 */
    embedded?: boolean;
    solo?: boolean;
    toolsTarget?: HTMLElement | null;
}>();
const sectionOpen = defineModel<boolean>("sectionOpen", {default: true});

/**
 * 切到了一个会话（选中或新建）：下拉要关，“会话”视图要把对话带到前面。新建时带上新建之前开着的会话 id：宿主据此等聊天区换成新会话
 * 再给焦点（换之前给的焦点会跟着旧的输入框丢掉）；选中时是 null。
 */
const emit = defineEmits<{opened: [created: {readonly from: string | null} | null]}>();

const scope = computed(() => (props.store.canScope ? {value: props.store.scope.value} : null));
const panel = ref<{$el: unknown} | null>(null);

const manageRef = ref<InstanceType<typeof SessionManage> | null>(null);
/** 枢纽窄轨上的“新会话”与名单自己的新建是同一条路。 */
defineExpose({create: () => onAction({type: "session.create"})});
const describe = (id: string) => {
    const item = props.store.items.value.find((entry) => entry.id === id);
    return item === undefined ? null : {title: item.title, source: item.iconTitle ?? ""};
};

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
    if (manageRef.value?.handle(action) === true) return;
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
        v-model:section-open="sectionOpen"
        :embedded="props.embedded"
        :solo="props.solo"
        :tools-target="props.toolsTarget ?? null"
        @update:expanded="props.store.expanded.value = $event"
        @action="onAction"
        @update:query="props.store.query.value = $event"
        @update:scope="props.store.setScope($event)"
        @update:show-archived="props.store.setShowArchived($event)"
        @toggle-profile="props.store.toggleProfile($event)"
    />
    <SessionManage ref="manageRef" :host="props.host" :row-of="rowOf" :describe="describe" :renamed="props.store.refresh" />
</template>
