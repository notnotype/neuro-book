<script setup lang="ts">
/**
 * 通用纸面卡片（r4：一节一张纸，纸上不再套框）。
 * - 暖白面板底（`--panel-surface`）、`--radius-panel` 圆角、无嵌套描边灰框；
 * - 分节页标题放在卡片外侧内容列顶部；卡片内部仅在传入 `title` 时显示条目标题档（16px 宋体 500）的卡头与细分隔线；
 * - 底部操作区上方带 `--divider` 分隔线与常驻固定高度 `role="status"` 状态槽，反馈淡入零位移。
 */
import {computed, useSlots} from "vue";

const props = withDefaults(
    defineProps<{
        /** 锚点 id，用于分节定位与测试标记。 */
        id: string;
        /** 可选卡片内部标题（如双卡页里的“作者公开主页”）；留空时不渲染卡头。 */
        title?: string;
        /** 供无卡头时绑定的外部页标题 id。 */
        ariaLabelledby?: string;
        /** 常驻状态槽文案（空时仍保留占位，零位移）。 */
        statusText?: string;
        /** 状态语调。 */
        statusTone?: "neutral" | "success" | "danger";
        /** 无操作行或底部已放满时，将状态行放进卡头。 */
        statusInHead?: boolean;
        /** 底部操作行左侧缩进（用于与定宽左标签表单的控件列对齐）。 */
        actionsInset?: string;
        /** 卡片内边距密度：default 常规 / spacious 扉页留白 / list 列表上下略收。 */
        padding?: "default" | "spacious" | "list";
    }>(),
    {
        title: "",
        ariaLabelledby: undefined,
        statusText: "",
        statusTone: "neutral",
        statusInHead: false,
        actionsInset: undefined,
        padding: "default",
    },
);

const slots = useSlots();
const hasHead = computed(() => props.title !== "" || slots["header-extra"] !== undefined || slots["header-meta"] !== undefined);
const statusInHeadResolved = computed(() => props.statusInHead || slots.actions === undefined);
const resolvedLabelledby = computed(() => {
    if (props.ariaLabelledby) return props.ariaLabelledby;
    if (props.title !== "") return `shell-section-${props.id}-title`;
    return undefined;
});
const footStyle = computed<Record<string, string> | undefined>(() =>
    props.actionsInset ? {"--ns-card-actions-inset": props.actionsInset} : undefined,
);
</script>

<template>
    <section
        :id="`shell-section-${props.id}`"
        class="ns-section-card"
        :class="`ns-section-card--${props.padding}`"
        :aria-labelledby="resolvedLabelledby"
        :data-shell-section="props.id"
    >
        <div v-if="hasHead" class="ns-section-card__head">
            <div class="ns-section-card__title-group">
                <h2 v-if="props.title" :id="`shell-section-${props.id}-title`" class="ns-section-card__title select-none">
                    {{ props.title }}
                </h2>
                <slot name="header-meta" />
            </div>
            <span
                v-if="statusInHeadResolved && !slots['header-extra'] && props.title"
                class="ns-section-card__status ns-section-card__status--head"
                :class="[`ns-section-card__status--${props.statusTone}`, {'is-visible': props.statusText !== ''}]"
                role="status"
                aria-live="polite"
            >
                {{ props.statusText }}
            </span>
            <div v-if="slots['header-extra']" class="ns-section-card__extra">
                <slot name="header-extra" />
            </div>
        </div>
        <div class="ns-section-card__body">
            <slot />
        </div>
        <div v-if="slots.actions" class="ns-section-card__foot" :style="footStyle">
            <div class="ns-section-card__foot-inner">
                <slot name="actions" />
                <span
                    v-if="!statusInHeadResolved"
                    class="ns-section-card__status"
                    :class="[`ns-section-card__status--${props.statusTone}`, {'is-visible': props.statusText !== ''}]"
                    role="status"
                    aria-live="polite"
                >
                    {{ props.statusText }}
                </span>
            </div>
        </div>
    </section>
</template>

<style scoped>
.ns-section-card {
    container-type: inline-size;
    border-radius: var(--radius-panel);
    background-color: var(--panel-surface);
}

.ns-section-card--default {
    padding: 28px 32px;
}

.ns-section-card--spacious {
    padding: 36px 32px;
}

.ns-section-card--list {
    padding: 8px 32px;
}

.ns-section-card--list:has(.ns-section-card__foot) {
    padding-bottom: 24px;
}

.ns-section-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-sm);
    padding-bottom: 16px;
    margin-bottom: 20px;
    border-bottom: var(--border-w) solid var(--divider);
}

.ns-section-card__title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
}

.ns-section-card__title {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-section-card__extra {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    margin-right: -10px;
}

.ns-section-card__body {
    min-width: 0;
}

.ns-section-card__foot {
    margin-top: 24px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--divider);
}

.ns-section-card__foot-inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding-left: var(--ns-card-actions-inset, 0px);
}

.ns-section-card__status {
    flex: 1 1 0;
    min-width: 96px;
    min-height: 1.5em;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns-section-card__status--head {
    text-align: right;
}

.ns-section-card__status.is-visible {
    opacity: 1;
}

.ns-section-card__status--neutral {
    color: var(--text-muted);
}

.ns-section-card__status--success {
    color: var(--status-success);
}

.ns-section-card__status--danger {
    color: var(--status-danger);
}

@container (max-width: 560px) {
    .ns-section-card__foot-inner {
        padding-left: 0;
    }
}

@container ns-shell (max-width: 720px) {
    .ns-section-card--default {
        padding: 20px;
    }

    .ns-section-card--spacious {
        padding: 24px 20px;
    }

    .ns-section-card--list {
        padding: 4px 20px;
    }

    .ns-section-card--list:has(.ns-section-card__foot) {
        padding-bottom: 18px;
    }

    .ns-section-card__extra {
        margin-right: -8px;
    }
}
</style>
