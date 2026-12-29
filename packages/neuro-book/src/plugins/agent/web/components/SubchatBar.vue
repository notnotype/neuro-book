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
                    <span class="i-lucide-pencil sc-bar__op-ico" aria-hidden="true" />
                    <span>{{ t("conversation.subchat.rename") }}</span>
                </button>
            </div>
        </div>
        <p v-if="props.view.problem !== null" class="sc-bar__problem" role="alert" data-subchat-problem>{{ props.view.problem }}</p>
    </div>
</template>

<style scoped>
/* 副聊天消息流顶部极轻上下文标题条：宽窄屏统一与主内容列左对齐，“改名”紧跟标题旁悬停显现（P1-7）。 */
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
    right: 0;
    bottom: 0;
    left: 0;
    height: 1px;
    background: color-mix(in srgb, var(--divider) 78%, transparent);
}

.sc-bar__row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    min-height: 25px;
    padding-inline: 0;
    color: var(--text-muted);
    font-size: 12.5px;
    line-height: 1.4;
}

.sc-bar__bot {
    flex-shrink: 0;
    margin-left: -6px;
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
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
}

.sc-bar__bot:disabled {
    cursor: default;
}

.sc-bar__sep {
    flex-shrink: 0;
    color: var(--text-muted);
    opacity: 0.65;
}

.sc-bar__title {
    min-width: 0;
    max-width: 440px;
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
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    opacity: 0.45;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sc-bar:hover .sc-bar__ops,
.sc-bar:focus-within .sc-bar__ops {
    opacity: 1;
}

.sc-bar__op {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 7px;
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

.sc-bar__op-ico {
    width: 11px;
    height: 11px;
}

.sc-bar__op:hover {
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
}

.sc-bar__problem {
    margin: 6px 0 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    text-align: left;
}

@media (hover: none) {
    .sc-bar__ops {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .sc-bar__bot,
    .sc-bar__ops,
    .sc-bar__op {
        transition: none;
    }
}
</style>
