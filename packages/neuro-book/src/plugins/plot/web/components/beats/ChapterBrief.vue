<script setup lang="ts">
/** 发给写手的内容，也就是写前简报（同名 .md）：这一章的注释、秘密、在场的人、称谓、伏笔与决策，能整份复制。 */
import {computed, onBeforeUnmount, ref, useId, watch} from "vue";

import {Button, Field, NumberInput, Textarea} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {BriefNote, BriefRow, BriefView} from "../../beats/chapter-loop";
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

const status = computed(() => {
    if (props.busy) return text("loop.brief.busy");
    if (props.view === null) return "";
    return text(props.outdated ? "loop.brief.outdated" : "loop.brief.whole");
});
/** 收着的时候只说它是什么：点开总是照现在的拼，“不是最新的”那时没有意义。 */
const meta = computed(() => (props.busy ? text("loop.brief.busy") : props.failure !== null ? text("loop.brief.failed") : props.open && props.view !== null && props.outdated ? text("loop.brief.outdated") : text("loop.brief.what")));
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

const BLOCK_KEY = {notes: "loop.brief.notes", previous: "loop.brief.previous", secrets: "loop.brief.secrets", people: "loop.brief.people", scene: "loop.brief.scene", address: "loop.brief.address", foreshadow: "loop.brief.foreshadow", decisions: "loop.brief.decisions", reader: "loop.brief.reader"} as const;
const NOTE_KEY = {
    "nbook.plot.brief.noPresentation": "loop.brief.noPresentation",
    "nbook.plot.brief.payoffWithheld": "loop.brief.payoffWithheld",
    "nbook.plot.instruction.flashbackMismatch": "loop.brief.flashbackMismatch",
} as const satisfies Readonly<Record<BriefNote["code"], string>>;
const noteText = (note: BriefNote): string => text(NOTE_KEY[note.code], {names: note.names.join(text("fmt.list"))});

const [READER, WHO] = [
    {knows: "loop.brief.readerKnows", suspects: "loop.brief.readerSuspects", misbelieves: "loop.brief.readerMisbelieves", unaware: "loop.brief.readerUnaware"},
    {knows: "loop.brief.whoKnows", suspects: "loop.brief.whoSuspects", misbelieves: "loop.brief.whoMisbelieves", unaware: "loop.brief.whoUnaware"},
] as const;
const factText = ({who, degree, believes}: (BriefRow & {kind: "secret"})["facts"][number]): string =>
    who === null ? text(READER[degree]) : believes === undefined ? text(WHO[degree], {who}) : text("loop.brief.whoBelieves", {who, what: believes});
