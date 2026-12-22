<script setup lang="ts">
/**
 * “全部模块”分页里的一张活页卡（同名 .md）：一个模块一张，按这个模块的版式画（与它自己的分页同一份读取、同一个渲染器），值只读；
 * 点一个值交给宿主在右侧抽屉里看来历、改。右上角“版式”与“单独看”切到这个模块的分页（前者直接进编辑版式）。
 */
import {computed} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon";
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {ComponentViewContext} from "../../component-views";
import {failureText} from "../../failures";
import type {TagKit} from "../../tag-kit";
import {useCanonText} from "../../text";
import {useWorldRead} from "../../use-reads";
import type {CanonWorld} from "../../world";
import EntryText from "../text/EntryText.vue";
import type {EntryTextBlock} from "../text/entry-text";

const props = withDefaults(defineProps<{
    world: CanonWorld;
    entry: string;
    namespace: string;
    /** 模块类型的显示名（“人物”“数值”）。 */
    label: string;
    iconClass: string;
    /** 这个模块的字段数：标题旁弱色写“N 项”。 */
    fields: number;
    position: ReadPosition;
    mode: "actual" | "planned";
    /** 字段旁的“第 N 章改过”（同条目页）。 */
    marks?: Readonly<Record<string, string>>;
    tags?: TagKit | null;
    viewContext?: ((type: string) => ComponentViewContext | null) | null;
    /** 写不了版式的原因；非空时“版式”不可用、悬停写它。 */
    layoutReason?: string;
}>(), {marks: () => ({}), tags: null, viewContext: null, layoutReason: ""});

const emit = defineEmits<{
    /** 点了一个值（`placeKey`）：宿主在抽屉里打开它的来历。 */
    (event: "value", place: string): void;
    (event: "entry", id: string): void;
    /** “单独看”：切到这个模块的分页。 */
    (event: "focus"): void;
    /** “版式”：切到这个模块的分页并进编辑版式。 */
    (event: "layout"): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
const port = useText();
const read = useWorldRead(props.world, "layout", () => ({entry: props.entry, namespace: props.namespace, position: props.position, mode: props.mode}));
const layout = computed(() => {
    const data = read.value?.data;
    return data === undefined || data === null || "unavailable" in data ? null : data;
});
const blocks = computed(() => (layout.value?.blocks ?? []) as readonly EntryTextBlock[]);
const failure = computed((): string => {
    const state = read.value;
    if (state === null) return "";
    if (state.data !== undefined && state.data !== null && "unavailable" in state.data) return text("layoutEdit.unavailable");
    return state.data === undefined && state.error !== null ? text("layoutEdit.failed", {reason: port.t(failureText(state.error).text)}) : "";
});
const headingId = `module-card-${props.namespace}`;
</script>

<template>
    <section class="module-card" :aria-labelledby="headingId" :data-module-card="props.namespace">
        <header class="module-card__head">
            <span class="module-card__badge" aria-hidden="true"><span :class="props.iconClass" class="size-3.5" /></span>
            <h2 :id="headingId" class="module-card__title">{{ props.label }}</h2>
            <span class="module-card__meta">{{ text("overview.fields", {count: props.fields}) }}</span>
            <span class="flex-1" />
            <Button size="sm" variant="ghost" :disabled="props.layoutReason !== ''" :title="props.layoutReason || text('overview.layoutFor', {module: props.label})" :aria-label="text('overview.layoutFor', {module: props.label})" data-module-card-layout @click="emit('layout')">
                <span class="i-lucide-code-xml size-3.5" aria-hidden="true" /><span class="module-card__action">{{ text("overview.layout") }}</span>
            </Button>
            <Button size="sm" variant="ghost" :title="text('overview.focusFor', {module: props.label})" :aria-label="text('overview.focusFor', {module: props.label})" data-module-card-focus @click="emit('focus')">
                <span class="i-lucide-maximize-2 size-3.5" aria-hidden="true" /><span class="module-card__action">{{ text("overview.focus") }}</span>
            </Button>
        </header>
        <div class="module-card__body">
            <p v-if="layout === null && failure === ''" role="status" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
            <div v-else-if="layout === null" role="alert" class="flex items-center gap-2 text-[length:var(--text-sm)] text-[var(--status-warning)]">
                <span class="min-w-0 flex-1">{{ failure }}</span>
                <Button size="sm" variant="ghost" @click="emit('retry')">{{ text("world.retry") }}</Button>
            </div>
            <p v-else-if="blocks.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("layoutEdit.empty") }}</p>
            <EntryText
                v-else
                :blocks="blocks"
                :self="props.entry"
                :marks="props.marks"
                :tags="props.tags"
                :view-context="props.viewContext"
                @value="(place: string) => emit('value', place)"
                @entry="(id: string) => emit('entry', id)"
            />
        </div>
    </section>
</template>

<style scoped>
/*
 * 一张活页卡 = 一个模块：压在条目页的面上往上叠一层（层级轴），浅纸色加一圈发丝软边，不画左边色条、不加阴影；卡头与正文之间
 * 只靠留白，不画分隔线。
 */
.module-card {
    min-width: 0;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
}
.module-card__head {
    container-type: inline-size;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 12px 4px 16px;
}
.module-card__badge {
    display: inline-flex;
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
}
.module-card__title {
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    white-space: nowrap;
}
.module-card__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
/* 手机宽的编辑区里两个按钮只剩图标（名字在悬停提示与读屏名里），卡头不把页面撑出横向滚动。 */
@container (max-width: 22rem) {
    .module-card__action {
        display: none;
    }
}
.module-card__body {
    padding: 4px 16px 16px;
}
</style>
