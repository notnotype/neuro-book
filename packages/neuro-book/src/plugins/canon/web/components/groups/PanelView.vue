<script setup lang="ts">
/**
 * 数值的数据分页（同名 .md，docs/specs/canon/author-ui.md 输出 14）：一列值卡，选中一张，旁边是它的流水（来历）。受控：值卡、选中哪张、
 * 流水看本体还是上限、流水的各行都由宿主给。宽度不够时流水换到值卡下面。
 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {PanelCard} from "../../panel-cards";
import type {OriginRow} from "../../rows";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import OriginList from "./OriginList.vue";

const props = withDefaults(defineProps<{
    cards: readonly PanelCard[];
    /** 选中的值卡（字段路径）；没有时不写。 */
    selected?: string;
    /** 选中的卡带上限时，流水看本体（`value`）还是上限（`max`）；缺省本体。 */
    ledgerOn?: "value" | "max";
    ledger?: readonly OriginRow[];
    ledgerRemaining?: number;
    ledgerLoading?: boolean;
    ledgerFailed?: boolean;
    ledgerReason?: string;
    /** 可改的卡里显示“改”；默认 false。 */
    editing?: boolean;
    /** “改”不可用时的原因；可用时不写。 */
    editReason?: string;
}>(), {selected: undefined, ledgerOn: "value", ledger: () => [], ledgerRemaining: 0, ledgerLoading: false, ledgerFailed: false, ledgerReason: "", editing: false, editReason: ""});

const emit = defineEmits<{
    (event: "select", path: string): void;
    (event: "update:ledgerOn", on: "value" | "max"): void;
    (event: "more"): void;
    (event: "retry"): void;
    (event: "change", id: string): void;
    (event: "edit", path: string): void;
}>();

defineSlots<{
    /** 流水上面的输入（记一笔）。 */
    record?(): unknown;
    /** 值卡下面（“添加数值”）。 */
    add?(): unknown;
}>();

const text = useCanonText();
const selectedCard = computed(() => props.cards.find((card) => card.path === props.selected));
/** 流水看的是哪一项：选中的卡带上限、切到上限时是上限那一项。 */
const onCap = computed(() => props.ledgerOn === "max" && selectedCard.value?.cap?.path !== null && selectedCard.value?.cap?.path !== undefined);
const ledgerLabel = computed(() => (selectedCard.value === undefined ? "" : onCap.value ? selectedCard.value.cap!.label : selectedCard.value.label));
const percent = (ratio: number): string => `${String(Math.round(ratio * 10000) / 100)}%`;
</script>

