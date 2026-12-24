<script setup lang="ts">
/** 写前简报（同名 .md）：动笔之前这一章的秘密、在场的人、称谓、伏笔与决策，能整份复制给写手。 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {Button, Field, NumberInput, Textarea} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {BriefNote, BriefView} from "../../beats/chapter-loop";
import {failureText} from "../../page-shell";
import {usePlotText} from "../../text";
import ChapterLoopRow from "./ChapterLoopRow.vue";

defineOptions({name: "ChapterBrief"});

const props = defineProps<{
    view: BriefView | null;
    outline: string;
    targetWords: number;
    /** 拼好以后剧情、细纲或字数又变过。 */
    outdated: boolean;
    busy: boolean;
    failure: CanonFailure | null;
    open: boolean;
}>();
const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "update:outline", outline: string): void;
    (event: "update:targetWords", words: number): void;
    (event: "generate"): void;
}>();

const text = usePlotText();

const status = computed(() => {
    if (props.busy) return text("loop.brief.busy");
    if (props.failure !== null) return failureText(props.failure, text);
    if (props.view === null) return text("loop.brief.none");
    return text(props.outdated ? "loop.brief.outdated" : "loop.brief.ready");
});
const tone = computed(() => (props.busy ? "info" : props.failure !== null || props.outdated ? "warning" : "muted"));

/** 还没拼过时展开就是细纲与字数；拼过以后收在“调整”里。 */
const adjusting = ref(false);
const showInputs = computed(() => props.view === null || adjusting.value);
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

const BLOCK_KEY = {secrets: "loop.brief.secrets", people: "loop.brief.people", scene: "loop.brief.scene", address: "loop.brief.address", foreshadow: "loop.brief.foreshadow", decisions: "loop.brief.decisions", reader: "loop.brief.reader"} as const;
const NOTE_KEY = {
    "nbook.plot.brief.noPresentation": "loop.brief.noPresentation",
    "nbook.plot.brief.noSceneConditions": "loop.brief.noSceneConditions",
    "nbook.plot.brief.payoffWithheld": "loop.brief.payoffWithheld",
    "nbook.plot.instruction.flashbackMismatch": "loop.brief.flashbackMismatch",
} as const satisfies Readonly<Record<BriefNote["code"], string>>;
const noteText = (note: BriefNote): string => text(NOTE_KEY[note.code], {names: note.names.join(text("fmt.list"))});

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
    <ChapterLoopRow
        :label="text('loop.brief.title')"
        :status="status"
        :tone="tone"
        :busy="props.busy"
        :open="props.open"
        expandable
        data-chapter-brief
        :data-brief-state="props.busy ? 'busy' : props.failure !== null ? 'failed' : props.view === null ? 'none' : props.outdated ? 'outdated' : 'ready'"
        @update:open="emit('update:open', $event)"
    >
        <template #action>
            <Button v-if="props.view === null || props.outdated || props.failure !== null" size="xs" variant="accent" :loading="props.busy" data-brief-generate @click="emit('generate')">{{ text(props.view === null ? "loop.brief.generate" : "loop.brief.regenerate") }}</Button>
            <Button v-else size="xs" variant="ghost" :icon-class="COPY[copied].icon" data-brief-copy :data-copied="copied" @click="copy">{{ text(COPY[copied].key) }}</Button>
        </template>

        <template v-if="props.view !== null">
            <ul v-if="props.view.notes.length > 0 || props.view.omitted.length > 0" class="cb-notes">
                <li v-for="(note, index) in props.view.notes" :key="index" :data-brief-note="note.code">{{ noteText(note) }}</li>
                <li v-if="props.view.omitted.length > 0" data-brief-omitted>{{ text("loop.brief.omitted", {names: props.view.omitted.join(text("fmt.list"))}) }}</li>
            </ul>
            <section v-for="(block, index) in props.view.blocks" :key="index" class="cb-block" :data-brief-block="block.key">
                <h4 class="cb-title">{{ text(BLOCK_KEY[block.key]) }}<span v-if="block.part !== null" class="cb-part">{{ block.part }}</span></h4>
                <ul class="cb-items">
                    <li v-for="(item, at) in block.items" :key="at">
                        <p v-if="item.name !== null" class="cb-name">{{ item.name }}</p>
                        <p v-if="item.text !== ''" class="cb-text">{{ item.text }}</p>
                    </li>
                </ul>
            </section>
            <Button class="cb-adjust" size="xs" variant="subtle" :aria-expanded="adjusting" data-brief-adjust @click="adjusting = !adjusting">{{ text(adjusting ? "loop.brief.adjustDone" : "loop.brief.adjust") }}</Button>
        </template>

        <!-- 排在最后：拼好以后由上面那个按钮打开，要紧挨着它。 -->
        <div v-if="showInputs" class="cb-inputs" data-brief-inputs>
            <Field size="sm" :label="text('loop.brief.outline')">
                <Textarea :model-value="props.outline" size="sm" autosize :min-rows="3" :max-rows="10" :maxlength="20000" data-brief-outline @update:model-value="emit('update:outline', $event)" />
            </Field>
            <Field size="sm" layout="inline" :label="text('loop.brief.targetWords')">
                <NumberInput class="cb-words" :model-value="words" size="sm" :min="String(MIN_WORDS)" :max="String(MAX_WORDS)" step="500" data-brief-words @update:model-value="setWords" />
            </Field>
        </div>
    </ChapterLoopRow>
</template>

<style scoped>
.cb-inputs {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.cb-adjust + .cb-inputs {
    margin-top: 12px;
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
    margin-bottom: 14px;
    color: color-mix(in srgb, var(--status-warning) 72%, var(--text-main));
    font-size: var(--text-xs);
    line-height: 1.6;
}
.cb-block + .cb-block {
    margin-top: 16px;
}
.cb-title {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 0 0 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}
.cb-part {
    font-weight: var(--weight-normal);
}
.cb-items {
    display: flex;
    flex-direction: column;
    gap: 7px;
}
.cb-name,
.cb-text {
    margin: 0;
    overflow-wrap: anywhere;
    line-height: 1.6;
    user-select: text;
}
.cb-name {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}
.cb-text {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: pre-line;
}
.cb-adjust {
    margin-top: 12px;
}
</style>
