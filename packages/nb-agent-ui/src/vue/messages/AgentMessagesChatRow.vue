<script setup lang="ts">
/**
 * 名单里一场不归任何联系人的对话（同名 .md）：与联系人行同高、同列对齐，头像的位置画它用的引擎图标。改名、归档、删除只发动作，由宿主做。
 */
import {computed} from "vue";
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {formatListTime} from "../../format";
import type {AgentLocale, AgentViewAction, MessagesLooseChat} from "../../types";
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
    <div class="acv-messages-chat">
        <button
            type="button"
            class="acv-messages-chat__row nb-ui-focus-ring-inset"
            :class="{'is-current': props.selected}"
            :aria-current="props.selected ? 'true' : undefined"
            :data-messages-chat-row="props.chat.id"
            :data-session="props.chat.id"
            @click="emit('action', {type: 'session.select', sessionId: props.chat.id})"
        >
            <span class="acv-messages-chat__face" aria-hidden="true"><span :class="props.chat.icon" class="acv-messages-chat__icon" /></span>
            <span class="acv-messages-chat__body">
                <span class="acv-messages-chat__line">
                    <span class="acv-messages-chat__title">{{ title }}</span>
                    <span class="acv-messages-chat__time">{{ formatListTime(props.chat.at, props.now, locale) }}</span>
                </span>
                <span class="acv-messages-chat__line">
                    <span v-if="props.chat.activity === 'idle'" class="acv-messages-chat__second">{{ props.chat.source }}</span>
                    <span v-else class="acv-messages-chat__second" :data-activity="props.chat.activity">{{ t(`panel.state.${props.chat.activity}`) }}</span>
                    <Transition name="acv-messages-chat-dot">
                        <span v-if="props.chat.unread" class="acv-messages-chat__unread" data-messages-chat-unread><span class="sr-only">{{ t("panel.unread") }}</span></span>
                    </Transition>
                </span>
            </span>
        </button>
        <!-- 与行并列：按钮里不能套按钮。 -->
        <span class="acv-messages-chat__more">
            <DropdownMenu :items="items" align="end" @select="onMenu">
                <IconButton icon-class="i-lucide-ellipsis" size="xs" :title="t('messages.more')" :aria-label="t('messages.more')" :data-messages-chat-more="props.chat.id" />
            </DropdownMenu>
        </span>
    </div>
</template>

<style scoped>
.acv-messages-chat {
    --acv-chat-row-hover: color-mix(in srgb, var(--bg-hover) 58%, var(--bg-sidebar));
    position: relative;
}

.acv-messages-chat__row {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 7px 5px 7px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.acv-messages-chat:hover .acv-messages-chat__row {
    background: var(--acv-chat-row-hover);
}

.acv-messages-chat__row.is-current,
.acv-messages-chat:hover .acv-messages-chat__row.is-current {
    background: color-mix(in srgb, var(--bg-hover) 92%, var(--bg-sidebar));
}

/* 与联系人头像同一格（34px），只画一枚安静的图标，不描边不填色。 */
.acv-messages-chat__face {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    color: var(--text-secondary);
}

.acv-messages-chat__icon {
    width: 18px;
    height: 18px;
}

.acv-messages-chat__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.acv-messages-chat__line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 18px;
}

.acv-messages-chat__title,
.acv-messages-chat__second {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-messages-chat__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.acv-messages-chat__second {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-messages-chat__second[data-activity="waiting"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.acv-messages-chat__time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-messages-chat__unread {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    margin-inline-end: 3px;
    border-radius: 50%;
    background: var(--accent-main);
}

.acv-messages-chat-dot-enter-active,
.acv-messages-chat-dot-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-messages-chat-dot-enter-from,
.acv-messages-chat-dot-leave-to {
    opacity: 0;
}

/* 悬停、键盘聚焦或菜单开着时“更多”露出，时间让位；触屏上一直露着。 */
.acv-messages-chat__more {
    position: absolute;
    top: 4px;
    right: 5px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-messages-chat:hover .acv-messages-chat__more,
.acv-messages-chat:focus-within .acv-messages-chat__more,
.acv-messages-chat__more:has([data-state="open"]) {
    opacity: 1;
    pointer-events: auto;
}

.acv-messages-chat:hover .acv-messages-chat__time,
.acv-messages-chat:focus-within .acv-messages-chat__time,
.acv-messages-chat:has([data-state="open"]) .acv-messages-chat__time {
    opacity: 0;
}

@media (hover: none) {
    .acv-messages-chat__more {
        opacity: 1;
        pointer-events: auto;
    }

    .acv-messages-chat__time {
        opacity: 0;
    }
}
</style>
