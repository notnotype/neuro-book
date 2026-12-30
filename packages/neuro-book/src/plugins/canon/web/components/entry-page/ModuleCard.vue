<script setup lang="ts">
/**
 * “全部模块”分页里的一节（同名 .md）：一个模块一节，按这个模块的版式画（与它自己的分页同一份读取、同一个渲染器），值只读；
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
import "../../sheet-tone.css";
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

defineSlots<{
    /** 换掉正文：只列一部分字段时（数值里没进仪带的那几项）。不给时画整张版式。 */
    default?(): unknown;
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
/** 标题前的方印：模块名的头一个字。 */
const seal = computed(() => [...props.label][0] ?? "");
const headingId = `module-card-${props.namespace}`;
</script>

<template>
    <section class="module-card" :aria-labelledby="headingId" :data-module-card="props.namespace">
        <header class="module-card__head">
            <span class="module-card__seal" aria-hidden="true">{{ seal }}</span>
            <h2 :id="headingId" class="module-card__title">{{ props.label }}</h2>
            <span class="module-card__meta">{{ text("overview.fields", {count: props.fields}) }}</span>
            <span class="flex-1" />
            <Button size="sm" variant="ghost" class="module-card__action" :title="text('overview.focusFor', {module: props.label})" :aria-label="text('overview.focusFor', {module: props.label})" data-module-card-focus @click="emit('focus')">{{ text("overview.focus") }}</Button>
            <Button size="sm" variant="ghost" class="module-card__action" :disabled="props.layoutReason !== ''" :title="props.layoutReason || text('overview.layoutFor', {module: props.label})" :aria-label="text('overview.layoutFor', {module: props.label})" data-module-card-layout @click="emit('layout')">{{ text("overview.layout") }}</Button>
        </header>
        <div class="module-card__body">
            <slot v-if="$slots.default" />
            <p v-else-if="layout === null && failure === ''" role="status" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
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
/* 一节 = 一张温润宣纸活页设定卡：浮在暖宣舞台衬底上，带柔和描边与轻纸影；卡内排布保持纯排版无嵌套卡片。 */
.module-card {
    min-width: 0;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    padding: 14px 20px 18px;
}
.module-card__head {
    display: flex;
    min-height: 36px;
    align-items: center;
    gap: 9px;
    border-bottom: var(--border-w) solid var(--divider);
    padding-bottom: 10px;
}
.module-card__seal {
    display: inline-flex;
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--border-accent);
    border-radius: 6px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
}
.module-card__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.module-card__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.module-card__action {
    flex-shrink: 0;
    color: var(--text-muted);
}
.module-card__body {
    padding-top: 12px;
}
@media (max-width: 480px) {
    .module-card {
        padding: 12px 16px 16px;
    }
}
/* 总览是拿来扫读的：版式里的字比单独看这个模块时小一号，段距收紧。 */
.module-card__body :deep(.nb-markdown) {
    --markdown-font-size: 15px;
    --markdown-line-height: 1.75;
    --markdown-block-gap: 0.7em;
}
</style>
