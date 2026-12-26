<script setup lang="ts">
/**
 * 一个版本的正文，或它与现在的对照。对照按段列：没变的段收成一行，改了的段先写那时的、再写现在的，段里改了的字另加底色。
 */
import {computed, ref, watch} from "vue";

import {diffRows, foldRows} from "@notnotype/nb-ui/diff";
import type {DiffPiece, DiffRow} from "@notnotype/nb-ui/diff";

import {useHistoryText} from "../text";
import {bodyOf} from "../versions";

const props = defineProps<{
    /** 这一版的全文。 */
    version: string;
    /** 现在的全文。 */
    now: string;
    mode: "compare" | "read";
}>();

const text = useHistoryText();

/** 整章对照放宽按字比的门槛：作者看的是自己改了哪几个字，整段标色等于没说。 */
const result = computed(() => diffRows(props.version, props.now, {maxEditRatio: 0.6, budgetMs: 250}));
const groups = computed(() => foldRows(result.value.rows, 1));
const paragraphs = computed(() => bodyOf(props.version).split("\n").filter((line) => line.trim() !== ""));

const openFolds = ref<ReadonlySet<number>>(new Set());
const openRows = ref<ReadonlySet<number>>(new Set());
watch(result, () => {
    openFolds.value = new Set();
    openRows.value = new Set();
});

const isBlank = (row: DiffRow): boolean => [...(row.left ?? []), ...(row.right ?? [])].every((piece) => piece.text.trim() === "");
const unfolded = (pieces: readonly DiffPiece[], index: number): readonly DiffPiece[] => (openRows.value.has(index) ? pieces.map(({text: value, mark}) => ({text: value, mark})) : pieces);
const plus = (set: ReadonlySet<number>, value: number): ReadonlySet<number> => new Set([...set, value]);
/** 收起的一段里有几个有字的段落。 */
const filled = (rows: readonly DiffRow[]): number => rows.filter((row) => !isBlank(row)).length;
</script>

<template>
    <div class="version-text" :data-version-text="props.mode">
        <template v-if="props.mode === 'read'">
            <p v-for="(line, index) in paragraphs" :key="index">{{ line }}</p>
        </template>
        <p v-else-if="result.hunks.length === 0" class="version-text__same" data-version-same>{{ text("window.same") }}</p>
        <template v-for="group in groups" v-else :key="group.start">
            <button
                v-if="group.type === 'fold' && !openFolds.has(group.start) && filled(group.rows) > 0"
                type="button"
                class="version-text__fold nb-ui-focus-ring-inset"
                @click="openFolds = plus(openFolds, group.start)"
            >{{ text("window.folded", {count: filled(group.rows)}) }}</button>
            <template v-for="(row, offset) in group.rows" v-else :key="group.start + offset">
                <template v-if="isBlank(row)" />
                <p v-else-if="row.kind === 'same'">
                    <template v-for="(piece, index) in unfolded(row.right ?? [], group.start + offset)" :key="index">{{ piece.text }}</template>
                </p>
                <template v-for="side in (['left', 'right'] as const)" v-else :key="side">
                    <p v-if="row[side] !== null && row[side]!.some((piece) => piece.text.trim() !== '')" class="version-text__changed" :data-side="side" :data-whole="row[side === 'left' ? 'right' : 'left'] === null ? '' : undefined">
                        <template v-for="(piece, index) in unfolded(row[side]!, group.start + offset)" :key="index">
                            <button
                                v-if="piece.folded !== undefined"
                                type="button"
                                class="version-text__chars nb-ui-focus-ring-inset"
                                :aria-label="text('window.foldedChars', {count: piece.folded})"
                                :title="text('window.foldedChars', {count: piece.folded})"
                                @click="openRows = plus(openRows, group.start + offset)"
                            >…</button>
                            <del v-else-if="piece.mark && side === 'left'">{{ piece.text }}</del>
                            <ins v-else-if="piece.mark">{{ piece.text }}</ins>
                            <template v-else>{{ piece.text }}</template>
                        </template>
                    </p>
                </template>
            </template>
        </template>
    </div>
</template>

<style scoped>
.version-text {
    box-sizing: border-box;
    width: 100%;
    max-width: 42em;
    margin-inline: auto;
    padding: 20px 24px 32px;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-display));
    font-size: var(--text-base);
    line-height: 1.9;
    overflow-wrap: anywhere;
}

.version-text p {
    margin: 0 0 0.75em;
    white-space: pre-wrap;
}

.version-text__same {
    padding-block: 32px;
    color: var(--text-muted);
    font-family: var(--font-ui);
    text-align: center;
}

.version-text__changed[data-side="left"] {
    color: var(--text-muted);
}

/* 改了的段先写那时的、紧接着写现在的：两段挨着，与上下的段落分开。 */
.version-text__changed[data-side="left"]:not([data-whole]) {
    margin-bottom: 0.2em;
}

.version-text del,
.version-text ins {
    border-radius: 2px;
    text-decoration: none;
    box-decoration-break: clone;
}

.version-text del {
    background: color-mix(in srgb, var(--status-danger) 20%, transparent);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--status-danger) 70%, transparent);
}

.version-text ins {
    background: color-mix(in srgb, var(--status-success) 22%, transparent);
}

.version-text__fold {
    display: block;
    width: 100%;
    min-height: 28px;
    margin: 4px 0 12px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    text-align: start;
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.version-text__chars {
    min-width: 24px;
    margin: 0 2px;
    border: 0;
    border-radius: 3px;
    background: var(--bg-subtle);
    color: var(--text-muted);
    font: inherit;
    line-height: 1.4;
    cursor: pointer;
}

.version-text__fold:hover,
.version-text__chars:hover {
    color: var(--text-main);
}
</style>
