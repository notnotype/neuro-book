<script setup lang="ts">
/** 候选稿（同名 .md）：正在写时跟着模型一个字一个字出来；写好后看一稿，和上一稿比改了哪里，留住的原句换成楷体。 */
import {computed, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import {Button, Select, Spinner} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";

import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import {tierOf, usable} from "../chapters";
import {draftView, foldDraft} from "../draft-view";
import type {DraftText, WritingSession} from "../session";
import {useWritingText} from "../text";

const props = defineProps<{session: WritingSession; handle: WorkflowRunHandle}>();

const text = useWritingText();
const draft = computed(() => props.session.draft(props.handle));
const shown = computed(() => draft.value.shown.value);
const summary = computed(() => props.handle.summary.value);

/* ---------- 版本 ---------- */

const versions = computed<SelectOption[]>(() => (summary.value?.snapshots ?? []).map((snapshot) => {
    const rolledBack = !usable(snapshot);
    return {
        value: snapshot.snapshotId,
        label: rolledBack ? text("draft.rolledBack", {label: snapshot.label}) : snapshot.parentSnapshotId === null ? text("draft.first", {label: snapshot.label}) : snapshot.label,
        ...(rolledBack ? {tone: "warning" as const} : {iconClass: "i-lucide-file-text"}),
    };
}));

/** 只跟着选中的那一稿重读：运行的摘要一直在推，候选本身写好就不变。 */
const loaded = shallowRef<{readonly id: string; readonly after: DraftText; readonly before: DraftText | null} | null>(null);
const failed = ref(false);
let request = 0;

async function read(): Promise<void> {
    const mine = ++request;
    failed.value = false;
    const snapshot = shown.value;
    if (snapshot === null) {
        loaded.value = null;
        return;
    }
    const [after, before] = await Promise.all([draft.value.read(snapshot.snapshotId), snapshot.parentSnapshotId === null ? null : draft.value.read(snapshot.parentSnapshotId)]);
    if (mine !== request) return;
    if (after === null) failed.value = true;
    else loaded.value = {id: snapshot.snapshotId, after, before};
}
watch(() => shown.value?.snapshotId, () => void read(), {immediate: true});
onBeforeUnmount(() => {
    request += 1;
});

const view = computed(() => (loaded.value === null ? null : draftView(loaded.value.before?.text ?? null, loaded.value.after.text, loaded.value.after.keeps)));
const unfolded = ref<ReadonlySet<number>>(new Set());
watch(loaded, () => {
    unfolded.value = new Set();
});
const blocks = computed(() => {
    const paragraphs = view.value?.paragraphs ?? [];
    // 没有可比的，或一处没改：没有“改动附近”可言，整稿照写。
    return view.value === null || view.value.changes === 0 ? paragraphs.map((paragraph, index) => ({kind: "paragraph" as const, index, paragraph})) : foldDraft(paragraphs);
});
const facts = computed(() => {
    const current = view.value;
    if (current === null || loaded.value === null) return [];
    return [
        ...(loaded.value.before === null ? [] : [current.changes === 0 ? text("draft.same") : text("draft.changes", {count: current.changes})]),
        ...(current.keeps > 0 ? [text("draft.keeps", {count: current.keeps})] : []),
        // 审校没核全、有处没修成，或修到上限还有硬伤：运行照样是“已完成”，不写出来作者会以为审过了。直写的本来就不审，不说。
        ...(shown.value?.status === "needs_review" && tierOf(summary.value?.flow ?? "") !== "fast" ? [text("draft.needsReview")] : []),
    ];
});

/* ---------- 正在写 ---------- */

/** 还没有任何一稿时，画面就是模型正在写的字；审校与修补的输出不是稿子，不在这里画。 */
const writing = computed(() => {
    if (shown.value !== null || summary.value?.state !== "running") return null;
    return [...props.handle.live.value.values()].at(-1)?.text ?? "";
});
</script>

<template>
    <section class="draft" data-writing-draft :data-version="shown?.label">
        <header v-if="versions.length > 0" class="draft__head">
            <div v-if="versions.length > 1" class="draft__versions">
                <Select size="sm" :model-value="shown?.snapshotId ?? ''" :options="versions" :aria-label="text('draft.versions')" data-writing-versions @update:model-value="(id: string) => draft.show(id)" />
            </div>
            <span v-else class="draft__only">{{ versions[0]!.label }}</span>
            <p class="draft__facts"><span v-for="fact in facts" :key="fact">{{ fact }}</span></p>
        </header>
        <div v-if="failed" class="draft__state">
            <span>{{ text("draft.failed") }}</span>
            <Button size="sm" @click="read">{{ text("draft.retry") }}</Button>
        </div>
        <div v-else-if="view !== null && shown !== null" class="draft__text">
            <template v-for="block in blocks" :key="block.index">
                <button
                    v-if="block.kind === 'fold' && !unfolded.has(block.index)"
                    type="button"
                    class="draft__fold nb-ui-focus-ring-inset"
                    data-writing-fold
                    @click="unfolded = new Set([...unfolded, block.index])"
                >{{ text("draft.folded", {count: block.count}) }}</button>
                <template v-else>
                    <p v-for="(paragraph, offset) in block.kind === 'fold' ? view.paragraphs.slice(block.index, block.index + block.count) : [block.paragraph]" :key="offset" :data-changed="paragraph.changed ? '' : undefined">
                        <template v-for="(piece, index) in paragraph.pieces" :key="index">
                            <del v-if="piece.mark === 'del'">{{ piece.text }}</del>
                            <component :is="piece.mark === 'add' ? 'ins' : 'span'" v-else :class="piece.keep ? 'draft__keep' : undefined">{{ piece.text }}</component>
                            <!-- 两边的词连接符让小印跟着原句走，后面的句号也不单独掉到下一行。 -->
                            <template v-if="piece.sealed">&#8288;<span class="draft__seal" :title="text('draft.keepTitle')">{{ text("draft.keep") }}</span>&#8288;</template>
                        </template>
                    </p>
                </template>
            </template>
        </div>
        <div v-else-if="writing !== null && writing !== ''" class="draft__text draft__text--live" aria-live="off" data-writing-live>
            <p v-for="(line, index) in writing.split('\n').filter((item) => item.trim() !== '')" :key="index">{{ line }}</p>
        </div>
        <div v-else-if="writing !== null || shown !== null" class="draft__state"><Spinner size="sm" show-label :label="text(writing === null ? 'draft.loading' : 'draft.writing')" /></div>
    </section>
</template>

<style scoped>
.draft {
    min-width: 0;
}

.draft__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
    padding: var(--space-3) var(--space-2);
}

