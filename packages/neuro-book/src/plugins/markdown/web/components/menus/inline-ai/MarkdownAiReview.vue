<script setup lang="ts">
/** 改写框边写边看、写完对照的那一张（同名 .md）。 */
import {DRAFT_ATOM} from "@notnotype/nb-markdown/editor";
import type {InlineDraftPart, InlineDraftRun} from "@notnotype/nb-markdown/editor";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {computed, h, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";
import type {FunctionalComponent} from "vue";

import {INLINE_INSTRUCTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";

const props = defineProps<{
    kind: "rewrite" | "insert";
    streaming: boolean;
    /** 正在写时写在头上的要求。 */
    request: string;
    /** 要画的稿，一段一项（`InlineDraftView.lines`）。 */
    lines: ReadonlyArray<readonly InlineDraftRun[]>;
    /** 稿里的段落收下以后算正文：段首空两格开着时，这里也照样空（`InlineDraftView.prose`）。 */
    prose: boolean;
    /** 此刻是第几版，从 1 起。 */
    version: number;
    versions: number;
    /** 几处改动里留着几处；写新稿时不看。 */
    accepted: number;
    total: number;
    /** 新稿有多少字（写新稿时显示）。 */
    length: number;
    cut: boolean;
    failure: InlineFailure | null;
}>();
const emit = defineEmits<{
    (event: "stop"): void;
    (event: "accept"): void;
    (event: "reject"): void;
    (event: "again"): void;
    (event: "refine", instruction: string): void;
    (event: "step", by: 1 | -1): void;
    /** 改一处的取舍；`accepted` 为假是保留原文。 */
    (event: "decide", hunk: number, accepted: boolean): void;
    (event: "settings", failure: InlineFailure): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");
const refinement = ref("");
/** 只看采纳后的样子，不标改动。 */
const plain = ref(false);
const stat = computed(() => {
    if (props.kind === "insert") return text("ai.statInsert", {count: props.length});
    if (props.total === 0) return text("ai.same");
    if (props.total === 1) return text(props.accepted === 1 ? "ai.statOne" : "ai.statKept");
    return text("ai.stat", {accepted: props.accepted, total: props.total});
});
const acceptable = computed(() => props.kind === "insert" || props.accepted > 0);

/** 一截字：心声用楷体；图片、表情这类放不进来的画一个小图标占位。 */
const Pieces: FunctionalComponent<{parts: readonly InlineDraftPart[]}> = ({parts}) => parts.flatMap((part) => part.text.split(DRAFT_ATOM).flatMap((piece, index) => [
    ...(index === 0 ? [] : [h("span", {class: "markdown-ai-review__atom i-lucide-image", "aria-hidden": "true"})]),
    ...(piece === "" ? [] : [part.emphasis ? h("em", piece) : piece]),
]));
Pieces.props = ["parts"];

/** 同一处取舍可能断成几截（一句里改了几个地方）：读屏与键盘只认头一截，点哪一截都行。 */
const heads = computed(() => {
    const seen = new Set<number>();
    return new Set(props.lines.flat().filter((run) => run.hunk !== null && !seen.has(run.hunk) && seen.add(run.hunk)));
});

const root = useTemplateRef<HTMLElement>("root");
const paper = useTemplateRef<HTMLElement>("paper");
/** 刚写完：焦点还在框里（或随“停下”按钮没了）时接到“采纳”，回车就收下；作者已经点到别处时不抢。 */
watch(() => props.streaming, async (streaming) => {
    refinement.value = "";
    plain.value = false;
    const mine = root.value?.contains(document.activeElement) === true;
    await nextTick();
    if (mine) grab(streaming);
}, {flush: "pre"});
/** 替作者放过去的焦点不画圈（`data-quiet-focus`）：框刚变成结果，圈看着像已经按下。按了任何键或焦点走开就撤，键盘走回来照常画。 */
function grab(streaming: boolean): void {
    const button = root.value?.querySelector<HTMLElement>(streaming ? "[data-inline-ai-stop]" : "[data-inline-ai-accept]:not(:disabled)");
    if (button == null) return;
    const done = new AbortController();
    const loud = (): void => {
        button.removeAttribute("data-quiet-focus");
        done.abort();
    };
    button.setAttribute("data-quiet-focus", "");
    for (const name of ["keydown", "blur"]) button.addEventListener(name, loud, {signal: done.signal});
    button.focus({preventScroll: true});
}
// 从写要求的那一张换过来：输入框随它没了，焦点接到“停下”。
onMounted(() => {
    const {activeElement} = document;
    if (activeElement === null || activeElement === document.body) grab(props.streaming);
});

/** 边写边往下跟；作者往回滚去看前面写的就不跟，滚回底再接着跟。 */
let following = true;
function onPaperScroll(): void {
    const element = paper.value;
    if (element !== null && props.streaming) following = element.scrollTop + element.clientHeight >= element.scrollHeight - 8;
}
watch(() => props.lines, async () => {
    if (!props.streaming || !following) return;
    await nextTick();
    if (paper.value !== null) paper.value.scrollTop = paper.value.scrollHeight;
});
watch(() => [props.streaming, props.version] as const, async ([streaming]) => {
    following = true;
    await nextTick();
    if (paper.value === null) return;
    if (!streaming) paper.value.scrollTop = 0;
    playContentEnter(paper.value);
});

function onRefine(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    send();
}
function send(): void {
    if (refinement.value.trim() !== "") emit("refine", refinement.value);
}
</script>

<template>
    <div ref="root" class="markdown-ai-review" role="group" :aria-label="text(props.kind === 'insert' ? 'ai.reviewInsert' : 'ai.review')" :data-inline-ai-review="props.streaming ? 'streaming' : 'ready'">
        <div v-if="props.streaming" class="markdown-ai-review__head">
            <span class="i-lucide-sparkles" aria-hidden="true" />
            <span class="markdown-ai-review__request">{{ props.request.trim() === "" ? text(props.kind === "insert" ? "ai.byPlanInsert" : "ai.byPlan") : props.request }}</span>
            <span class="markdown-ai-review__busy" role="status"><span class="markdown-ai-review__dot" aria-hidden="true" />{{ text("ai.writing") }}</span>
            <Button size="sm" variant="secondary" data-inline-ai-stop @click="emit('stop')">{{ text("ai.stop") }}</Button>
        </div>
        <div ref="paper" class="markdown-ai-review__paper" :data-plain="plain ? '' : undefined" :data-prose="props.prose ? '' : undefined" data-inline-ai-draft @scroll.passive="onPaperScroll">
            <p v-for="(line, at) in props.lines" :key="at">
                <template v-for="(run, index) in line" :key="index">
                    <Pieces v-if="run.hunk === null" :parts="run.parts" />
                    <span
                        v-else
                        class="markdown-ai-review__hunk"
                        :class="{'nb-ui-focus-ring': heads.has(run)}"
                        :role="heads.has(run) ? 'checkbox' : undefined"
                        :tabindex="heads.has(run) ? 0 : undefined"
                        :aria-checked="heads.has(run) ? run.accepted : undefined"
                        :title="text(run.accepted ? 'ai.hunkReject' : 'ai.hunkAccept')"
                        :data-accepted="run.accepted"
                        :data-inline-ai-hunk="run.hunk"
                        @click="emit('decide', run.hunk, !run.accepted)"
                        @keydown.enter.prevent="emit('decide', run.hunk, !run.accepted)"
                        @keydown.space.prevent="emit('decide', run.hunk, !run.accepted)"
                    ><del v-if="run.removed.length > 0"><Pieces :parts="run.removed" /></del><ins v-if="run.added.length > 0"><Pieces :parts="run.added" /></ins></span>
                </template>
                <span v-if="props.streaming && at === props.lines.length - 1" class="markdown-ai-review__caret" aria-hidden="true" />
            </p>
            <p v-if="props.streaming && props.lines.length === 0"><span class="markdown-ai-review__caret" aria-hidden="true" /></p>
        </div>
        <template v-if="!props.streaming">
            <div class="markdown-ai-review__refine">
                <Input v-model="refinement" variant="bare" class="min-w-0 flex-1" :placeholder="text('ai.refine')" :aria-label="text('ai.refineLabel')" :maxlength="INLINE_INSTRUCTION_MAX" autocomplete="off" data-inline-ai-refine @keydown="onRefine" />
                <IconButton size="xs" icon-class="i-lucide-corner-down-left" :title="text('ai.refineSend')" :aria-label="text('ai.refineSend')" :disabled="refinement.trim() === ''" @click="send" />
            </div>
            <div class="markdown-ai-review__foot">
                <p class="markdown-ai-review__stat" role="status" data-inline-ai-stat>{{ stat }}</p>
                <p v-if="props.cut" class="markdown-ai-review__cut" data-inline-ai-cut>{{ text("ai.cut") }}</p>
                <button v-if="props.kind === 'rewrite' && props.total > 0" type="button" class="markdown-ai-review__plain nb-ui-focus-ring" :aria-pressed="plain" data-inline-ai-plain @click="plain = !plain">{{ text(plain ? "ai.showChanges" : "ai.showPlain") }}</button>
                <div v-if="props.versions > 1" class="markdown-ai-review__pager" role="group" :aria-label="text('ai.version', {at: props.version, total: props.versions})">
                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :title="text('ai.previous')" :aria-label="text('ai.previous')" :disabled="props.version <= 1" @click="emit('step', -1)" />
                    <span data-inline-ai-version>{{ props.version }}/{{ props.versions }}</span>
                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :title="text('ai.next')" :aria-label="text('ai.next')" :disabled="props.version >= props.versions" @click="emit('step', 1)" />
                </div>
                <div class="markdown-ai-review__actions">
                    <Button size="sm" variant="ghost" data-inline-ai-reject @click="emit('reject')">{{ text("ai.reject") }}</Button>
                    <Button size="sm" variant="secondary" data-inline-ai-again @click="emit('again')">{{ text("ai.again") }}</Button>
                    <Button size="sm" variant="primary" :disabled="!acceptable" data-inline-ai-accept @click="emit('accept')">{{ text("ai.accept") }}</Button>
                </div>
            </div>
            <MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" />
        </template>
    </div>
</template>

<style scoped>
.markdown-ai-review :deep([data-quiet-focus]) {
    outline-color: transparent !important;
}

.markdown-ai-review {
    display: flex;
    min-height: 0;
    flex-direction: column;
}

.markdown-ai-review > * {
    flex-shrink: 0;
}

.markdown-ai-review__head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px 2px 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.markdown-ai-review__head > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.markdown-ai-review__request {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-review__busy {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    margin-inline-end: 4px;
    color: var(--text-secondary);
}

.markdown-ai-review__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
    animation: markdown-ai-busy calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

@keyframes markdown-ai-busy {
    to {
        opacity: 0.25;
    }
}

/* 稿子用正文的字体：读起来和写进去以后一样。压不下时只有它在里面滚，按钮一直在。 */
.markdown-ai-review > .markdown-ai-review__paper {
    flex: 0 1 auto;
    min-height: 48px;
    max-height: 230px;
    overflow-y: auto;
    padding: 14px 16px 10px;
    color: var(--text-main);
    font-family: var(--markdown-paper-font, var(--font-display));
    font-size: 16.5px;
    line-height: 1.92;
    overflow-wrap: anywhere;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-review__paper p {
    margin: 0;
    white-space: pre-wrap;
}

/* 开关在控件根上（`MarkdownControl.vue`）：稿和收下以后一个样。 */
:global(.markdown-control-root[data-first-line-indent] .markdown-ai-review__paper[data-prose] p) {
    text-indent: 2em;
}

.markdown-ai-review__paper p + p {
    margin-top: 0.4em;
}

.markdown-ai-review__paper :deep(em) {
    font-family: var(--font-emphasis, KaiTi, STKaiti, "楷体", "Kaiti SC", "Noto Serif SC", serif);
    font-style: normal;
}

.markdown-ai-review__paper :deep(.markdown-ai-review__atom) {
    display: inline-block;
    width: 1em;
    height: 1em;
    margin-inline: 2px;
    color: var(--text-muted);
    vertical-align: -0.12em;
}

.markdown-ai-review__caret {
    display: inline-block;
    width: 2px;
    height: 1.05em;
    margin-inline-start: 2px;
    background: var(--accent-main);
    vertical-align: -0.15em;
    animation: markdown-ai-caret calc(var(--motion-layout) * 3.5) steps(2) infinite;
}

@keyframes markdown-ai-caret {
    50% {
        opacity: 0;
    }
}

.markdown-ai-review__hunk {
    border-radius: 4px;
    cursor: pointer;
    padding: 1px 0;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
}

.markdown-ai-review__hunk:hover {
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--accent-main) 45%, transparent);
}

.markdown-ai-review__hunk del,
.markdown-ai-review__hunk ins {
    padding: 0 1px;
    border-radius: 3px;
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
}

.markdown-ai-review__hunk del {
    background: var(--diff-del-bg);
    color: color-mix(in srgb, var(--status-danger) 78%, var(--text-main));
    text-decoration: line-through 1px;
}

.markdown-ai-review__hunk ins {
    background: var(--diff-add-bg);
}

.markdown-ai-review__hunk[data-accepted="false"] del {
    background: transparent;
    color: inherit;
    text-decoration: none;
}

.markdown-ai-review__hunk[data-accepted="false"] ins {
    background: transparent;
    color: color-mix(in srgb, var(--text-muted) 60%, transparent);
    text-decoration: line-through 1px;
}

.markdown-ai-review__paper[data-plain] [data-accepted="true"] del,
.markdown-ai-review__paper[data-plain] [data-accepted="false"] ins {
    display: none;
}

.markdown-ai-review__paper[data-plain] ins {
    background: transparent;
}

.markdown-ai-review__refine {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    margin: 0 12px 6px;
    padding: 0 4px 0 11px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-ai-review__refine:focus-within {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 46%, transparent);
}

.markdown-ai-review__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    padding: 4px 10px 10px 14px;
}

.markdown-ai-review__stat,
.markdown-ai-review__cut {
    margin: 0;
    margin-inline-end: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.markdown-ai-review__cut {
    color: var(--status-warning);
}

.markdown-ai-review__plain {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 66px;
    height: 26px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-review__plain:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.markdown-ai-review__plain[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.markdown-ai-review__pager {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-review__actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-review__dot,
    .markdown-ai-review__caret {
        animation: none;
    }
}
</style>
