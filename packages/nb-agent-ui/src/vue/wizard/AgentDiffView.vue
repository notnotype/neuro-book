<script setup lang="ts">
/**
 * 审批向导内使用的文本 Diff 视图（原 nb-ui `DiffView` 下沉至此；纯文本算法仍来自 `@notnotype/nb-ui/diff`）。
 * 面向长篇写作：采用出版正文字体与柔和增删底色，隐藏内部 URI 前缀（完整地址放悬停提示）。
 */
import {computed, nextTick, ref, watch} from "vue";

import {diffRows, foldRows, hunkTexts} from "@notnotype/nb-ui/diff";
import type {DiffHunk, DiffPiece, DiffRow} from "@notnotype/nb-ui/diff";
import {useUiText} from "@notnotype/nb-ui/text-port";

import {useAgentText} from "../host";
import {formatDisplayAddress} from "./display-address";

const props = withDefaults(defineProps<{
    before: string;
    after: string;
    label?: string;
    foldContext?: number;
    /** 嵌在向导卡内部时去掉重复外边框，直接融进暖浅底面（去卡里套卡）。 */
    embedded?: boolean;
}>(), {
    label: "",
    foldContext: 2,
    embedded: false,
});

defineSlots<{
    actions?: (scope: {hunk: DiffHunk; beforeText: string; afterText: string}) => unknown;
}>();

const mode = defineModel<"inline" | "split">("mode", {default: "inline"});

const text = useUiText();
const {t: agentT} = useAgentText();
const result = computed(() => diffRows(props.before, props.after));
const groups = computed(() => foldRows(result.value.rows, props.foldContext));
const unchanged = computed(() => result.value.hunks.length === 0);
const displayLabel = computed(() => formatDisplayAddress(props.label));
const hunkScopes = computed(() => result.value.hunks.map((hunk) => ({hunk, ...hunkTexts(result.value.rows, hunk.index)})));
const modeOptions = computed((): readonly {readonly value: "inline" | "split"; readonly label: string}[] => [
    {value: "inline", label: text("diffView.inline")},
    {value: "split", label: text("diffView.split")},
]);
const modesRef = ref<HTMLElement | null>(null);

function onModeKeydown(event: KeyboardEvent): void {
    let next: "inline" | "split" | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") next = mode.value === "inline" ? "split" : "inline";
    else if (event.key === "Home") next = "inline";
    else if (event.key === "End") next = "split";
    else return;
    event.preventDefault();
    mode.value = next;
    void nextTick(() => {
        modesRef.value?.querySelector<HTMLButtonElement>(`[data-diff-mode="${next}"]`)?.focus();
    });
}

const openFolds = ref(new Set<number>());
const openRows = ref(new Set<number>());
watch(result, () => {
    openFolds.value = new Set();
    openRows.value = new Set();
});

function endsHunk(index: number): boolean {
    const row = result.value.rows[index]!;
    return row.hunk !== null && result.value.rows[index + 1]?.hunk !== row.hunk;
}

function piecesOf(row: DiffRow, side: "left" | "right", index: number): DiffPiece[] {
    const pieces = row[side] ?? [];
    return openRows.value.has(index) ? pieces.map(({text: pieceText, mark}) => ({text: pieceText, mark})) : pieces;
}
</script>

