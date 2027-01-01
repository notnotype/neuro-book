<script setup lang="ts">
/** 发给写手的内容，也就是写前简报（同名 .md）：收着露出开头几行，点开是整份全文，能复制。 */
import {computed, onBeforeUnmount, ref, useId, useTemplateRef, watch} from "vue";

import {Button, Field, NumberInput, Textarea} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {BriefNote, BriefView} from "../../beats/chapter-loop";
import {useHeightFollow} from "../../beats/pane-motion";
import {failureText} from "../../page-shell";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterBrief"});

const props = withDefaults(defineProps<{
    view: BriefView | null;
    /** 写到了不能给写手的设定、原话没给的那几拍，写的是它们的原话。 */
    withheldBeats?: readonly string[];
    outline: string;
    targetWords: number;
    /** 拼好以后剧情、细纲或字数又变过。 */
    outdated: boolean;
    busy: boolean;
    failure: CanonFailure | null;
    open: boolean;
}>(), {withheldBeats: () => []});
const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "update:outline", outline: string): void;
    (event: "update:targetWords", words: number): void;
    (event: "generate"): void;
}>();

const text = usePlotText();
const id = useId();

/** 没有可看的时候，头上说在做什么；有了就一直说它是什么，重新拼时不闪。 */
const meta = computed(() => (props.view !== null ? text("loop.brief.what") : props.failure !== null ? text("loop.brief.failed") : text("loop.brief.busy")));
const count = computed(() => text("cheat.words", {count: (props.view?.text ?? "").replace(/\s+/gu, "").length}));
/** 全文按行画：标题行去掉井号、画成小标题，别的逐字照原样。复制的是原文。 */
const lines = computed(() => (props.view?.text ?? "").split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    const title = /^(#{1,6}) (.+)$/u.exec(line);
    return [{key: index, level: title === null ? null : title[1]!.length, text: title === null ? line : title[2]!}];
}));
const paper = useTemplateRef<HTMLElement>("paper");
useHeightFollow(() => props.open, () => paper.value);
const adjusting = ref(false);
/** 正在打的字数；空着、不成数时先不交出去。 */
const words = ref(String(props.targetWords));
watch(() => props.targetWords, (next) => (words.value = String(next)));
const MIN_WORDS = 1;
const MAX_WORDS = 100_000;
function setWords(value: string): void {
    words.value = value;
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isInteger(parsed) && parsed >= MIN_WORDS && parsed <= MAX_WORDS) emit("update:targetWords", parsed);
}

const NOTE_KEY = {
    "nbook.plot.brief.noPresentation": "loop.brief.noPresentation",
    "nbook.plot.brief.payoffWithheld": "loop.brief.payoffWithheld",
    "nbook.plot.instruction.flashbackMismatch": "loop.brief.flashbackMismatch",
} as const satisfies Readonly<Record<BriefNote["code"], string>>;
const noteText = (note: BriefNote): string => text(NOTE_KEY[note.code], {names: note.names.join(text("fmt.list"))});

const hints = computed(() => (props.view === null ? [] : [
    ...props.view.notes.map((note) => ({key: note.code as string, text: noteText(note)})),
    ...(props.withheldBeats.length === 0 ? [] : [{key: "beats", text: text("loop.brief.beatsKept", {beats: props.withheldBeats.map((words) => `“${words}”`).join("")})}]),
    ...(props.view.withheld.length === 0 ? [] : [{key: "notes", text: text("loop.brief.notesKept", {count: props.view.withheld.length})}]),
    ...(props.view.omitted.length === 0 ? [] : [{key: "omitted", text: text("loop.brief.omitted", {names: props.view.omitted.join(text("fmt.list"))})}]),
]));

const copied = ref<"idle" | "copied" | "failed">("idle");
let timer: ReturnType<typeof setTimeout> | undefined;
watch(() => props.view, () => (copied.value = "idle"));
onBeforeUnmount(() => clearTimeout(timer));
async function copy(): Promise<void> {
    if (props.view === null) return;
    copied.value = await navigator.clipboard.writeText(props.view.text).then(() => "copied" as const, () => "failed" as const);
    clearTimeout(timer);
    timer = setTimeout(() => (copied.value = "idle"), 1800);
}
const COPY = {idle: {key: "loop.brief.copy", icon: "i-lucide-copy"}, copied: {key: "loop.brief.copied", icon: "i-lucide-check"}, failed: {key: "loop.brief.copyFailed", icon: "i-lucide-triangle-alert"}} as const;
</script>

