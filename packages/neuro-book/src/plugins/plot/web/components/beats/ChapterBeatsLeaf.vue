<script setup lang="ts">
/** 节拍这张纸里写的（同名 .md）：作用与字数、一条条节拍、记一条。面板里与单独摆着时是同一份。 */
import {computed} from "vue";

import type {NoteCard} from "../../beats/chapter-outline-view";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import ChapterAside from "./ChapterAside.vue";
import ChapterItemList from "./ChapterItemList.vue";
import ChapterMetaOf from "./ChapterMetaOf.vue";
import ChapterNotes from "./ChapterNotes.vue";

defineOptions({name: "ChapterBeatsLeaf"});

const props = defineProps<{plot: ChapterPlot; chapterId: string}>();
const {items, names, people, looks, quotes, chapterTight, expanded, writes, readonlyReason, place, moveTargets, spotlight, sceneMenu, toggle, onAction, go, openMark, addNew, notes, noteCards, outlineView} = props.plot;
const {editing, adding, addBusy, addFailure} = writes;
/** 展开的那一条列着写在它上面的注释；正写着的，收起来也开着。 */
const beatNotes = computed(() => new Map(outlineView.value.chapter !== props.chapterId ? [] : (outlineView.value.data?.groups ?? []).flatMap((group) => group.beats.map((beat) => [beat.beat, beat.notes.flatMap((note) => noteCards.value.get(note.id) ?? [])] as const))));
const writingOn = (beat: string) => notes.open.value.filter((draft) => draft.on.kind === "beat" && draft.on.beat === beat && draft.edit === null);
const notesOf = (beat: string): readonly NoteCard[] => (beatNotes.value.get(beat) ?? []).filter((card) => expanded.value === beat || notes.open.value.some((draft) => (draft.edit?.id ?? draft.stored?.id) === card.id));
</script>

<template>
    <ChapterMetaOf :plot="props.plot" :chapter-id="props.chapterId" />
    <ChapterItemList
        :items="items"
        :names="names"
        :people="people"
        :patches="looks"
        :quotes="quotes"
        :chapter-label="chapterTight"
        :expanded="expanded"
        :editing="editing"
        :blocked="readonlyReason"
        :has-next="place?.next != null"
        :move-targets="moveTargets"
        :scene-menu="sceneMenu"
        :adding="adding"
        :add-busy="addBusy"
        :add-failure="addFailure"
        :spotlight="spotlight"
        @toggle="toggle"
        @action="onAction"
        @typing="writes.typeEdit"
        @save="writes.saveText"
        @cancel-edit="writes.stopEdit"
        @reorder="writes.reorder"
        @open-person="(id) => go({to: 'person', id})"
        @open-mark="openMark"
        @update:adding="writes.typeNew"
        @add="addNew"
    >
        <template #below="{beat}"><ChapterNotes class="cbl-notes" :cards="notesOf(beat)" :fresh="writingOn(beat)" :notes="notes" at="beats" :blocked="readonlyReason" /><ChapterAside :plot="props.plot" :beat="beat" /></template>
    </ChapterItemList>
</template>

<style scoped>
.cbl-notes {
    padding-inline: 18px 2px;
}
</style>
