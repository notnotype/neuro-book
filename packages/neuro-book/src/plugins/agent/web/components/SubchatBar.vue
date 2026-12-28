<script setup lang="ts">
/**
 * 副聊天消息区顶部的极轻居中标题流（同名 .md，fidelity.md T11 / C2）：
 * 仅在副聊天出现，主聊天不渲染；放在消息流内容列最顶部，切换聊天时面板头按钮坐标 0px 不变。
 */
import {nextTick, ref, watch} from "vue";
import {Input} from "@notnotype/nb-ui/components";

import type {SubchatBarView} from "../subchat-bar";
import {useAgentPageText} from "../text";

const props = defineProps<{
    view: SubchatBarView;
}>();

const emit = defineEmits<{
    openMain: [];
    rename: [title: string];
}>();

const t = useAgentPageText();

const editing = ref(false);
const draft = ref("");
const rootRef = ref<HTMLElement | null>(null);
const renameBtnRef = ref<HTMLButtonElement | null>(null);

watch(() => props.view.sessionId, () => {
    editing.value = false;
    draft.value = "";
});

function startRename(): void {
    if (!props.view.canRename) return;
    editing.value = true;
    draft.value = props.view.title;
    void nextTick(() => {
        const input = rootRef.value?.querySelector<HTMLInputElement>("[data-subchat-rename-input] input, input[data-subchat-rename-input]");
        input?.focus();
        input?.select();
    });
}

function endRename(save: boolean, restoreFocus: boolean): void {
    if (!editing.value) return;
    editing.value = false;
    const next = draft.value.trim();
    if (save && next !== "" && next !== props.view.title) {
        emit("rename", next);
    }
    if (restoreFocus) {
        void nextTick(() => renameBtnRef.value?.focus());
    }
}

function onRenameKeydown(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    event.stopPropagation();
    endRename(event.key === "Enter", true);
}
</script>

<template>
    <div ref="rootRef" class="sc-bar" role="region" :aria-label="t('conversation.subchat.label')" data-subchat-bar>
        <div class="sc-bar__row">
            <button
                v-if="props.view.botName !== ''"
                type="button"
                class="sc-bar__bot nb-ui-focus-ring-inset"
                :disabled="props.view.mainSessionId === null"
                :title="props.view.mainSessionId === null ? undefined : t('conversation.subchat.backToMain', {name: props.view.botName})"
                data-subchat-main
                @click="emit('openMain')"
            >
                {{ props.view.botName }}
            </button>
            <span v-if="props.view.botName !== ''" class="sc-bar__sep" aria-hidden="true">/</span>
            <div v-if="editing" class="sc-bar__editor" @keydown="onRenameKeydown" @focusout="endRename(true, false)">
                <Input
                    v-model="draft"
                    size="sm"
                    :maxlength="200"
                    :aria-label="t('conversation.subchat.renameLabel')"
                    data-subchat-rename-input
                />
            </div>
            <span v-else class="sc-bar__title" :title="props.view.title" data-subchat-title>{{ props.view.title }}</span>
            <div v-if="props.view.canRename && !editing" class="sc-bar__ops">
                <button
                    ref="renameBtnRef"
                    type="button"
                    class="sc-bar__op nb-ui-focus-ring-inset"
                    data-subchat-rename
                    @click="startRename"
                >
                    {{ t("conversation.subchat.rename") }}
                </button>
            </div>
        </div>
        <p v-if="props.view.problem !== null" class="sc-bar__problem" role="alert" data-subchat-problem>{{ props.view.problem }}</p>
    </div>
</template>

<style scoped>
/* 定稿 .chat-context-crumb / fidelity.md T11：35px 极轻居中过渡标题流，位于白纸消息流最顶部，绝非第二层工具条。 */
.sc-bar {
    container-type: inline-size;
    flex-shrink: 0;
    position: relative;
    width: 100%;
    margin-bottom: 14px;
    padding-bottom: 10px;
    user-select: none;
}

.sc-bar::after {
    content: "";
    position: absolute;
    right: 16px;
    bottom: 0;
    left: 16px;
    height: 1px;
    background: var(--divider);
}

.sc-bar__row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 25px;
    padding-inline: 64px;
    color: var(--text-muted);
    font-size: 12.5px;
    line-height: 1.4;
}

.sc-bar__bot {
    flex-shrink: 0;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.sc-bar__bot:hover:not(:disabled) {
    background: var(--bg-subtle);
    color: var(--text-main);
}

:root[data-nb-appearance="dark"] .sc-bar__bot:hover:not(:disabled) {
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--panel-surface));
}

.sc-bar__bot:disabled {
    cursor: default;
}

.sc-bar__sep {
    flex-shrink: 0;
    color: var(--text-muted);
}

.sc-bar__title {
    min-width: 0;
    max-width: 380px;
    overflow: hidden;
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sc-bar__editor {
    width: min(260px, 100%);
    min-width: 120px;
}

.sc-bar__ops {
    position: absolute;
    top: 50%;
    right: 0;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    transform: translateY(-50%);
}

.sc-bar__op {
    height: 24px;
    padding: 0 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 11.5px;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.sc-bar__op:hover {
    background: var(--bg-subtle);
    color: var(--text-main);
}

:root[data-nb-appearance="dark"] .sc-bar__op:hover {
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--panel-surface));
}

.sc-bar__problem {
    margin: 6px 0 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    text-align: center;
}

@container (max-width: 520px) {
    .sc-bar::after {
        right: 0;
        left: 0;
    }

    .sc-bar__row {
        justify-content: flex-start;
        padding-inline: 0;
    }

    .sc-bar__ops {
        position: static;
        margin-left: auto;
        transform: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .sc-bar__bot,
    .sc-bar__op {
        transition: none;
    }
}
</style>