<template>
    <section class="cb" :data-open="props.open ? '' : undefined" data-chapter-brief :data-brief-state="props.busy ? 'busy' : props.failure !== null ? 'failed' : props.view === null ? 'none' : props.outdated ? 'outdated' : 'ready'">
        <header class="cb-head">
            <span class="cb-icon i-lucide-file-text" aria-hidden="true" /><h3>{{ text("loop.brief.title") }}</h3>
            <span class="cb-meta" :data-tone="props.view === null && props.failure !== null ? 'warn' : undefined" :data-known="props.view !== null ? '' : undefined" :title="meta" role="status">{{ meta }}</span>
            <button v-if="props.view !== null" type="button" class="cb-copy cp-hit nb-ui-focus-ring" :title="text(COPY[copied].key)" data-brief-copy :data-copied="copied" @click="copy"><span :class="COPY[copied].icon" aria-hidden="true" /><span>{{ text(COPY[copied].key) }}</span></button>
        </header>
        <div v-if="props.failure !== null || (props.open && props.outdated)" class="cb-bar">
            <p v-if="props.failure !== null" class="cb-failure" role="alert" data-brief-failure>{{ failureText(props.failure, text) }}</p>
            <p v-else role="status" data-brief-outdated>{{ text("loop.brief.outdated") }}</p>
            <Button size="xs" variant="accent" :loading="props.busy" data-brief-generate @click="emit('generate')">{{ text(props.failure !== null ? "cheat.draftRetry" : "loop.brief.regenerate") }}</Button>
        </div>
        <div v-if="props.view === null && props.failure === null" class="cp-lines cb-wait" aria-busy="true" />
        <template v-if="props.view !== null">
            <section v-if="props.open && hints.length > 0" class="cb-hints" data-brief-hints>
                <h4>{{ text("loop.brief.hints") }}</h4>
                <ul><li v-for="hint in hints" :key="hint.key" :data-brief-note="hint.key">{{ hint.text }}</li></ul>
            </section>
            <div class="cb-box">
                <div :id="id" ref="paper" class="cb-paper" data-brief-text @click="!props.open && emit('update:open', true)">
                    <p v-for="line in lines" :key="line.key" :class="line.level === null ? 'cb-line' : 'cb-part'" :data-level="line.level ?? undefined">{{ line.text }}</p>
                </div>
            </div>
            <button type="button" class="cb-toggle nb-ui-focus-ring" :aria-expanded="props.open" :aria-controls="id" data-brief-toggle @click="emit('update:open', !props.open)"><span>{{ text(props.open ? "loop.brief.close" : "loop.brief.open") }}</span><span class="cb-count">{{ count }}</span><span class="cb-chevron i-lucide-chevron-down" aria-hidden="true" /></button>
        </template>
        <div v-if="(props.open && props.view !== null) || props.failure !== null" class="cb-adjust">
            <Button size="xs" variant="subtle" :aria-expanded="adjusting" data-brief-adjust @click="adjusting = !adjusting">{{ text(adjusting ? "loop.brief.adjustDone" : "loop.brief.adjust") }}</Button>
            <!-- 排在最后：由上面那个按钮打开，要紧挨着它。 -->
            <Transition name="nb-ui-expand"><div v-if="adjusting" class="nb-ui-expand"><div><div class="cb-inputs" data-brief-inputs>
                <Field size="sm" :label="text('loop.brief.outline')">
                    <Textarea :model-value="props.outline" size="sm" autosize :min-rows="3" :max-rows="10" :maxlength="20000" data-brief-outline @update:model-value="emit('update:outline', $event)" />
                </Field>
                <Field size="sm" layout="inline" :label="text('loop.brief.targetWords')">
                    <NumberInput class="cb-words" :model-value="words" size="sm" :min="String(MIN_WORDS)" :max="String(MAX_WORDS)" step="500" data-brief-words @update:model-value="setWords" />
                </Field>
            </div></div></div></Transition>
        </div>
    </section>
</template>

<style scoped>
.cb {
    overflow: hidden;
}

.cb-head {
    display: flex;
    min-height: 38px;
    align-items: center;
    gap: 7px;
    padding: 0 8px 0 12px;
}

.cb-head > h3 {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
}

.cb-icon {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--text-muted);
}

.cb-meta {
    min-width: 0;
    flex: 1;
    color: var(--text-muted);
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cb-meta[data-tone="warn"] {
    color: var(--status-warning);
}

.cb-copy {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 11.5px;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cb-copy:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.cb-copy > :first-child {
    width: 12px;
    height: 12px;
}

.cb-copy[data-copied="copied"] {
    color: var(--accent-text);
}

.cb-copy[data-copied="failed"] {
    color: var(--status-warning);
}

.cb-bar {
    display: flex;
    min-height: 24px;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 12px 8px;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1.5;
}

.cb-bar > p {
    min-width: 0;
    margin: 0;
}

.cb-failure {
    color: var(--status-warning);
    font-size: 12px;
}

.cb-wait {
    margin: 2px 12px 12px;
}

.cb-hints {
    padding: 0 12px 10px;
}

.cb-hints > h4 {
    margin: 0 0 3px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
}

.cb-hints > ul {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.55;
    list-style: none;
}

.cb-paper {
    padding: 10px 12px 12px;
    border-top: 1px solid var(--cp-line);
    user-select: text;
}

/* 收着时露出开头几行，往下淡出：看得出下面还有，也看得出这是什么。 */
.cb:not([data-open]) .cb-paper {
    max-height: 152px;
    cursor: pointer;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, #000 55%, transparent);
    user-select: none;
}

.cb-part,
.cb-line {
    margin: 0;
    overflow-wrap: anywhere;
}

.cb-part {
    margin: 9px 0 2px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.5;
}

.cb-part[data-level="2"],
.cb-part[data-level="1"] {
    margin-top: 14px;
    color: var(--text-main);
    font-size: 12px;
}

.cb-part:first-child,
.cb-part + .cb-part {
    margin-top: 0;
}

.cb-line {
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.65;
    white-space: pre-wrap;
}

.cb-toggle {
    display: flex;
    width: 100%;
    height: 32px;
    align-items: center;
    gap: 6px;
    padding: 0 12px;
    border-top: 1px solid var(--cp-line);
    color: var(--accent-text);
    font-size: 12px;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.cb-toggle:hover {
    background: var(--cp-wash);
}

.cb-count {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}

.cb-chevron {
    width: 13px;
    height: 13px;
    margin-inline-start: auto;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.cb[data-open] .cb-chevron {
    transform: rotate(180deg);
}

.cb-adjust {
    padding: 8px 12px 12px;
}

.cb-inputs {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 12px;
}

.cb-words {
    width: 9em;
}

@container chapter-plot (max-width: 300px) {
    .cb-meta[data-known] {
        visibility: hidden;
    }
}
</style>