<template>
    <div class="flex min-w-0 flex-wrap gap-6 text-[length:var(--text-sm)]" data-panel-view>
        <div class="panel-view__column w-full sm:w-52 sm:shrink-0">
            <p v-if="props.cards.length === 0" class="py-2 text-[var(--text-muted)]">{{ text("panel.empty") }}</p>
            <div v-else class="panel-view__cards" role="group" :aria-label="text('panel.cards')">
                <div v-for="card in props.cards" :key="card.path" class="panel-view__card" :class="{'panel-view__card--editing': props.editing && card.editable}">
                    <button
                        type="button"
                        :aria-pressed="props.selected === card.path"
                        class="panel-view__select nb-ui-focus-ring"
                        :data-card="card.path"
                        @click="emit('select', card.path)"
                    >
                        <span class="flex items-baseline justify-between gap-2">
                            <span class="shrink-0 text-[var(--text-secondary)]">{{ card.label }}</span>
                            <span v-if="card.mark !== null" class="min-w-0 truncate text-[length:var(--text-xs)] text-[var(--text-muted)]" :title="card.mark">{{ card.mark }}</span>
                        </span>
                        <span v-if="card.items !== undefined" class="mt-1 block">
                            <span v-for="(item, index) in card.items" :key="index" class="block">{{ item }}</span>
                        </span>
                        <span v-else class="panel-view__value" :class="card.unknown || card.incomplete ? 'text-[var(--status-warning)]' : 'text-[var(--text-main)]'">
                            <template v-if="card.cap !== undefined">{{ card.bare }}<span class="panel-view__max" :class="{'panel-view__max--active': props.selected === card.path && onCap}" data-card-max>/ {{ card.cap.display }}</span></template>
                            <template v-else>{{ card.display }}</template>
                        </span>
                        <span v-if="card.cap !== undefined && card.cap.ratio !== null" class="panel-view__bar" aria-hidden="true"><span data-card-bar :style="{width: percent(card.cap.ratio)}" /></span>
                    </button>
                    <!-- “改”在卡里右边（卡与流水之间不再悬一列按钮）；值的那一行在编辑时给它留出位置。 -->
                    <Button
                        v-if="props.editing && card.editable"
                        class="panel-view__edit"
                        size="sm"
                        variant="ghost"
                        :data-edit="card.path"
                        :disabled="props.editReason !== ''"
                        :title="props.editReason !== '' ? props.editReason : undefined"
                        :aria-label="text('edit.label', {label: card.label})"
                        @click="emit('edit', card.path)"
                    >{{ text("edit.button") }}</Button>
                </div>
            </div>
            <slot name="add" />
        </div>
        <section v-if="selectedCard !== undefined" class="min-w-[min(16rem,100%)] flex-1 basis-80">
            <header class="panel-view__ledger-head">
                <div v-if="onCap" class="panel-view__ledger-nav">
                    <button
                        type="button"
                        class="panel-view__back nb-ui-focus-ring"
                        data-ledger-switch
                        data-ledger-back
                        @click="emit('update:ledgerOn', 'value')"
                    >
                        <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                        <span>{{ selectedCard.label }}</span>
                    </button>
                    <span class="panel-view__sep" aria-hidden="true">/</span>
                    <h3 class="text-[length:var(--text-sm)] font-semibold">{{ text("panel.ledger", {label: ledgerLabel}) }}</h3>
                </div>
                <h3 v-else class="text-[length:var(--text-sm)] font-semibold">{{ text("panel.ledger", {label: ledgerLabel}) }}</h3>
                <span v-if="selectedCard.cap?.path" class="flex items-center gap-2">
                    <Button
                        v-if="props.editing && onCap"
                        size="sm"
                        variant="ghost"
                        :data-edit="selectedCard.cap.path"
                        :disabled="props.editReason !== ''"
                        :title="props.editReason !== '' ? props.editReason : undefined"
                        :aria-label="text('edit.label', {label: ledgerLabel})"
                        @click="emit('edit', selectedCard.cap.path)"
                    >{{ text("edit.button") }}</Button>
                    <button
                        v-else-if="!onCap"
                        type="button"
                        class="panel-view__drill nb-ui-focus-ring"
                        :title="text('panel.ledger', {label: selectedCard.cap.label})"
                        data-ledger-switch
                        data-ledger-enter-cap
                        @click="emit('update:ledgerOn', 'max')"
                    >
                        <span>{{ text("panel.cap") }}</span>
                        <span class="panel-view__drill-value">{{ selectedCard.cap.display }}</span>
                        <span class="i-lucide-chevron-right size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    </button>
                </span>
            </header>
            <slot name="record" />
            <OriginList :rows="props.ledger" :remaining="props.ledgerRemaining" :loading="props.ledgerLoading" :failed="props.ledgerFailed" :reason="props.ledgerReason" @more="emit('more')" @retry="emit('retry')" @change="(id: string) => emit('change', id)" />
        </section>
    </div>
</template>

<style scoped>
.panel-view__column {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}
.panel-view__cards {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}
.panel-view__card {
    position: relative;
}
.panel-view__select {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    padding: 0.625rem 0.8125rem;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 76%, transparent);
    border-radius: var(--radius-control-lg);
    background: var(--canon-inset-bg);
    text-align: left;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.panel-view__select:hover {
    border-color: var(--border-strong);
}
.panel-view__select[aria-pressed="true"] {
    border-color: var(--accent-main);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
}
/* 编辑时值的那一行右边留出“改”的位置，长的值不钻到按钮底下。 */
.panel-view__card--editing .panel-view__select {
    padding-right: 3rem;
}
.panel-view__edit {
    position: absolute;
    right: 0.375rem;
    bottom: 0.375rem;
}
.panel-view__value {
    display: block;
    margin-top: 0.125rem;
    font-family: var(--font-mono);
    font-size: var(--text-lg);
    font-variant-numeric: tabular-nums;
}
.panel-view__max {
    margin-left: 0.375em;
    font-size: var(--text-sm);
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}
.panel-view__max--active {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}
.panel-view__bar {
    display: block;
    height: 0.3125rem;
    margin-top: 0.4375rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    overflow: hidden;
}
.panel-view__bar > span {
    display: block;
    height: 100%;
    background: var(--accent-main);
    transition: width var(--motion-base) var(--ease-layout);
}
.panel-view__ledger-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-height: 2rem;
    margin-bottom: 0.5rem;
}
.panel-view__ledger-nav {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
}
.panel-view__back {
    display: inline-flex;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.25rem;
    margin-left: -0.375rem;
    padding-inline: 0.375rem;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.panel-view__back:hover,
.panel-view__back:focus-visible {
    background: var(--bg-hover);
    color: var(--text-main);
}
.panel-view__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.panel-view__drill {
    display: inline-flex;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.375rem;
    padding-inline: 0.5rem;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.panel-view__drill:hover,
.panel-view__drill:focus-visible {
    border-color: var(--border-color);
    background: var(--bg-hover);
    color: var(--text-main);
}
.panel-view__drill-value {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--text-main);
}
@media (prefers-reduced-motion: reduce) {
    .panel-view__bar > span,
    .panel-view__select,
    .panel-view__max,
    .panel-view__back,
    .panel-view__drill {
        transition: none;
    }
}
</style>
