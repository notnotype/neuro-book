<script setup lang="ts">
/** 粗纲那张纸（同名 .md）：一整块文字，下面列出写到的人物、物品、地点、秘密与伏笔。 */
import {computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch} from "vue";

import {DRAFT_TEXT_MAX} from "../../../shared/chapter-draft";
import type {DraftCaret} from "../../beats/chapter-draft-store";
import {namesIn} from "../../beats/chapter-items";
import type {KnownName} from "../../beats/chapter-items";
import {UNKNOWN_TINT} from "../../beats/chapter-people";
import type {PlotPerson} from "../../beats/chapter-people";
import {isComposing} from "../../beats/composing";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterDraftLeaf"});

const props = withDefaults(defineProps<{
    modelValue: string;
    names: readonly KnownName[];
    people: ReadonlyMap<string, PlotPerson>;
    /** 还没读到或不能写。 */
    disabled?: boolean;
    /** 要选中的一句（从条目的原话翻过来）；找不到时不动。换一个对象就再选一次。 */
    highlight?: {readonly text: string} | null;
    /** 上次离开时的选区：换一处画时接着用。 */
    caret?: DraftCaret | null;
}>(), {disabled: false, highlight: null, caret: null});
const emit = defineEmits<{"update:modelValue": [text: string]; "open-name": [name: KnownName]; blur: []; /** Ctrl+回车：现在就存。 */ save: []; leave: [caret: DraftCaret]}>();

const text = usePlotText();
const box = useTemplateRef<HTMLTextAreaElement>("box");
/** 一行放得下几枚；再多的翻到条目里看。 */
const FOUND_MAX = 7;
const found = computed(() => namesIn(props.modelValue, props.names));

// 只摆回选区，不抢焦点：换摆法时手还在鼠标或菜单上。
onMounted(() => {
    if (props.caret !== null) box.value?.setSelectionRange(props.caret.start, props.caret.end);
});
onBeforeUnmount(() => {
    if (box.value !== null) emit("leave", {start: box.value.selectionStart, end: box.value.selectionEnd});
});
watch(() => props.highlight, (wanted) => {
    if (wanted === null) return;
    const quote = wanted.text;
    void nextTick(() => {
        const at = props.modelValue.indexOf(quote);
        if (at < 0 || box.value === null) return;
        box.value.focus();
        box.value.setSelectionRange(at, at + quote.length);
    });
}, {immediate: true});
function onKey(event: KeyboardEvent): void {
    if (isComposing(event) || event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    emit("save");
}
const tintOf = (name: KnownName): Record<string, string> => {
    const person = props.people.get(name.entry);
    return {"--cp-person": person?.hue ?? `var(--cp-tint-${String(person?.tint ?? UNKNOWN_TINT)})`};
};
defineExpose({focus: () => box.value?.focus({preventScroll: true})});
</script>

<template>
    <div class="cdl cp-scope" data-cheat-draft>
        <textarea
            ref="box"
            class="cdl-text"
            :value="props.modelValue"
            :maxlength="DRAFT_TEXT_MAX"
            :disabled="props.disabled"
            :placeholder="text('cheat.draftPlaceholder')"
            :aria-label="text('cheat.draftLabel')"
            data-cheat-draft-text
            @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
            @keydown="onKey"
            @blur="emit('blur')"
        />
        <div v-if="found.length > 0" class="cdl-found" data-cheat-draft-names>
            <span>{{ text("cheat.draftFound") }}</span>
            <button v-for="name in found.slice(0, FOUND_MAX)" :key="name.entry" type="button" class="cdl-chip cp-hit nb-ui-focus-ring" :data-kind="name.kind" :style="tintOf(name)" :data-cheat-draft-name="name.entry" @click="emit('open-name', name)"><i v-if="name.kind === 'person'" aria-hidden="true" />{{ name.word }}</button>
            <span v-if="found.length > FOUND_MAX">{{ text("cheat.draftFoundMore", {count: found.length - FOUND_MAX}) }}</span>
        </div>
    </div>
</template>

<style scoped>
.cdl-text {
    display: block;
    width: 100%;
    min-height: 190px;
    padding: 13px 14px 12px;
    border: 0;
    border-radius: 0 0 12px 12px;
    outline: 0;
    background: transparent;
    box-shadow: none;
    caret-color: var(--accent-main);
    color: var(--text-main);
    field-sizing: content;
    font: 14px/1.75 var(--font-ui);
    overflow: hidden;
    overflow-wrap: anywhere;
    resize: none;
}

.cdl-text::placeholder {
    color: var(--text-muted);
    opacity: 0.78;
}

.cdl-found {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    padding: 7px 14px 9px;
    border-top: 1px solid var(--cp-line);
    color: var(--text-muted);
    font-size: 11.5px;
}

.cdl-chip {
    display: inline-flex;
    max-width: 100%;
    height: 20px;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    border-radius: 99px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 11.5px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cdl-chip:hover {
    background: var(--cp-wash-2);
    color: var(--text-main);
}

.cdl-chip i {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--cp-person);
}

.cdl-chip[data-kind="secret"] {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--status-warning);
}
</style>
