<script setup lang="ts">
/** 一条作者注释（同名 .md）：平时是一张暖色的小笺，改的时候字在原地变成框。 */
import {computed, nextTick, onMounted, useTemplateRef, watch} from "vue";

import {motionMs} from "@notnotype/nb-ui/composables";

import {OUTLINE_NOTE_MAX} from "../../../shared/declarations";
import type {NoteCard} from "../../beats/chapter-outline-view";
import {isComposing} from "../../beats/composing";
import {noteDirty} from "../../beats/use-outline-notes";
import type {OpenNote} from "../../beats/use-outline-notes";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterNoteSlip"});

const props = withDefaults(defineProps<{
    /** 存着的那一条；正新写着的为 null。 */
    card: NoteCard | null;
    /** 正写着、正改着的，或刚存下还没读回来的。 */
    draft?: OpenNote | null;
    /** 新写的挂在整章上：抬头写明，别的都挨着它说的那一处。 */
    whole?: boolean;
    /** 每次换一个对象，光标就到框里来。 */
    called?: object | null;
    busy?: boolean;
    failure?: string | null;
    blocked?: string | null;
}>(), {draft: null, whole: false, called: null, busy: false, failure: null, blocked: null});
const emit = defineEmits<{edit: []; remove: []; typing: [text: string]; save: []; cancel: []}>();

const text = usePlotText();
const editing = computed(() => props.draft !== null && props.draft.stored === undefined);
const words = computed(() => props.draft?.text ?? props.card?.text ?? "");
const theirs = computed(() => props.draft?.theirs ?? null);
/** 把写到的、不能给写手的词切出来画线；长的先认，“对策委员会”里不再认出“委员会”。 */
const pieces = computed((): readonly {readonly text: string; readonly kept: boolean}[] => {
    const marks = props.card?.id === undefined || props.draft !== null ? [] : [...(props.card.kept?.words ?? [])].sort((a, b) => b.length - a.length);
    let rest: readonly {readonly text: string; readonly kept: boolean}[] = [{text: words.value, kept: false}];
    for (const mark of marks) rest = rest.flatMap((piece) => (piece.kept ? [piece] : piece.text.split(mark).flatMap((part, at) => [...(at === 0 ? [] : [{text: mark, kept: true}]), ...(part === "" ? [] : [{text: part, kept: false}])])));
    return rest;
});

const root = useTemplateRef<HTMLElement>("root");
const box = useTemplateRef<HTMLTextAreaElement>("box");
/** 细纲页与展开的节拍里各画着一份，藏着的那一份拿不到焦点。 */
function reach(): void {
    if (props.called === null) return;
    void nextTick(() => {
        if (box.value === null || box.value.offsetParent === null) return;
        box.value.focus({preventScroll: true});
        box.value.setSelectionRange(box.value.value.length, box.value.value.length);
        root.value?.scrollIntoView({block: "nearest"});
    });
}
/** 长到头才知道有多高：正写着的整张都要看得见，不留一半在底栏后面。 */
function settle(): void {
    const at = root.value;
    if (at?.contains(document.activeElement) === true) at.scrollIntoView({block: "nearest", behavior: motionMs(at, "--motion-move") > 0 ? "smooth" : "auto"});
}
defineExpose({settle});
onMounted(reach);
watch(() => props.called, reach);

/** 框收掉以后焦点别掉到页面上：存下的回到这一条，放弃新写的回到打开它的那枚按钮。 */
function after(act: () => void): void {
    const home = root.value?.closest("[data-note-home]") ?? null;
    const held = root.value?.contains(document.activeElement) === true;
    act();
    if (held) void nextTick(() => {
        if (document.activeElement !== document.body && root.value?.contains(document.activeElement) === true) return;
        const back = root.value?.isConnected === true && !editing.value ? root.value.querySelector<HTMLElement>("[data-note-edit]") : home?.querySelector<HTMLElement>("[data-note-open]");
        back?.focus({preventScroll: true});
    });
}
watch(editing, (now, before) => {
    if (before && !now && root.value?.contains(document.activeElement) === true) after(() => undefined);
}, {flush: "pre"});
function onKey(event: KeyboardEvent): void {
    if (isComposing(event)) return;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        emit("save");
    } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        // 写了字的不跟着 Esc 没了，要丢由“取消”丢。
        if (props.draft === null || !noteDirty(props.draft)) after(() => emit("cancel"));
        else root.value?.focus({preventScroll: true});
    }
}
/** 点字进去改；在选字时不算。 */
function onBody(): void {
    if (props.blocked === null && props.draft === null && (document.getSelection()?.isCollapsed ?? true)) emit("edit");
}
</script>

