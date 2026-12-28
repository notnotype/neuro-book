<script setup lang="ts">
/**
 * Bot 的“记忆与文件”页（同名 .md）：接通真实人设文件与 `memory/` 下的 Markdown 记忆，支持原地预览并直接用 NeuroBook 编辑器打开或定位目录。
 */
import {computed} from "vue";
import {Button, Spinner} from "@notnotype/nb-ui/components";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import type {BotFileEntry, BotFilesView} from "../bot-files";
import {useAgentPageText} from "../text";

const props = defineProps<{
    view: BotFilesView;
    renderers?: AgentViewRenderers;
}>();

const emit = defineEmits<{
    select: [address: string];
    open: [kind: "persona" | "memory-file", address: string];
    reveal: [];
    retry: [];
}>();

const t = useAgentPageText();

const selectedEntry = computed<BotFileEntry>(() => {
    if (props.view.selectedAddress === props.view.persona.address) return props.view.persona;
    if (props.view.memoriesState.kind === "ready") {
        const hit = props.view.memoriesState.files.find((item) => item.address === props.view.selectedAddress);
        if (hit !== undefined) return hit;
    }
    return props.view.persona;
});

/** 去掉 scheme 前缀后的相对位置，作文件头条的安静副行（如 `memory/星瑕词表与地名.md`）。 */
const selectedMeta = computed(() => {
    const entry = selectedEntry.value;
    const raw = entry.address.replace(/^[a-z][a-z0-9+.-]*:\/\//iu, "");
    const parts = raw.split("/").filter(Boolean);
    const shortPath = parts.length > 1 ? parts.slice(1).join("/") : entry.name;
    return entry.kind === "persona" ? `${shortPath} · ${t("conversation.botFiles.personaGroup")}` : shortPath;
});
</script>

<template>
    <section class="bf-pane" :aria-label="t('conversation.botFiles.label')" data-bot-files>
        <div class="bf-pane__inner">
            <div v-if="props.view.reminders.length > 0" class="bf-pane__reminders" role="status" data-bot-files-reminders>
                <span class="i-lucide-triangle-alert bf-pane__reminder-icon" aria-hidden="true" />
                <span class="bf-pane__reminder-text">{{ props.view.reminders.map((item) => item.text).join(" · ") }}</span>
            </div>
            <div class="bf-pane__grid">
                <aside class="bf-pane__sidebar" :aria-label="t('conversation.botFiles.listLabel')">
                    <div class="bf-pane__group">
                        <h3 class="bf-pane__heading">{{ t("conversation.botFiles.personaGroup") }}</h3>
                        <button
                            type="button"
                            class="bf-pane__row nb-ui-focus-ring-inset"
                            :class="{'is-active': props.view.selectedAddress === props.view.persona.address}"
                            :aria-current="props.view.selectedAddress === props.view.persona.address ? 'true' : undefined"
                            data-bot-file-item="persona"
                            @click="emit('select', props.view.persona.address)"
                            @dblclick="emit('open', 'persona', props.view.persona.address)"
                        >
                            <span class="i-lucide-user-pen bf-pane__ico" aria-hidden="true" />
                            <span class="bf-pane__name">{{ props.view.persona.name }}</span>
                        </button>
                    </div>
                    <div class="bf-pane__group bf-pane__group--grow">
                        <h3 class="bf-pane__heading">{{ t("conversation.botFiles.memoryGroup") }}</h3>
                        <p v-if="props.view.memoriesState.kind === 'loading'" class="bf-pane__note">
                            <Spinner size="sm" :label="t('conversation.botFiles.loading')" />{{ t("conversation.botFiles.loading") }}
                        </p>
                        <div v-else-if="props.view.memoriesState.kind === 'failed'" class="bf-pane__note bf-pane__note--err" role="alert">
                            <span>{{ props.view.memoriesState.message }}</span>
                            <Button size="xs" variant="secondary" @click="emit('retry')">{{ t("conversation.botFiles.retry") }}</Button>
                        </div>
                        <p v-else-if="props.view.memoriesState.files.length === 0" class="bf-pane__note" data-bot-files-empty>{{ t("conversation.botFiles.memoryEmpty") }}</p>
                        <div v-else class="bf-pane__list">
                            <button
                                v-for="file in props.view.memoriesState.files"
                                :key="file.address"
                                type="button"
                                class="bf-pane__row nb-ui-focus-ring-inset"
                                :class="{'is-active': props.view.selectedAddress === file.address}"
                                :aria-current="props.view.selectedAddress === file.address ? 'true' : undefined"
                                :title="file.name"
                                :data-bot-file-item="file.id"
                                @click="emit('select', file.address)"
                                @dblclick="emit('open', 'memory-file', file.address)"
                            >
                                <span class="i-lucide-file-text bf-pane__ico" aria-hidden="true" />
                                <span class="bf-pane__name">{{ file.name }}</span>
                            </button>
                        </div>
                    </div>
                    <div class="bf-pane__sidebar-foot">
                        <button type="button" class="bf-pane__reveal nb-ui-focus-ring-inset" data-bot-files-reveal @click="emit('reveal')">
                            <span class="i-lucide-folder-tree bf-pane__ico" aria-hidden="true" />
                            <span>{{ t("conversation.botFiles.reveal") }}</span>
                        </button>
                    </div>
                </aside>
                <div class="bf-pane__preview">
                    <header class="bf-pane__preview-head">
                        <div class="bf-pane__preview-titles">
                            <span class="bf-pane__preview-name" :title="selectedEntry.name">{{ selectedEntry.name }}</span>
                            <span class="bf-pane__preview-meta" :title="selectedEntry.address">{{ selectedMeta }}</span>
                        </div>
                        <Button
                            size="sm"
                            variant="secondary"
                            icon-class="i-lucide-pencil"
                            class="bf-pane__open-btn"
                            data-bot-files-open-editor
                            @click="emit('open', selectedEntry.kind, selectedEntry.address)"
                        >
                            {{ t("conversation.botFiles.openInEditor") }}
                        </Button>
                    </header>
                    <div class="bf-pane__preview-body" data-bot-files-preview>
                        <p v-if="props.view.preview.kind === 'loading'" class="bf-pane__note">
                            <Spinner size="sm" :label="t('conversation.botFiles.loading')" />{{ t("conversation.botFiles.loading") }}
                        </p>
                        <div v-else-if="props.view.preview.kind === 'failed'" class="bf-pane__note bf-pane__note--err" role="alert">
                            <span>{{ t("conversation.botFiles.readFailed", {code: props.view.preview.code}) }}</span>
                            <Button size="xs" variant="secondary" @click="emit('retry')">{{ t("conversation.botFiles.retry") }}</Button>
                        </div>
                        <p v-else-if="props.view.preview.kind === 'ready' && props.view.preview.text.trim() === ''" class="bf-pane__note">
                            {{ t("conversation.botFiles.emptyContent") }}
                        </p>
                        <component
                            :is="props.renderers.markdown"
                            v-else-if="props.view.preview.kind === 'ready' && props.renderers?.markdown !== undefined"
                            :text="props.view.preview.text"
                        />
                        <pre v-else-if="props.view.preview.kind === 'ready'" class="bf-pane__plain">{{ props.view.preview.text }}</pre>
                    </div>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.bf-pane {
    --radius-panel: 16px;
    --radius-control: 12px;
    --radius-button-sm: 10px;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.bf-pane__inner {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    max-width: 920px;
    min-height: 0;
    margin-inline: auto;
    padding: 18px 24px 22px;
}

.bf-pane__reminders {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border: var(--border-w) solid color-mix(in srgb, var(--status-warning) 26%, var(--divider));
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-warning) 7%, var(--panel-surface));
    color: var(--text-main);
    font-size: var(--text-xs);
}

