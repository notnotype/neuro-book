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
                    <button type="button" class="bf-pane__reveal nb-ui-focus-ring-inset" data-bot-files-reveal @click="emit('reveal')">
                        <span class="i-lucide-folder-tree bf-pane__ico" aria-hidden="true" />
                        <span>{{ t("conversation.botFiles.reveal") }}</span>
                    </button>
                </aside>
                <div class="bf-pane__preview">
                    <header class="bf-pane__preview-head">
                        <span class="bf-pane__preview-name" :title="selectedEntry.name">{{ selectedEntry.name }}</span>
                        <Button
                            size="sm"
                            variant="primary"
                            icon-class="i-lucide-pencil"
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
    gap: 12px;
    width: 100%;
    max-width: 840px;
    min-height: 0;
    margin-inline: auto;
    padding: 16px 20px 20px;
}

.bf-pane__reminders {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border: var(--border-w) solid color-mix(in srgb, var(--status-warning) 28%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-warning) 9%, var(--panel-surface));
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
    grid-template-columns: 212px minmax(0, 1fr);
    gap: 20px;
    min-height: 0;
}

.bf-pane__sidebar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding-right: 14px;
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
    padding: 0 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.bf-pane__list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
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
    font-size: 13px;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.bf-pane__row:hover,
.bf-pane__reveal:hover {
    background: var(--bg-subtle);
    color: var(--text-main);
}

.bf-pane__row.is-active {
    background: var(--bg-main);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

:root[data-nb-appearance="dark"] .bf-pane__row:hover,
:root[data-nb-appearance="dark"] .bf-pane__reveal:hover {
    background: color-mix(in srgb, var(--bg-hover) 45%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .bf-pane__row.is-active {
    background: color-mix(in srgb, var(--bg-hover) 72%, var(--panel-surface));
}

.bf-pane__reveal {
    flex-shrink: 0;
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
    gap: 10px;
    min-width: 0;
    min-height: 0;
}

.bf-pane__preview-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.bf-pane__preview-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-pane__preview-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 14px 16px;
    overflow-y: auto;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 48%, var(--panel-surface));
    user-select: text;
}

:root[data-nb-appearance="dark"] .bf-pane__preview-body {
    background: color-mix(in srgb, var(--bg-hover) 32%, var(--panel-surface));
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
