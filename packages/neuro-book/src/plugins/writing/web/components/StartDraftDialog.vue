<script setup lang="ts">
/** “写这一章”窗口（同名 .md）：这一章写什么、怎么写、写多长。大纲缺省取剧情里这一章还没写的拍。 */
import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";

import {ChoiceGroup, Field, FloatingWindow, NumberInput, Textarea} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, ChoiceGroupValue} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {InlineChapterSource} from "nbook/plugins/inline-ai/shared/contracts";

import type {WritingPresetId} from "../../shared/contracts";
import type {WritingSession} from "../session";
import {useWritingText} from "../text";

const props = defineProps<{
    session: WritingSession;
    /** 剧情插件给的本章参考；没装时为 null。 */
    source: InlineChapterSource | null;
}>();

const text = useWritingText();
const port = useText();

const DEFAULT_WORDS = "3000";
const WORDS = {min: 100, max: 50_000} as const;

const opened = computed(() => props.session.dialog.value);
/** 关窗的过渡期间标题仍写着刚才那一章，不闪成空的。 */
const last = shallowRef(opened.value);
const outline = ref("");
const touched = ref(false);
const preset = ref<WritingPresetId>("fast_single");
const words = ref(DEFAULT_WORDS);
const busy = ref(false);
const failure = shallowRef<TextRef | null>(null);

const address = computed(() => last.value?.target.address ?? null);
const chapter = props.source?.open(address) ?? null;
/** 剧情里这一章还没写进正文的拍，一拍一行。 */
const suggested = computed(() => (chapter?.beats.value ?? []).filter((beat) => !beat.written).map((beat) => beat.detail).join("\n"));

/** 窗口不挡页面，写到一半可能去给另一章开窗口：作者写过的大纲按章留着，换回来还在。 */
const kept = new Map<string, string>();
/** 开始时窗口已经切到别的章、又没写成的原因：换回那一章时再写出来。 */
const refusals = new Map<string, TextRef>();
watch(opened, (next, before) => {
    if (before !== undefined && before !== null) {
        if (next !== null && touched.value) kept.set(before.target.address, outline.value);
        else kept.delete(before.target.address);
    }
    if (next === null) return;
    if (next.target.address !== last.value?.target.address) preset.value = "fast_single";
    last.value = next;
    const written = kept.get(next.target.address);
    outline.value = written ?? "";
    touched.value = written !== undefined;
    words.value = DEFAULT_WORDS;
    failure.value = refusals.get(next.target.address) ?? null;
    refusals.delete(next.target.address);
}, {immediate: true});
// 拍可能比窗口晚读到；作者动过大纲以后就不再替他填。
watch([suggested, opened], () => {
    if (opened.value !== null && !touched.value) outline.value = suggested.value;
}, {immediate: true});

const presets = computed<ChoiceGroupOption[]>(() => [
    {value: "fast_single", label: text("start.fast"), iconClass: "i-lucide-zap"},
    {value: "quality_review", label: text("start.quality"), iconClass: "i-lucide-sparkles"},
]);
function pickPreset(value: ChoiceGroupValue): void {
    if (value === "fast_single" || value === "quality_review") preset.value = value;
}
const wordCount = computed(() => (words.value.trim() === "" ? Number.NaN : Number(words.value)));
const wordsValid = computed(() => Number.isInteger(wordCount.value) && wordCount.value >= WORDS.min && wordCount.value <= WORDS.max);

let disposed = false;
onScopeDispose(() => {
    disposed = true;
});
async function submit(): Promise<void> {
    const target = opened.value?.target;
    if (target === undefined || busy.value || outline.value.trim() === "" || !wordsValid.value) return;
    busy.value = true;
    failure.value = null;
    try {
        const refused = await props.session.start(target, {outline: outline.value.trim(), preset: preset.value, targetWords: wordCount.value});
        if (disposed) return;
        if (refused === null) kept.delete(target.address);
        else if (opened.value?.target.address === target.address) failure.value = refused;
        else refusals.set(target.address, refused);
    } finally {
        busy.value = false;
    }
}
function close(): void {
    if (!busy.value) props.session.dialog.value = null;
}
</script>

<template>
    <FloatingWindow
        :open="opened !== null"
        :title="text('start.title')"
        :width="520"
        closable
        show-cancel
        :dirty="touched && outline.trim() !== ''"
        :busy="busy"
        :confirm-label="text('start.submit')"
        :confirm-disabled="outline.trim() === '' || !wordsValid"
        :status="failure === null ? '' : port.t(failure)"
        initial-focus="textarea"
        data-writing-start
        @update:open="(open: boolean) => { if (!open) close(); }"
        @confirm="submit"
    >
        <form class="start-draft" @submit.prevent="submit">
            <p class="start-draft__chapter">{{ last?.name }}</p>
            <Field :label="text('start.outline')" required>
                <Textarea :model-value="outline" autosize :min-rows="6" :max-rows="14" line-height="1.7" :maxlength="200000" :placeholder="text('start.outlinePlaceholder')" data-writing-outline @update:model-value="(value: string) => { outline = value; touched = true; }" />
            </Field>
            <div class="start-draft__row">
                <Field :label="text('start.tier')" group>
                    <ChoiceGroup :model-value="preset" :options="presets" :aria-label="text('start.tier')" data-writing-preset @update:model-value="pickPreset" />
                </Field>
                <Field class="start-draft__words" :label="text('start.words')">
                    <NumberInput v-model="words" :min="String(WORDS.min)" :max="String(WORDS.max)" step="500" :invalid="!wordsValid" data-writing-words />
                </Field>
            </div>
        </form>
    </FloatingWindow>
</template>

<style scoped>
.start-draft {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.start-draft__chapter {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    overflow-wrap: anywhere;
}

.start-draft__row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5) var(--space-7);
}

.start-draft__words {
    width: 128px;
}
</style>
