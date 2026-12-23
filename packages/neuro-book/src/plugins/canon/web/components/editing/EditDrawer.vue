<script setup lang="ts">
/**
 * 条目页右侧的编辑与溯源抽屉（同名 .md）：改一个值、看它的来历都在这里，从右边浮出来，不推开、不挤窄条目页上的卡片。建在 nb-ui
 * `SidePanel` 的悬浮外观上：非模态、页面照常能看能滚，Esc 与“关闭”收起，焦点回到打开它的值由宿主负责（宿主按路径找回按钮）。
 * 上半是编辑（默认插槽，放 `ConfirmBar` 的抽屉排法），下半是来历（`ledger` 插槽，放 `OriginList`）。
 */
import {IconButton, SidePanel} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    open: boolean;
    /** 字段的显示名：抽屉的标题与读屏名。 */
    title: string;
    /** 标题上面一行：这个值属于哪个条目的哪个模块（“星瑕 · 人物”）；空时不写。 */
    kicker?: string;
    /** 有没保存的改动：标题后一个警告色圆点。 */
    dirty?: boolean;
    /** 来历一共几步；还没读完、没有来历时为 null，不写。 */
    steps?: number | null;
}>(), {kicker: "", dirty: false, steps: null});

const emit = defineEmits<{
    /** 点了“关闭”或在抽屉里按 Esc（编辑器自己处理过的 Esc 不算）：宿主决定放弃编辑、收起。 */
    (event: "close"): void;
    /** 收起完成、内容已卸载。 */
    (event: "closed"): void;
}>();

defineSlots<{
    /** 编辑：输入、意图与影响、取消与保存。只看来历时不给。 */
    default?(): unknown;
    /** 来历。 */
    ledger?(): unknown;
}>();

const text = useCanonText();
</script>

<template>
    <SidePanel
        :open="props.open"
        :label="text('drawer.label', {label: props.title})"
        floating
        width="460px"
        :inset="12"
        content-class="edit-drawer canon-sheet-tone"
        data-edit-drawer
        @update:open="(value: boolean) => value || emit('close')"
        @closed="emit('closed')"
    >
        <header class="edit-drawer__head">
            <div class="min-w-0 flex-1">
                <p v-if="props.kicker !== ''" class="edit-drawer__kicker">{{ props.kicker }}</p>
                <div class="flex min-w-0 items-center gap-2">
                    <h2 class="edit-drawer__title" :title="props.title" data-drawer-title>{{ props.title }}</h2>
                    <span class="edit-drawer__dirty" :class="props.dirty ? 'edit-drawer__dirty--on' : ''" :data-drawer-dirty="props.dirty ? '' : undefined" aria-hidden="true" />
                </div>
            </div>
            <IconButton size="sm" icon-class="i-lucide-x" :aria-label="text('drawer.close')" :title="text('drawer.close')" data-drawer-close @click="emit('close')" />
        </header>
        <div class="edit-drawer__scroll">
            <div v-if="$slots.default" class="edit-drawer__edit">
                <slot />
            </div>
            <section v-if="$slots.ledger" class="edit-drawer__ledger" :aria-label="text('drawer.origin')" data-drawer-ledger>
                <h3 class="edit-drawer__ledger-title">{{ text("drawer.origin") }}<span v-if="props.steps !== null" class="edit-drawer__steps">{{ text("origin.steps", {count: props.steps}) }}</span></h3>
                <slot name="ledger" />
            </section>
        </div>
    </SidePanel>
</template>

<style scoped>
/*
 * 抽屉的面由 SidePanel 的悬浮外观给（材质层，主题决定玻璃还是实心）；页头下一条发丝线；编辑在面上，来历是往上叠一层的
 * 浅纸（层级轴，`--bg-subtle` 混进面里），靠明度分开。
 */
.edit-drawer__head {
    display: flex;
    flex: 0 0 auto;
    align-items: flex-start;
    gap: 12px;
    border-bottom: var(--border-w) solid var(--divider);
    padding: 18px 20px 12px 24px;
}
.edit-drawer__kicker {
    margin: 0 0 2px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.edit-drawer__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: var(--weight-strong);
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
}
/* 没保存的改动：圆点从中心长出、缩回（同编辑器标签的未保存标记），占位不变。 */
.edit-drawer__dirty {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
    opacity: 0;
    transform: scale(0.4);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}
.edit-drawer__dirty--on {
    opacity: 1;
    transform: none;
}
@media (prefers-reduced-motion: reduce) {
    .edit-drawer__dirty {
        transform: none;
    }
}
.edit-drawer__scroll {
    display: flex;
    min-height: 0;
    flex: 1 1 auto;
    flex-direction: column;
    overflow-y: auto;
}
.edit-drawer__edit {
    flex: 0 0 auto;
    padding: 16px 24px 20px;
}
.edit-drawer__ledger {
    flex: 1 0 auto;
    padding: 16px 24px 24px;
    background: color-mix(in srgb, var(--bg-subtle) 70%, transparent);
}
.edit-drawer__ledger-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin: 0 0 4px;
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}
.edit-drawer__steps {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
}
</style>
