<script setup lang="ts">
/** 输入框顶部内嵌的模型故障与一键换用眉区（同名 .md）：直白写明原因、一步去处理，并列出当前可用模型点一下即换。 */
import {computed} from "vue";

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

const alternatives = computed(() => props.notice.alternatives ?? []);
const hasControls = computed(() => props.notice.actions.length > 0 || alternatives.value.length > 0);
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
        <div class="acv-notice-card__body">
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
            <div v-if="hasControls" class="acv-notice-card__actions">
                <div v-if="props.notice.actions.length > 0" class="acv-notice-card__fix">
                    <button
                        v-for="(item, index) in props.notice.actions"
                        :key="item.id"
                        type="button"
                        class="acv-notice-card__btn nb-ui-focus-ring"
                        :class="index === 0 ? 'is-primary' : 'is-secondary'"
                        :data-availability-action="item.id"
                        @click="emit('act', item.id)"
                    >
                        {{ item.label }}
                    </button>
                </div>
                <div v-if="alternatives.length > 0" class="acv-notice-card__alts">
                    <span
                        v-if="props.notice.actions.length > 0"
                        class="acv-notice-card__alt-prefix"
                    >{{ t("composer.fault.switchPrefix") }}</span>
                    <button
                        v-for="alt in alternatives"
                        :key="alt.modelKey === '' ? '__default__' : alt.modelKey"
                        type="button"
                        class="acv-notice-card__alt nb-ui-focus-ring"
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
        </div>
    </div>
</template>

<style scoped>
.acv-notice-card {
    --acv-brow-tone: var(--status-warning);
    container-type: inline-size;
    display: block;
    min-width: 0;
    border: var(--border-w) solid color-mix(in srgb, var(--acv-brow-tone) 18%, var(--border-color));
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--acv-brow-tone) 3.8%, var(--surface-elevated, var(--bg-panel)));
}

:root[data-nb-appearance="dark"] .acv-notice-card {
    background-color: color-mix(in srgb, var(--acv-brow-tone) 7.5%, var(--surface-elevated, var(--bg-input)));
    border-color: color-mix(in srgb, var(--acv-brow-tone) 22%, var(--border-color));
}

.acv-notice-card[data-fault-tone="danger"] {
    --acv-brow-tone: var(--status-danger);
}

/* 内嵌在输入框外框顶部：圆角与外框内侧同心，只留底部分隔细线，无外阴影、无左边框竖色条。 */
.acv-notice-card.is-embedded {
    border: 0;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--acv-brow-tone) 15%, var(--border-color));
    border-radius: max(0px, calc(var(--radius-panel) - var(--border-w))) max(0px, calc(var(--radius-panel) - var(--border-w))) 0 0;
}

:root[data-nb-appearance="dark"] .acv-notice-card.is-embedded {
    border-bottom-color: color-mix(in srgb, var(--acv-brow-tone) 20%, var(--border-color));
}

/* 窄屏基线（< 480px，含 320px/390px 侧栏）：两段紧凑排列，动作与换用芯片同高自然折行。 */
.acv-notice-card__body {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
}

.acv-notice-card__top {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 7px;
}

/* 14px 图标中心落在 2 + 7 = 9px，与首行 18px 行高中线严丝合缝。 */
.acv-notice-card__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
    color: var(--acv-brow-tone);
}

.acv-notice-card__copy {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
}

.acv-notice-card__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.acv-notice-card__message {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 16px;
    overflow-wrap: anywhere;
}

.acv-notice-card__actions {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 8px;
    padding-left: 21px;
}

.acv-notice-card__fix,
.acv-notice-card__alts {
    display: inline-flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
}

.acv-notice-card__alt-prefix {
    flex: none;
    padding: 0 1px 0 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
    user-select: none;
}

