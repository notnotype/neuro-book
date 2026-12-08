<script setup lang="ts">
/**
 * 通用分节卡片（对齐账号站 AccountSection.vue）：
 * 暖白面板底、无外框描边、标题行定高、底部操作区带固定状态槽。
 */
import {useSlots} from "vue";

const props = withDefaults(
    defineProps<{
        /** 锚点 id，用于左导航滚动定位与高亮监听。 */
        id: string;
        /** 分节标题。 */
        title: string;
        /** 常驻状态槽文案（空时仍保留占位，零位移）。 */
        statusText?: string;
        /** 状态语调。 */
        statusTone?: "neutral" | "success" | "danger";
    }>(),
    {
        statusText: "",
        statusTone: "neutral",
    },
);

const slots = useSlots();
</script>

<template>
    <section
        :id="`shell-section-${props.id}`"
        class="ns-section-card"
        :aria-labelledby="`shell-section-${props.id}-title`"
        :data-shell-section="props.id"
    >
        <div class="ns-section-card__head">
            <h2 :id="`shell-section-${props.id}-title`" class="ns-section-card__title select-none">
                {{ props.title }}
            </h2>
            <div v-if="slots['header-extra']" class="ns-section-card__extra">
                <slot name="header-extra" />
            </div>
        </div>
        <div class="ns-section-card__body">
            <slot />
        </div>
        <div v-if="slots.actions" class="ns-section-card__foot">
            <slot name="actions" />
            <span
                class="ns-section-card__status"
                :class="[`ns-section-card__status--${props.statusTone}`, {'is-visible': props.statusText !== ''}]"
                role="status"
                aria-live="polite"
            >
                {{ props.statusText }}
            </span>
        </div>
    </section>
</template>

<style scoped>
.ns-section-card {
    scroll-margin-top: var(--space-7);
    padding: 20px 24px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-section-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-height: var(--control-h-sm);
    margin-bottom: var(--space-5);
}

.ns-section-card__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.ns-section-card__extra {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
}

.ns-section-card__body {
    min-width: 0;
}

.ns-section-card__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-5);
    margin-top: var(--space-6);
}

.ns-section-card__status {
    flex: 1 1 0;
    min-width: 120px;
    min-height: 1.5em;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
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

@container (max-width: 720px) {
    .ns-section-card {
        padding: var(--space-6);
    }
}
</style>
