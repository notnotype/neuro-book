<script setup lang="ts">
/**
 * 名单里一场不归任何联系人的对话（同名 .md）：与联系人用同一种行，徽章里画它用的引擎。改名、归档、删除只发动作，由宿主做。
 */
import {computed} from "vue";
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {formatListTime, isToday} from "../../format";
import type {AgentLocale, AgentViewAction, MessagesLooseChat} from "../../types";
import AgentSessionRow from "../AgentSessionRow.vue";
import {provideAgentText} from "../text";

const props = withDefaults(defineProps<{
    chat: MessagesLooseChat;
    selected?: boolean;
    now: number;
    locale?: AgentLocale;
}>(), {selected: false, locale: undefined});

const emit = defineEmits<{action: [action: AgentViewAction]}>();

const {t, locale} = provideAgentText(() => props.locale);

const title = computed(() => (props.chat.title === "" ? t("header.untitled") : props.chat.title));
const items = computed((): DropdownMenuItemData[] => [
    {id: "rename", label: t("panel.rename"), iconClass: "i-lucide-pencil"},
    {id: "archive", label: t("panel.archive"), iconClass: "i-lucide-archive"},
    ...(props.chat.deletable === true ? [{id: "separator", label: "", separator: true}, {id: "delete", label: t("panel.delete"), iconClass: "i-lucide-trash-2", tone: "danger" as const}] : []),
]);

function onMenu(id: string): void {
    const sessionId = props.chat.id;
    if (id === "rename") emit("action", {type: "session.rename", sessionId, title: props.chat.title});
    else if (id === "archive") emit("action", {type: "session.archive", sessionId});
    else if (id === "delete") emit("action", {type: "session.delete", sessionId});
}
</script>

<template>
    <AgentSessionRow
        :title="title"
        :time="formatListTime(props.chat.at, props.now, locale)"
        :icon="props.chat.icon"
        :icon-title="props.chat.source"
        :status="props.chat.activity"
        :summary="props.chat.source"
        :unread="props.chat.unread"
        :current="props.selected"
        :compact="!isToday(props.chat.at, props.now)"
        :data-messages-chat-row="props.chat.id"
        :data-session="props.chat.id"
        @click="emit('action', {type: 'session.select', sessionId: props.chat.id})"
    >
        <template #ops>
            <DropdownMenu :items="items" align="end" @select="onMenu">
                <IconButton icon-class="i-lucide-ellipsis" size="xs" :title="t('messages.more')" :aria-label="t('messages.more')" :data-messages-chat-more="props.chat.id" />
            </DropdownMenu>
        </template>
    </AgentSessionRow>
</template>