/** 一行：打头说的是谁、哪件事，后面跟着一串短的；下面另起的几行。 */
function lineOf(row: BriefRow): {readonly name: string | null; readonly facts: ReadonlyArray<{readonly text: string; readonly wrong: boolean}>; readonly lines: readonly string[]} {
    const plain = (words: string) => ({text: words, wrong: false});
    switch (row.kind) {
        case "secret": return {name: row.name, facts: row.facts.map((fact) => ({text: factText(fact), wrong: fact.degree === "misbelieves"})), lines: row.lines};
        case "person": return {name: row.name, facts: [], lines: row.lines};
        case "address": return {name: null, facts: [plain(text("loop.brief.calls", {who: row.person, name: row.write}))], lines: []};
        case "foreshadow": return {name: row.name, facts: [plain(row.what)], lines: row.detail === null ? [] : [row.detail]};
        case "reader": return {name: row.what, facts: [plain(text(READER[row.degree]))], lines: []};
        case "text": return {name: null, facts: [], lines: [row.text]};
    }
}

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
        <button type="button" class="cb-toggle nb-ui-focus-ring" :aria-expanded="props.open" :aria-controls="props.open ? id : undefined" data-brief-toggle @click="emit('update:open', !props.open)">
            <span class="cb-icon i-lucide-file-text" aria-hidden="true" /><b>{{ text("loop.brief.title") }}</b>
            <span class="cb-meta" :data-tone="props.failure !== null ? 'warn' : undefined">{{ meta }}</span>
            <span class="cb-chevron i-lucide-chevron-down" aria-hidden="true" />
        </button>
        <Transition name="nb-ui-expand"><div v-if="props.open" :id="id" class="nb-ui-expand"><div><div class="cb-body">
            <p v-if="props.failure !== null" class="cb-failure" role="alert" data-brief-failure>{{ failureText(props.failure, text) }}</p>
            <p v-if="props.view !== null || props.failure !== null" class="cb-bar">
                <span role="status">{{ status }}</span>
                <Button v-if="props.view === null || props.outdated || props.failure !== null" size="xs" variant="accent" :loading="props.busy" data-brief-generate @click="emit('generate')">{{ text(props.failure !== null ? "cheat.draftRetry" : "loop.brief.regenerate") }}</Button>
                <Button v-else size="xs" variant="subtle" class="cb-copy" :icon-class="COPY[copied].icon" data-brief-copy :data-copied="copied" @click="copy">{{ text(COPY[copied].key) }}</Button>
            </p>
            <div v-if="props.view === null && props.failure === null" class="cp-lines cb-wait" role="status" aria-busy="true"><span class="sr-only">{{ text("loop.brief.busy") }}</span></div>
            <template v-if="props.view !== null">
                <section v-if="hints.length > 0" class="cb-block" data-brief-hints>
                    <h4 class="cb-title">{{ text("loop.brief.hints") }}</h4>
                    <ul class="cb-notes"><li v-for="hint in hints" :key="hint.key" :data-brief-note="hint.key">{{ hint.text }}</li></ul>
                </section>
                <section v-for="(block, index) in props.view.blocks" :key="index" class="cb-block" :data-brief-block="block.key">
                    <h4 class="cb-title">{{ text(BLOCK_KEY[block.key]) }}<span v-if="block.part !== null" class="cb-part">{{ block.part }}</span></h4>
                    <ul class="cb-items">
                        <li v-for="(line, at) in block.items.map(lineOf)" :key="at">
                            <p v-if="line.name !== null || line.facts.length > 0" class="cb-line"><b v-if="line.name !== null">{{ line.name }}</b><template v-for="(fact, nth) in line.facts" :key="nth"><i v-if="nth > 0 || line.name !== null" aria-hidden="true">·</i><span :data-wrong="fact.wrong ? '' : undefined">{{ fact.text }}</span></template></p>
                            <p v-for="(words, nth) in line.lines" :key="nth" class="cb-text">{{ words }}</p>
                        </li>
                    </ul>
                </section>
            </template>
            <Button v-if="props.view !== null || props.failure !== null" class="cb-adjust" size="xs" variant="subtle" :aria-expanded="adjusting" data-brief-adjust @click="adjusting = !adjusting">{{ text(adjusting ? "loop.brief.adjustDone" : "loop.brief.adjust") }}</Button>
            <!-- 排在最后：由上面那个按钮打开，要紧挨着它。 -->
            <Transition name="nb-ui-expand"><div v-if="adjusting" class="nb-ui-expand"><div><div class="cb-inputs" data-brief-inputs>
                <Field size="sm" :label="text('loop.brief.outline')">
                    <Textarea :model-value="props.outline" size="sm" autosize :min-rows="3" :max-rows="10" :maxlength="20000" data-brief-outline @update:model-value="emit('update:outline', $event)" />
                </Field>
                <Field size="sm" layout="inline" :label="text('loop.brief.targetWords')">
                    <NumberInput class="cb-words" :model-value="words" size="sm" :min="String(MIN_WORDS)" :max="String(MAX_WORDS)" step="500" data-brief-words @update:model-value="setWords" />
                </Field>
            </div></div></div></Transition>
        </div></div></div></Transition>
    </section>
</template>

<style scoped>
.cb {
    overflow: hidden;
}

.cb-toggle {
    display: flex;
    width: 100%;
    height: 38px;
    align-items: center;
    gap: 7px;
    padding: 0 12px;
    border-radius: inherit;
    color: var(--text-secondary);
    font-size: 12px;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.cb-toggle:hover {
    background: var(--cp-wash);
}

.cb-toggle > b {
    flex: none;
    color: var(--text-main);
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

.cb-chevron {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.cb[data-open] .cb-chevron {
    transform: rotate(180deg);
}

.cb-body {
    padding: 10px 12px 12px;
    border-top: 1px solid var(--cp-line);
}

.cb-bar {
    display: flex;
    min-height: 24px;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 9px;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1.5;
}

.cb-failure {
    margin-bottom: 6px;
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.55;
}

.cb-wait {
    margin: 2px 0;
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
.cb-notes,
.cb-items {
    margin: 0;
    padding: 0;
    list-style: none;
}
.cb-notes {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.55;
}
.cb-block + .cb-block {
    margin-top: 11px;
}

.cb-block[data-brief-block="notes"] .cb-text,
.cb-block[data-brief-block="previous"] .cb-text {
    font-family: var(--font-emphasis, "KaiTi", "STKaiti", "Kaiti SC", serif);
    font-size: 13px;
}
.cb-title {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 0 0 3px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
}
.cb-part {
    font-weight: var(--weight-normal);
}
.cb-items {
    display: flex;
    flex-direction: column;
    gap: 5px;
}
.cb-line,
.cb-text {
    margin: 0;
    overflow-wrap: anywhere;
    line-height: 1.55;
    user-select: text;
}
.cb-line {
    color: var(--text-secondary);
    font-size: 12px;
}
.cb-line > b {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}
.cb-line > i {
    margin-inline: 5px;
    color: var(--text-muted);
    font-style: normal;
}
.cb-line > [data-wrong] {
    color: var(--status-warning);
}
.cb-copy {
    flex: none;
}
.cb-text {
    color: var(--text-secondary);
    font-size: 12px;
    white-space: pre-line;
}
.cb-adjust {
    margin-top: 12px;
}
</style>