<template>
    <div class="nb-diff" :class="{'is-embedded': props.embedded}" :data-mode="mode">
        <div class="nb-diff__bar">
            <span v-if="displayLabel !== ''" class="nb-diff__label" :title="props.label">{{ displayLabel }}</span>
            <span v-if="unchanged" class="nb-diff__note">{{ text("diffView.unchanged") }}</span>
            <span v-else class="nb-diff__stat">
                <b class="nb-diff__added">+{{ result.stat.added }}</b>
                <b class="nb-diff__removed">−{{ result.stat.removed }}</b>
            </span>
            <span class="nb-diff__spacer" />
            <div ref="modesRef" class="nb-diff__modes" role="radiogroup" :aria-label="text('diffView.mode')" @keydown="onModeKeydown">
                <button
                    v-for="option in modeOptions"
                    :key="option.value"
                    type="button"
                    role="radio"
                    class="nb-diff__mode-btn nb-ui-focus-ring"
                    :class="{'is-active': mode === option.value}"
                    :aria-checked="mode === option.value"
                    :tabindex="mode === option.value ? 0 : -1"
                    :data-diff-mode="option.value"
                    @click="mode = option.value"
                >
                    <span class="nb-diff__mode-label" :data-label="option.label">{{ option.label }}</span>
                </button>
            </div>
        </div>
        <div v-if="!unchanged" class="nb-diff__cols" aria-hidden="true">
            <span class="nb-diff__col-head nb-diff__col-head--left">{{ agentT("wizard.diff.original") }}</span>
            <span class="nb-diff__col-head">{{ agentT("wizard.diff.proposed") }}</span>
        </div>
        <div class="nb-diff__rows">
            <template v-for="group in groups" :key="group.start">
                <button
                    v-if="group.type === 'fold' && !openFolds.has(group.start)"
                    type="button"
                    class="nb-diff__fold nb-ui-focus-ring-inset"
                    @click="openFolds.add(group.start)"
                >
                    {{ text("diffView.foldedLines", {count: group.rows.length}) }}
                </button>
                <template v-else>
                    <template v-for="(row, offset) in group.rows" :key="group.start + offset">
                        <div class="nb-diff__row" :data-kind="row.kind">
                            <div v-for="side in (['left', 'right'] as const)" :key="side" class="nb-diff__cell" :data-side="side" :data-empty="row[side] === null ? 'true' : undefined">
                                <template v-if="row[side] !== null">
                                    <span class="nb-diff__prefix" aria-hidden="true">{{ row.kind === "same" ? " " : side === "left" ? "−" : "+" }}</span>
                                    <span class="nb-diff__text">
                                        <template v-for="(piece, index) in piecesOf(row, side, group.start + offset)" :key="index">
                                            <button
                                                v-if="piece.folded !== undefined"
                                                type="button"
                                                class="nb-diff__chars nb-ui-focus-ring-inset"
                                                @click="openRows.add(group.start + offset)"
                                            >{{ text("diffView.foldedChars", {count: piece.folded}) }}</button>
                                            <del v-else-if="piece.mark && side === 'left'">{{ piece.text }}</del>
                                            <ins v-else-if="piece.mark">{{ piece.text }}</ins>
                                            <template v-else>{{ piece.text }}</template>
                                        </template>
                                    </span>
                                </template>
                            </div>
                        </div>
                        <div v-if="$slots.actions && endsHunk(group.start + offset)" class="nb-diff__actions">
                            <slot name="actions" :hunk="hunkScopes[row.hunk!]!.hunk" :before-text="hunkScopes[row.hunk!]!.beforeText" :after-text="hunkScopes[row.hunk!]!.afterText" />
                        </div>
                    </template>
                </template>
            </template>
        </div>
    </div>
</template>

<style scoped>
.nb-diff {
    container-type: inline-size;
    min-width: 0;
    overflow: clip;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--surface-elevated, var(--panel-surface));
    font-family: var(--font-prose, var(--font-ui));
    font-size: var(--text-sm);
    line-height: 1.78;
}

.nb-diff.is-embedded {
    border: 0;
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
}

.nb-diff__bar {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding: 4px 12px;
    border-bottom: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 68%, transparent);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
}

.nb-diff__cols {
    display: none;
    border-bottom: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 55%, transparent);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1.4;
    user-select: none;
}

.nb-diff__col-head {
    padding: 4px 14px;
}

.nb-diff__col-head--left {
    border-right: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 68%, transparent);
}

.nb-diff__rows {
    padding-block: 4px;
}