.draft__versions {
    flex: none;
    min-width: 148px;
    max-width: 260px;
}

.draft__only {
    font-weight: var(--weight-medium);
}

.draft__facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-5);
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.draft__state {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    min-height: 96px;
    color: var(--text-secondary);
}

.draft__text {
    max-width: 42em;
    margin-inline: auto;
    padding: var(--space-5) var(--space-6) var(--space-7);
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-display));
    font-size: var(--text-lg);
    line-height: 1.9;
    overflow-wrap: anywhere;
}

.draft__text p {
    margin: 0 0 0.75em;
    white-space: pre-wrap;
}

.draft__text--live p:last-child::after {
    display: inline-block;
    width: 2px;
    height: 1.05em;
    margin-inline-start: 2px;
    background: var(--accent-main);
    content: "";
    vertical-align: text-bottom;
}

.draft del,
.draft ins {
    border-radius: 2px;
    text-decoration: none;
    box-decoration-break: clone;
}

.draft del {
    background: color-mix(in srgb, var(--status-danger) 16%, transparent);
    color: var(--text-secondary);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--status-danger) 70%, transparent);
}

.draft ins {
    background: color-mix(in srgb, var(--status-success) 22%, transparent);
}

/* 中文不用斜体：留住的原句换楷体。这个字体变量只有 nbook 主题声明，别的主题退到系统楷体。 */
.draft__keep {
    font-family: var(--font-emphasis, "Kaiti SC", "STKaiti", "KaiTi", serif);
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
    box-decoration-break: clone;
}

.draft__seal {
    display: inline-grid;
    width: 1.5em;
    height: 1.5em;
    place-items: center;
    margin-inline: 0.25em;
    border-radius: 3px;
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text, var(--accent-main));
    font-family: var(--font-emphasis, "Kaiti SC", "STKaiti", "KaiTi", serif);
    font-size: 0.62em;
    line-height: 1;
    vertical-align: 0.2em;
    white-space: nowrap;
}

.draft__fold {
    display: block;
    width: 100%;
    min-height: 28px;
    margin: 0 0 0.75em;
    padding-inline: var(--space-5);
    border: 0;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    text-align: center;
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.draft__fold:hover {
    color: var(--text-main);
}
</style>
