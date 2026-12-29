<script setup lang="ts">
/** 输入框顶部内嵌的模型故障与一键换用眉区（同名 .md）：直白写明原因、一步去处理，并列出当前可用模型点一下即换。 */
import {Button} from "@notnotype/nb-ui/components";

import type {ComposerModelFaultView} from "../../types";
import {useAgentText} from "../host";
import AgentIcon from "./AgentIcon.vue";

defineOptions({name: "AgentNoticeCard"});

const props = withDefaults(defineProps<{
    notice: ComposerModelFaultView;
    /** 内嵌在输入框外框顶部时为真；单独渲染（如组件独立场景）时保留四边描边与圆角。 */
    embedded?: boolean;
}>(), {
    embedded: false,
});

const emit = defineEmits<{
    (e: "act", action: string): void;
    (e: "select-model", modelKey: string): void;
}>();

const {t} = useAgentText();
</script>

<template>
    <div
        class="acv-notice-card"
        :class="{'is-embedded': props.embedded}"
        :data-fault-tone="props.notice.tone ?? 'warning'"
        role="alert"
        data-composer-availability
        data-notice-card
    >
        <div class="acv-notice-card__top">
            <span
                :class="[props.notice.icon ?? (props.notice.tone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'), 'acv-notice-card__icon']"
                aria-hidden="true"
            />
            <div class="acv-notice-card__copy">
                <p v-if="props.notice.title !== undefined" class="acv-notice-card__title">{{ props.notice.title }}</p>
                <p v-if="props.notice.message !== ''" class="acv-notice-card__message">{{ props.notice.message }}</p>
            </div>
        </div>
        <div
            v-if="props.notice.actions.length > 0 || (props.notice.alternatives?.length ?? 0) > 0"
            class="acv-notice-card__actions"
        >
            <Button
                v-for="(item, index) in props.notice.actions"
                :key="item.id"
                size="xs"
                :variant="index === 0 ? 'primary' : 'subtle'"
                :data-availability-action="item.id"
                @click="emit('act', item.id)"
            >
                {{ item.label }}
            </Button>
            <span
                v-if="props.notice.actions.length > 0 && (props.notice.alternatives?.length ?? 0) > 0"
                class="acv-notice-card__alt-prefix"
            >{{ t("composer.fault.switchPrefix") }}</span>
            <button
                v-for="alt in props.notice.alternatives ?? []"
                :key="alt.modelKey === '' ? '__default__' : alt.modelKey"
                type="button"
                class="acv-notice-card__alt nb-ui-plate nb-ui-focus-ring"
                :title="t('composer.fault.switchTo', {model: alt.label})"
                :aria-label="t('composer.fault.switchTo', {model: alt.label})"
                :data-fault-alternative="alt.modelKey"
                @click="emit('select-model', alt.modelKey)"
            >
                <AgentIcon :icon="alt.icon" :fallback="alt.label" :size="13" />
                <span class="acv-notice-card__alt-label">{{ alt.label }}</span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.acv-notice-card {
    --acv-brow-tone: var(--status-warning);
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 7px;
    padding: 9px 11px 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--acv-brow-tone) 22%, var(--divider));
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--acv-brow-tone) 6.5%, var(--surface-elevated, var(--bg-input)));
}

.acv-notice-card[data-fault-tone="danger"] {
    --acv-brow-tone: var(--status-danger);
}

/* 内嵌在输入框外框顶部：圆角与外框内侧同心，只留底部分隔细线，无外阴影、无左边框竖色条。 */
.acv-notice-card.is-embedded {
    border: 0;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--acv-brow-tone) 18%, var(--divider));
    border-radius: max(0px, calc(var(--radius-panel) - var(--border-w))) max(0px, calc(var(--radius-panel) - var(--border-w))) 0 0;
}

.acv-notice-card__top {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 7px;
}

.acv-notice-card__icon {
    flex-shrink: 0;
    width: 15px;
    height: 15px;
    margin-top: 2px;
    color: var(--acv-brow-tone);
}

.acv-notice-card__copy {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
}

.acv-notice-card__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1.45;
    overflow-wrap: anywhere;
}

.acv-notice-card__message {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.45;
    overflow-wrap: anywhere;
}

.acv-notice-card__actions {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-left: 22px;
}

.acv-notice-card__alt-prefix {
    flex: none;
    padding: 0 2px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    user-select: none;
}

.acv-notice-card__alt {
    display: inline-flex;
    min-width: 24px;
    max-width: 100%;
    height: 26px;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    user-select: none;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.acv-notice-card__alt:hover {
    border-color: color-mix(in srgb, var(--accent-main) 52%, transparent);
    color: var(--accent-text);
}

.acv-notice-card__alt:active {
    transform: scale(0.98);
}

.acv-notice-card__alt-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
    .acv-notice-card__alt:active {
        transform: none;
    }
}
</style>
