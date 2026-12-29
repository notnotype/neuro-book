<script setup lang="ts">
/** 换过模型的一道轻痕（同名 .md）。 */
import type {ModelSwitchView} from "../../types";
import AgentIcon from "../composer/AgentIcon.vue";
import {useAgentText} from "../host";

defineOptions({name: "AgentModelSwitchTrace"});

const props = withDefaults(defineProps<{trace: ModelSwitchView; enabled?: boolean}>(), {enabled: true});
const emit = defineEmits<{(e: "back", modelKey: string): void}>();
const {t, text} = useAgentText();
</script>

<template>
    <div class="acv-switch-trace" data-model-switch>
        <p class="acv-switch-trace__line">
            <AgentIcon :icon="props.trace.icon ?? null" :size="13" />
            <span class="acv-switch-trace__name" :title="props.trace.model">{{ t("stream.switchedTo", {model: props.trace.model}) }}</span>
            <button
                v-if="props.trace.back !== undefined"
                type="button"
                class="acv-switch-trace__back nb-ui-focus-ring"
                :disabled="!props.enabled"
                :title="t('stream.switchBackTo', {model: props.trace.back.label})"
                data-model-switch-back
                @click="emit('back', props.trace.back.modelKey)"
            >{{ t("stream.switchBack") }}</button>
        </p>
        <p v-if="props.trace.note !== undefined" class="acv-switch-trace__note">{{ text(props.trace.note) }}</p>
    </div>
</template>

<style scoped>
.acv-switch-trace {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-switch-trace__line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
}

.acv-switch-trace__line::before,
.acv-switch-trace__line::after {
    min-width: 12px;
    flex: 1;
    border-top: var(--border-w, 1px) solid var(--divider);
    content: "";
}

.acv-switch-trace__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-switch-trace__back {
    flex: none;
    padding: 1px 5px;
    border-radius: var(--radius-control-sm, 5px);
    color: var(--accent-text);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.acv-switch-trace__back:hover:not(:disabled) {
    background: var(--accent-bg);
}

.acv-switch-trace__back:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.acv-switch-trace__note {
    padding-bottom: 8px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-align: center;
}
</style>
