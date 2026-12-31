<script setup lang="ts">
/** 挂在同一处的几条作者注释（同名 .md）：存着的按写下的先后，正写着的排在后面。 */
import {computed, useTemplateRef} from "vue";

import type {NoteCard} from "../../beats/chapter-outline-view";
import {ROW_MOTION} from "../../beats/pane-motion";
import type {NotePlace, OpenNote, OutlineNotes} from "../../beats/use-outline-notes";
import ChapterNoteSlip from "./ChapterNoteSlip.vue";

defineOptions({name: "ChapterNotes"});

const props = withDefaults(defineProps<{
    cards: readonly NoteCard[];
    /** 正新写着、挂在这一处的；改着的由 `notes` 按条认。 */
    fresh: readonly OpenNote[];
    notes: OutlineNotes;
    at: NotePlace;
    blocked?: string | null;
}>(), {blocked: null});

const rows = computed(() => {
    const open = props.notes.open.value;
    const saved = props.cards.map((card) => ({key: props.notes.keyOf(card.id), card, draft: open.find((draft) => (draft.edit?.id ?? draft.stored?.id) === card.id) ?? null}));
    const taken = new Set(saved.map((row) => row.key));
    return [...saved, ...props.fresh.filter((draft) => !taken.has(draft.key)).map((draft) => ({key: draft.key, card: null, draft}))];
});
/** 刚存下、细纲还没读回来的那一条也能接着改、删。 */
const noteOf = (row: {readonly card: NoteCard | null; readonly draft: OpenNote | null}): {readonly id: string; readonly text: string} | null => (row.draft?.stored !== undefined ? {id: row.draft.stored.id, text: row.draft.text} : row.card);
function act(what: "edit" | "remove", row: {readonly card: NoteCard | null; readonly draft: OpenNote | null}): void {
    const note = noteOf(row);
    if (note === null) return;
    if (what === "edit") props.notes.edit(note, props.at);
    else void props.notes.remove(note);
}
const slips = useTemplateRef<readonly InstanceType<typeof ChapterNoteSlip>[]>("slips");
/** 外面那一层长到头时也调它。 */
const settle = (): void => slips.value?.forEach((slip) => slip.settle());
defineExpose({settle});
const calledFor = (key: string): object | null => (props.notes.called.value?.key === key && props.notes.called.value.at === props.at ? props.notes.called.value : null);
</script>

<template>
    <TransitionGroup tag="div" class="cnt" :css="false" v-bind="ROW_MOTION" @after-enter="settle">
        <ChapterNoteSlip
            v-for="row in rows"
            ref="slips"
            :key="row.key"
            class="cnt-slip"
            :card="row.card"
            :draft="row.draft"
            :whole="row.card === null && row.draft?.on.kind === 'chapter' && row.draft.edit === null"
            :called="calledFor(row.key)"
            :busy="props.notes.busy.value.has(row.key)"
            :failure="props.notes.failures.value[row.key] ?? null"
            :blocked="props.blocked"
            @edit="act('edit', row)"
            @remove="act('remove', row)"
            @typing="(words) => props.notes.type(row.key, words)"
            @save="props.notes.save(row.key)"
            @cancel="props.notes.cancel(row.key)"
        />
    </TransitionGroup>
</template>

<style scoped>
/* 间隔跟着每一张自己：来的长出来、走的收掉时它一起走。 */
.cnt-slip {
    margin-top: 6px;
}
</style>