/* 眉区内全部按钮与推荐模型换用块统一 26px 紧凑高度与克制圆角（var(--radius-button-sm) = 6px），杜绝胶囊与刺眼实心色块。 */
.acv-notice-card__btn,
.acv-notice-card__alt {
    display: inline-flex;
    height: 26px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-button-sm);
    font-size: var(--text-xs);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.acv-notice-card__btn {
    flex: none;
    padding: 0 9px;
}

/* 主修复动作：柔和微染描边面，清晰可点且不与输入框右下角实心发送键抢重心。 */
.acv-notice-card__btn.is-primary {
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 32%, var(--border-color));
    background-color: color-mix(in srgb, var(--accent-main) 9%, var(--bg-panel));
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.acv-notice-card__btn.is-primary:hover {
    border-color: color-mix(in srgb, var(--accent-main) 48%, var(--border-color));
    background-color: color-mix(in srgb, var(--accent-main) 14.5%, var(--bg-panel));
}

/* 次要动作（如“已恢复，继续”）：无描边极轻底幽灵钮，减少连续线框堆叠，与主操作等高同圆角。 */
.acv-notice-card__btn.is-secondary {
    padding: 0 8px;
    border: var(--border-w) solid transparent;
    background-color: color-mix(in srgb, var(--text-main) 4.8%, transparent);
    color: var(--text-secondary);
    font-weight: var(--weight-normal);
}

.acv-notice-card__btn.is-secondary:hover {
    border-color: color-mix(in srgb, var(--text-main) 14%, var(--border-color));
    background-color: color-mix(in srgb, var(--text-main) 8.5%, transparent);
    color: var(--text-main);
}

/* 推荐模型换用片：1px 极细边暖纸片 + 极轻纸面接触影，无纯白浮雕厚阴影、无胶囊圆角，与旁侧按钮同源。 */
.acv-notice-card__alt {
    min-width: 24px;
    max-width: 100%;
    gap: 5px;
    padding: 0 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 6%, var(--border-color));
    background-color: var(--bg-panel);
    box-shadow: 0 1px 1.5px color-mix(in srgb, var(--shadow-color) 4%, transparent);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

:root[data-nb-appearance="dark"] .acv-notice-card__alt {
    border-color: color-mix(in srgb, var(--text-main) 10%, var(--border-color));
    background-color: color-mix(in srgb, var(--text-main) 5%, var(--bg-panel));
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 20%, transparent);
}

.acv-notice-card__alt:hover {
    border-color: color-mix(in srgb, var(--accent-main) 44%, var(--border-color));
    background-color: color-mix(in srgb, var(--accent-main) 6.5%, var(--bg-panel));
    color: var(--accent-text);
}

.acv-notice-card__alt-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 中等宽度（480px–699px）：首行左文案右修复动作，次行紧凑排开换用模型，消灭右侧空白。 */
@container (min-width: 480px) and (max-width: 699px) {
    .acv-notice-card__body {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        column-gap: 12px;
        row-gap: 6px;
        padding: 8px 12px;
    }

    .acv-notice-card__actions {
        display: contents;
    }

    .acv-notice-card__fix {
        grid-column: 2;
        grid-row: 1;
        flex-wrap: nowrap;
        gap: 6px;
        justify-self: end;
    }

    .acv-notice-card__alts {
        grid-column: 1 / -1;
        padding-left: 21px;
    }
}

/* 宽屏（≥ 700px，含 780px 标准对话列）：单条紧凑建筑横条，左主副说明、右操作与换用片一体对齐，零死白。 */
@container (min-width: 700px) {
    .acv-notice-card__body {
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        padding: 8px 12px;
    }

    .acv-notice-card__top {
        flex: 1 1 0;
    }

    .acv-notice-card__actions {
        flex: 0 0 auto;
        flex-wrap: nowrap;
        gap: 8px;
        padding-left: 0;
    }

    .acv-notice-card__fix,
    .acv-notice-card__alts {
        flex-wrap: nowrap;
        flex-shrink: 0;
    }

    .acv-notice-card__alt {
        max-width: 172px;
    }
}
</style>