.nb-diff__label {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-diff__stat {
    display: inline-flex;
    flex-shrink: 0;
    gap: 6px;
    font-variant-numeric: tabular-nums;
}

.nb-diff__stat b {
    font-weight: var(--weight-medium);
}

.nb-diff__added {
    color: var(--status-success);
}

.nb-diff__removed {
    color: var(--status-danger);
}

.nb-diff__note {
    flex-shrink: 0;
}

.nb-diff__spacer {
    flex: 1;
}

/* 无底槽独立浮起切换：直接排开，选中块白纸浮起，文字按粗体预留宽防止挪位。 */
.nb-diff__modes {
    display: none;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
}

.nb-diff__mode-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    padding: 0 8px;
    border: var(--border-w, 1px) solid transparent;
    border-radius: calc(var(--radius-control) - 4px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.nb-diff__mode-btn:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.nb-diff__mode-btn.is-active {
    border-color: color-mix(in srgb, var(--text-main) 10%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.nb-diff__mode-label {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}

.nb-diff__mode-label::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
    user-select: none;
}

.nb-diff__cell {
    display: flex;
    padding: 4px 14px;
    color: var(--text-secondary);
}

.nb-diff__row[data-kind="same"] .nb-diff__cell[data-side="left"],
.nb-diff__cell[data-empty] {
    display: none;
}

.nb-diff__prefix {
    flex-shrink: 0;
    width: 1ch;
    margin-right: 8px;
    opacity: 0.42;
    font-family: var(--font-ui);
    user-select: none;
}

.nb-diff__text {
    min-width: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.nb-diff__row:not([data-kind="same"]) .nb-diff__cell[data-side="left"]:not([data-empty]) {
    background: var(--diff-del-bg);
    color: var(--text-main);
}

.nb-diff__row:not([data-kind="same"]) .nb-diff__cell[data-side="right"]:not([data-empty]) {
    background: var(--diff-add-bg);
    color: var(--text-main);
}

.nb-diff__cell[data-side="left"] .nb-diff__prefix {
    color: var(--status-danger);
}

.nb-diff__cell[data-side="right"] .nb-diff__prefix {
    color: var(--status-success);
}

.nb-diff del,
.nb-diff ins {
    text-decoration: none;
}

.nb-diff__row[data-kind="change"] del {
    padding: 0 2px;
    border-radius: 3px;
    background: var(--diff-del-mark);
    color: color-mix(in srgb, var(--status-danger) 72%, var(--text-main));
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--status-danger) 48%, transparent);
    text-decoration-thickness: 1px;
}

.nb-diff__row[data-kind="change"] ins {
    padding: 0 2px;
    border-radius: 3px;
    background: var(--diff-add-mark);
    color: color-mix(in srgb, var(--status-success) 78%, var(--text-main));
}

.nb-diff__chars {
    margin: 0 2px;
    padding: 0 5px;
    border: 0;
    border-radius: var(--radius-tag);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    background: var(--bg-subtle);
    color: var(--text-muted);
    cursor: pointer;
}

.nb-diff__chars:hover {
    color: var(--text-main);
}

.nb-diff__fold {
    display: block;
    width: 100%;
    padding: 3px 12px;
    border: 0;
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    text-align: left;
    cursor: pointer;
}

.nb-diff__fold:hover {
    color: var(--text-main);
}

.nb-diff__actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    padding: 3px 10px;
    border-bottom: var(--border-w, 1px) solid var(--divider);
}

@container (min-width: 580px) {
    .nb-diff__modes {
        display: inline-flex;
    }

    [data-mode="split"] .nb-diff__cols {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }

    [data-mode="split"] .nb-diff__row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }

    [data-mode="split"] .nb-diff__row[data-kind="same"] .nb-diff__cell[data-side="left"],
    [data-mode="split"] .nb-diff__cell[data-empty] {
        display: flex;
    }

    [data-mode="split"] .nb-diff__cell[data-empty] {
        background: color-mix(in srgb, var(--text-main) 2%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    }

    [data-mode="split"] .nb-diff__cell[data-side="left"] {
        border-right: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 68%, transparent);
    }
}
</style>