.bf-pane__reminder-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--status-warning);
}

.bf-pane__reminder-text {
    min-width: 0;
}

.bf-pane__grid {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: 232px minmax(0, 1fr);
    gap: 22px;
    min-height: 0;
}

.bf-pane__sidebar {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding-right: 16px;
    border-right: var(--border-w) solid var(--divider);
}

.bf-pane__group {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.bf-pane__group--grow {
    flex: 1 1 auto;
    min-height: 0;
}

.bf-pane__heading {
    margin: 0;
    padding: 0 8px 2px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
}

.bf-pane__list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
}

.bf-pane__sidebar-foot {
    flex-shrink: 0;
    padding-top: 8px;
    border-top: var(--border-w) solid var(--divider);
}

.bf-pane__row,
.bf-pane__reveal {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 32px;
    padding: 0 9px;
    border: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: calc(var(--text-xs) + 0.5px);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.bf-pane__row:hover,
.bf-pane__reveal:hover {
    background: color-mix(in srgb, var(--bg-hover) 58%, var(--panel-surface));
    color: var(--text-main);
}

.bf-pane__row.is-active {
    background: color-mix(in srgb, var(--bg-hover) 88%, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.bf-pane__row.is-active:hover {
    background: color-mix(in srgb, var(--bg-hover) 94%, var(--text-main));
}

:root[data-nb-appearance="dark"] .bf-pane__row:hover,
:root[data-nb-appearance="dark"] .bf-pane__reveal:hover {
    background: color-mix(in srgb, var(--bg-hover) 48%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .bf-pane__row.is-active {
    background: color-mix(in srgb, var(--bg-hover) 78%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .bf-pane__row.is-active:hover {
    background: color-mix(in srgb, var(--bg-hover) 88%, var(--text-main));
}

.bf-pane__reveal {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.bf-pane__ico {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.bf-pane__row.is-active .bf-pane__ico {
    color: var(--accent-text);
}

.bf-pane__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-pane__preview {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
}

.bf-pane__preview-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 2px;
}

.bf-pane__preview-titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.bf-pane__preview-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: calc(var(--text-sm) + 0.5px);
    font-weight: 650;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-pane__preview-meta {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-pane__open-btn {
    flex-shrink: 0;
}

/* 书房纸面阅读区：轻边暖底 + 克制出版级标题字号阶梯（对齐 r6-final `.mem-preview-area` / `.mem-md-h`），不沿用默认巨型浏览器 H1。 */
.bf-pane__preview-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 20px 24px;
    overflow-y: auto;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 30%, var(--panel-surface));
    user-select: text;
    scrollbar-width: thin;
}

:root[data-nb-appearance="dark"] .bf-pane__preview-body {
    background: color-mix(in srgb, var(--bg-hover) 24%, var(--panel-surface));
}

.bf-pane__preview-body :deep(.nb-markdown) {
    --markdown-font-size: calc(var(--text-sm) - 0.5px);
    --markdown-line-height: 1.78;
    --markdown-block-gap: 9px;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 0.5px);
    line-height: 1.78;
}

.bf-pane__preview-body :deep(.nb-markdown h1) {
    margin: 0 0 12px;
    padding-bottom: 10px;
    border-bottom: var(--border-w) solid var(--divider);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-lg) + 1px);
    font-weight: 600;
    line-height: 1.45;
}

.bf-pane__preview-body :deep(.nb-markdown h2) {
    margin: 18px 0 8px;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-sm) + 0.5px);
    font-weight: 600;
    line-height: 1.45;
}

.bf-pane__preview-body :deep(.nb-markdown h3) {
    margin: 14px 0 6px;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 0.5px);
    font-weight: 600;
    line-height: 1.45;
}

.bf-pane__preview-body :deep(.nb-markdown p) {
    margin: 0 0 9px;
}

.bf-pane__preview-body :deep(.nb-markdown ul),
.bf-pane__preview-body :deep(.nb-markdown ol) {
    margin: 4px 0 10px;
    padding-inline-start: 1.35em;
}

.bf-pane__preview-body :deep(.nb-markdown li + li) {
    margin-top: 5px;
}

.bf-pane__preview-body :deep(.nb-markdown em) {
    font-family: var(--font-emphasis);
    font-style: normal;
}

.bf-pane__plain {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.bf-pane__note {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.bf-pane__note--err {
    color: var(--status-danger);
}

@container (max-width: 560px) {
    .bf-pane__inner {
        padding: 12px;
    }

    .bf-pane__grid {
        grid-template-columns: 1fr;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 12px;
    }

    .bf-pane__sidebar {
        max-height: 42%;
        padding-right: 0;
        padding-bottom: 10px;
        border-right: 0;
        border-bottom: var(--border-w) solid var(--divider);
    }
}
</style>