<template>
    <div ref="root" class="cns" tabindex="-1" :data-editing="editing ? '' : undefined" :data-withheld="props.card?.kept != null ? '' : undefined" :data-note="props.card?.id ?? ''">
        <p class="cns-head">
            <span class="cns-pen i-lucide-pen-line" aria-hidden="true" /><b>{{ text("cheat.note.title") }}</b>
            <span v-if="props.card?.kept != null" class="cns-kept" :title="props.card.kept.why" data-note-kept><span class="i-lucide-eye-off" aria-hidden="true" />{{ text("cheat.note.kept") }}</span>
            <span v-if="props.card?.origin != null || props.whole" class="cns-origin" :title="props.card?.origin ?? undefined">{{ props.card?.origin ?? text("cheat.note.whole") }}</span>
            <span v-if="!editing" class="cns-acts">
                <button type="button" class="cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-note-edit @click="emit('edit')">{{ text("cheat.edit") }}</button>
                <button type="button" class="cp-hit nb-ui-focus-ring" data-tone="danger" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-note-remove @click="emit('remove')">{{ text("cheat.note.removeShort") }}</button>
            </span>
        </p>
        <textarea
            v-if="editing"
            ref="box"
            class="cns-text cns-box"
            rows="2"
            :value="words"
            :maxlength="OUTLINE_NOTE_MAX"
            :placeholder="text('cheat.note.placeholder')"
            :aria-label="text('cheat.note.title')"
            :aria-invalid="props.failure !== null || undefined"
            data-note-text
            @input="emit('typing', ($event.target as HTMLTextAreaElement).value)"
            @keydown="onKey"
        />
        <p v-else class="cns-text" data-note-body @click="onBody"><template v-for="(piece, at) in pieces" :key="at"><span v-if="piece.kept" class="cns-word">{{ piece.text }}</span><template v-else>{{ piece.text }}</template></template></p>
        <p v-if="!editing && props.card?.kept != null && props.card.kept.words.length === 0 && props.draft === null" class="cns-why" data-note-why>{{ props.card.kept.why }}</p>
        <Transition name="nb-ui-expand" @after-enter="settle">
            <div v-if="editing" class="nb-ui-expand"><div>
                <p v-if="theirs !== null" class="cns-theirs" data-note-theirs><b>{{ text("cheat.clashThere") }}</b>{{ theirs }}</p>
                <p v-if="props.failure !== null" class="cns-failure" role="alert" data-note-failure>{{ props.failure }}</p>
                <p class="cns-foot">
                    <button type="button" class="cp-hit nb-ui-focus-ring" data-note-cancel @click="after(() => emit('cancel'))">{{ text(theirs === null ? "cheat.addBeatCancel" : "cheat.keepTheirs") }}</button>
                    <button type="button" class="cp-hit nb-ui-focus-ring" data-main :disabled="words.trim() === '' || props.blocked !== null" :aria-disabled="props.busy || undefined" :aria-busy="props.busy || undefined" :title="props.blocked ?? 'Ctrl+Enter'" data-note-save @click="emit('save')">{{ text(theirs === null ? "cheat.note.save" : "cheat.keepMine") }}</button>
                </p>
            </div></div>
        </Transition>
    </div>
</template>

<style scoped>
.cns {
    padding: 7px 10px 8px;
    border-radius: var(--radius-control);
    background: var(--cp-note);
    box-shadow: inset 0 0 0 1px var(--cp-note-line);
    font-size: 11px;
    outline: none;
    scroll-margin-block: 14px;
    transition: background-color var(--motion-fast);
}

