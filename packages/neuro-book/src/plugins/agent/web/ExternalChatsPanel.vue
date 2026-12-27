<script setup lang="ts">
/** 外部对话的列表（同名 `.md`）：会话面板加上按外部引擎过滤、改名的小浮层与删除的确认框。放在对话标题的下拉里。 */
import {computed, nextTick, ref} from "vue";

import {AgentSessionPanel} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewAction} from "@notnotype/nb-agent-ui";
import {AlertDialog, Button, Input, Popover} from "@notnotype/nb-ui/components";

import {CODEX_NAME, EXTERNAL_RUNTIME_META} from "./external-chats";
import type {ExternalChats} from "./external-chats";
import {useAgentPageText} from "./text";

const props = defineProps<{chats: ExternalChats}>();
/** 选了一场或要新建：下拉该收起来了。 */
const emit = defineEmits<{opened: []}>();

const t = useAgentPageText();
const list = props.chats.list;

const panel = ref<{$el: unknown} | null>(null);
/** 找一行（打开会话的按钮带 `data-session`，见 AgentSessionPanel.md）；行已不在列表里就用整个面板。 */
function rowOf(id: string): HTMLElement | null {
    const root = panel.value?.$el;
    if (!(root instanceof HTMLElement)) return null;
    return [...root.querySelectorAll<HTMLElement>("[data-session]")].find((row) => row.dataset.session === id) ?? root;
}

const renaming = ref<{id: string; title: string} | null>(null);
const renameOpen = ref(false);
const renameAnchor = ref<HTMLElement | null>(null);

const removing = ref<{id: string; title: string} | null>(null);
const removeOpen = ref(false);
const removingAgent = computed(() => (removing.value === null ? CODEX_NAME : EXTERNAL_RUNTIME_META[props.chats.runtimeOf(removing.value.id)].name));

function onAction(action: AgentViewAction): void {
    if (action.type === "session.rename") {
        renaming.value = {id: action.sessionId, title: action.title};
        renameAnchor.value = rowOf(action.sessionId);
        renameOpen.value = renameAnchor.value !== null;
        return;
    }
    if (action.type === "session.delete") {
        removing.value = {id: action.sessionId, title: list.items.value.find((item) => item.id === action.sessionId)?.title ?? ""};
        removeOpen.value = true;
        return;
    }
    props.chats.act(action);
    if (action.type === "session.select" || action.type === "session.create") emit("opened");
}

async function confirmRename(): Promise<void> {
    const target = renaming.value;
    renameOpen.value = false;
    if (target === null || target.title.trim() === "") return;
    props.chats.act({type: "session.rename", sessionId: target.id, title: target.title.trim()});
    // 焦点随浮层收起回到那一行；行重排时被挪走就还给它。
    await nextTick();
    const active = document.activeElement;
    if (active === null || active === document.body) rowOf(target.id)?.focus({preventScroll: true});
}

function confirmRemove(): void {
    if (removing.value !== null) void props.chats.remove(removing.value.id);
}
</script>

<template>
    <AgentSessionPanel
        ref="panel"
        deletable
        :items="list.items.value"
        :selected-id="props.chats.selected.value"
        :now="props.chats.ctx.value.now"
        :query="list.query.value"
        :scope="list.scope.value"
        :profiles="list.profiles.value"
        :show-archived="list.showArchived.value"
        :loading="list.loading.value"
        :error="list.error.value"
        data-external-chats-list
        @action="onAction"
        @update:query="list.query.value = $event"
        @update:scope="list.setScope($event)"
        @toggle-profile="list.toggleProfile($event)"
        @update:show-archived="list.showArchived.value = $event"
    />
    <Popover v-model:open="renameOpen" :anchor="renameAnchor" side="bottom" align="start" :label="t('conversation.renameTitle')" content-class="w-72">
        <div v-if="renaming !== null" class="flex flex-col gap-2" data-session-rename>
            <Input v-model="renaming.title" size="sm" :aria-label="t('conversation.renameTitle')" data-session-rename-input @keydown.enter="confirmRename" />
            <div class="flex items-center justify-end gap-1.5">
                <Button size="sm" variant="subtle" @click="renameOpen = false">{{ t("conversation.cancel") }}</Button>
                <Button size="sm" variant="primary" data-session-rename-confirm @click="confirmRename">{{ t("conversation.rename") }}</Button>
            </div>
        </div>
    </Popover>
    <AlertDialog
        v-model:open="removeOpen"
        :title="t('externalChats.removeTitle', {title: removing?.title ?? ''})"
        :description="t('externalChats.removeDescription', {agent: removingAgent})"
        :confirm-label="t('externalChats.remove')"
        :cancel-label="t('conversation.cancel')"
        data-external-chat-remove
        @confirm="confirmRemove"
        @closed="removing = null"
    />
</template>
