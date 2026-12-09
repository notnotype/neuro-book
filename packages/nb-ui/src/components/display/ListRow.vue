<script setup lang="ts">
const props = withDefaults(defineProps<{
    interactive?: boolean;
    bleed?: boolean;
    divider?: boolean;
}>(), {
    interactive: false,
    bleed: false,
    divider: false,
});

const emit = defineEmits<{
    (e: "activate"): void;
}>();

defineSlots<{
    default?: () => unknown;
    subtitle?: () => unknown;
    meta?: () => unknown;
    actions?: () => unknown;
}>();
</script>

<template>
    <div
        class="nb-list-row"
        role="listitem"
        :data-interactive="props.interactive ? '' : undefined"
        :data-bleed="props.bleed ? '' : undefined"
        :data-divider="props.divider ? '' : undefined"
    >
        <!-- 可点时整行都是点击区：主区的按钮用伪元素铺满整行，行末操作（z-index 更高）浮在它上面，点操作不触发 activate。 -->
        <component :is="props.interactive ? 'button' : 'div'" :type="props.interactive ? 'button' : undefined" class="nb-list-row__main" @click="props.interactive && emit('activate')">
            <span class="nb-list-row__title"><slot /></span>
            <span v-if="$slots.subtitle" class="nb-list-row__subtitle"><slot name="subtitle" /></span>
        </component>
        <div v-if="$slots.meta || $slots.actions" class="nb-list-row__side">
            <span v-if="$slots.meta" class="nb-list-row__meta"><slot name="meta" /></span>
            <span v-if="$slots.actions" class="nb-list-row__actions"><slot name="actions" /></span>
        </div>
    </div>
</template>

<style scoped>
/* 主区 14rem 是“放得下一行”的下限：窄到放不下主区加右列时，右列与操作换到第二行靠右。 */
.nb-list-row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-5);
    padding: var(--space-5) 0;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

/* 外扩：留白与外边距等量互抵，字的位置不变，只有底色向两侧长出去。 */
.nb-list-row[data-bleed] {
    margin-inline: calc(var(--space-4) * -1);
    padding-inline: var(--space-4);
}

.nb-list-row[data-divider]:not(:last-child) {
    border-bottom: var(--border-w, 1px) solid var(--divider);
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
}

.nb-list-row[data-interactive]:hover {
    background: var(--overlay-item-active);
}

.nb-list-row__main {
    display: flex;
    flex: 1 1 14rem;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    padding: 0;
    color: var(--text-main);
    text-align: left;
}

button.nb-list-row__main {
    cursor: pointer;
    outline: none;
}

button.nb-list-row__main::after {
    content: "";
    position: absolute;
    inset: 0;
}

/* 焦点线画在整行上：按钮自己只占主区，铺满整行的是伪元素。 */
.nb-list-row[data-interactive]:has(.nb-list-row__main:focus-visible) {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
}

.nb-list-row__title {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.nb-list-row__subtitle {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.nb-list-row__side {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-4);
    margin-left: auto;
}

.nb-list-row__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* 只抬高操作区：右列（时间、状态）留在点击伪元素下面，点它们也是点这一行。 */
.nb-list-row__actions {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
</style>