.cns[data-withheld] {
    background: color-mix(in srgb, var(--status-danger) 7%, var(--cp-note));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-danger) 24%, transparent);
}

.cns:hover {
    background: var(--cp-note-hover);
}

.cns[data-withheld]:hover {
    background: color-mix(in srgb, var(--status-danger) 10%, var(--cp-note));
}

.cns-head {
    display: flex;
    min-height: 18px;
    align-items: center;
    gap: 5px;
    margin-bottom: 3px;
    color: var(--text-muted);
}

.cns-head > b {
    flex: none;
    font-weight: 500;
}

.cns-pen {
    width: 11px;
    height: 11px;
    flex: none;
    opacity: 0.75;
}

.cns-origin {
    min-width: 0;
    color: var(--text-muted);
    font-size: 10.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cns-kept {
    display: inline-flex;
    height: 18px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
    font-size: 10px;
    font-weight: 500;
    white-space: nowrap;
}

.cns-kept > .i-lucide-eye-off {
    width: 10px;
    height: 10px;
}

.cns-acts {
    display: inline-flex;
    flex: none;
    gap: 2px;
    margin-inline-start: auto;
    opacity: 0;
    transition: opacity var(--motion-fast);
}

.cns:hover .cns-acts,
.cns:focus-within .cns-acts {
    opacity: 1;
}

.cns-acts > button {
    height: 20px;
    padding: 0 5px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 10.5px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cns-acts > button:hover:not(:disabled) {
    background: var(--bg-panel);
    color: var(--text-main);
}

.cns-acts > button[data-tone="danger"]:hover:not(:disabled) {
    color: var(--status-danger);
}

/* 作者自己写给写法的话，用克制 12.5px 楷体，严格小于 13.5px 细纲正文。 */
.cns-text {
    color: var(--text-secondary);
    font-family: var(--font-emphasis, "KaiTi", "STKaiti", "Kaiti SC", serif);
    font-size: 12.5px;
    line-height: 1.62;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

p.cns-text {
    cursor: text;
}

/* 框的字和平时在同一处，只在外面多一圈。 */
.cns-box {
    display: block;
    width: calc(100% + 12px);
    margin: -4px -6px 0;
    padding: 4px 6px;
    border: 0;
    border-radius: 6px;
    background: var(--bg-input);
    color: var(--text-main);
    outline: 1.4px solid var(--status-warning);
    field-sizing: content;
    overflow: hidden;
    resize: none;
}

.cns-word {
    color: var(--text-main);
    text-decoration: underline wavy var(--status-danger);
    text-underline-offset: 2px;
}

.cns-why,
.cns-failure {
    margin-top: 5px;
    padding-top: 5px;
    border-top: 1px dashed color-mix(in srgb, var(--status-danger) 24%, transparent);
    color: var(--status-danger);
    font-size: 11.5px;
    line-height: 1.45;
}

.cns-failure {
    margin-top: 6px;
}

.cns-theirs {
    margin-top: 7px;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
}

.cns-theirs > b {
    margin-inline-end: 6px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
}

.cns-foot {
    display: flex;
    justify-content: flex-end;
    gap: 5px;
    padding: 7px 0 1px;
}

.cns-foot > button {
    height: 24px;
    padding: 0 9px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 11.5px;
    transition: background-color var(--motion-fast), opacity var(--motion-fast);
}

.cns-foot > button:hover:not(:disabled) {
    background: var(--cp-wash);
}

.cns-foot > button[data-main] {
    background: var(--status-warning);
    color: var(--text-inverse);
    font-weight: 500;
}

.cns-foot > button[data-main]:hover:not(:disabled) {
    background: color-mix(in srgb, var(--status-warning) 90%, var(--text-main));
}

.cns-foot > button:disabled {
    opacity: 0.5;
}

/* 手指没有悬停：平时就看得见。 */
@media (hover: none), (pointer: coarse) {
    .cns-acts {
        opacity: 1;
    }
}
</style>
