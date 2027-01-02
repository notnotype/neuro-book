<script setup lang="ts">
/** 节拍这张纸里写的（同名 .md）：作用与字数、一条条节拍、紧跟在每条下的作者注释、记一条，以及整章注释与无主注释；正在拆时还有进度和冒出来的几条。面板里与单独摆着时是同一份。 */
import {computed, useTemplateRef} from "vue";

import type {NoteCard} from "../../beats/chapter-outline-view";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import {usePlotText} from "../../text";
import ChapterAside from "./ChapterAside.vue";
import ChapterItemList from "./ChapterItemList.vue";
import ChapterMetaOf from "./ChapterMetaOf.vue";
import ChapterNotes from "./ChapterNotes.vue";
import ChapterSplitLines from "./ChapterSplitLines.vue";
import ChapterSplitProgress from "./ChapterSplitProgress.vue";

defineOptions({name: "ChapterBeatsLeaf"});

const props = defineProps<{plot: ChapterPlot; chapterId: string}>();
const text = usePlotText();
const {items, names, people, looks, quotes, chapterTight, expanded, writes, readonlyReason, place, moveTargets, spotlight, sceneMenu, toggle, onAction, go, openMark, addNew, notes, noteCards, outlineReads, outlineView, lit, split} = props.plot;
const {working, incoming, count} = props.plot.live;
const {state} = split;
const {editing, adding, addBusy, addFailure} = writes;
const notesFailed = computed(() => outlineReads.phase.value === "failed" && (outlineView.value.data === null || outlineView.value.chapter !== props.chapterId));

// ── 每条节拍下面的注释：已写的一直紧跟在对应条下面，平时没注释不占高度 ──

const beatNotes = computed(() => new Map(outlineView.value.chapter !== props.chapterId ? [] : (outlineView.value.data?.groups ?? []).flatMap((group) => group.beats.map((beat) => [beat.beat, beat.notes.flatMap((note) => noteCards.value.get(note.id) ?? [])] as const))));
const writingOn = (beat: string) => notes.open.value.filter((draft) => draft.on.kind === "beat" && draft.on.beat === beat && draft.edit === null && (draft.stored === undefined || !noteCards.value.has(draft.stored.id)));
const notesOf = (beat: string): readonly NoteCard[] => beatNotes.value.get(beat) ?? [];

// ── 整章注释、历史上按组写的注释、无主注释：有内容或正写着时画在卡底，空着时不占空位 ──

const foot = computed((): readonly NoteCard[] => {
    if (outlineView.value.chapter !== props.chapterId || outlineView.value.data === null) return [];
    const data = outlineView.value.data;
    const legacyGroupNotes = data.groups.flatMap((group) => group.notes);
    return [...data.notes, ...legacyGroupNotes, ...data.unplaced].flatMap((note) => noteCards.value.get(note.id) ?? []);
});
const beatIds = computed(() => new Set(items.value.map((item) => item.beatId)));
const freshFoot = computed(() => notes.open.value.filter((draft) => {
    if (draft.chapter !== props.chapterId) return false;
    const id = draft.edit?.id ?? draft.stored?.id;
    if (id !== undefined && noteCards.value.has(id)) return false;
    return draft.on.kind !== "beat" || !beatIds.value.has(draft.on.beat);
}));
const footWriting = computed(() => freshFoot.value.some((draft) => draft.on.kind === "chapter" && draft.edit === null && draft.stored === undefined));
const footNotes = useTemplateRef<InstanceType<typeof ChapterNotes>>("footNotes");
function writeChapterNote(): void {
    const existing = freshFoot.value.find((draft) => draft.on.kind === "chapter" && draft.edit === null && draft.stored === undefined);
    if (existing === undefined) notes.write({kind: "chapter"}, "beats");
    else notes.focus(existing.key, "beats");
}
</script>

<template>
    <Transition name="nb-ui-expand">
        <div v-if="working" class="nb-ui-expand"><div><ChapterSplitProgress :since="state.kind === 'running' ? state.since : null" :count="count" :update="split.plan.value.before" :held="state.kind === 'running' && state.held === true" /></div></div>
    </Transition>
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
        :lit="lit"
        :addless="working && adding === ''"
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
        <template #tail><div data-cheat-split-tail><ChapterSplitLines v-if="working || incoming.length > 0" :lines="incoming" :more="state.kind === 'running'" /></div></template>
    </ChapterItemList>
    <Transition name="nb-ui-expand">
        <div v-if="notesFailed" class="nb-ui-expand"><div>
            <p class="cbl-notes-failed" role="status" data-cheat-notes-failed>
                <span class="i-lucide-circle-alert" aria-hidden="true" />
                <span>{{ text("cheat.note.readFailed") }}</span>
                <button type="button" class="cp-head__act cp-hit nb-ui-focus-ring" data-cheat-notes-retry @click="outlineReads.retry()">{{ text("page.retry") }}</button>
            </p>
        </div></div>
    </Transition>
    <Transition name="nb-ui-expand" @after-enter="footNotes?.settle()">
        <div v-if="foot.length + freshFoot.length > 0" class="nb-ui-expand"><div>
            <div class="cbl-foot" data-note-home data-cheat-beats-foot>
                <ChapterNotes ref="footNotes" class="cbl-foot__notes" :cards="foot" :fresh="freshFoot" :notes="notes" at="beats" :blocked="readonlyReason" />
                <p v-if="foot.length > 0 && !footWriting" class="cbl-foot__add">
                    <button type="button" class="nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? undefined" data-note-open="chapter" @click="writeChapterNote">
                        <span class="i-lucide-pen-line" aria-hidden="true" />{{ text("cheat.note.onChapter") }}
                    </button>
                </p>
            </div>
        </div></div>
    </Transition>
</template>

<style scoped>
.cbl-notes {
    padding-inline: 18px 2px;
}

.cbl-foot {
    border-top: 1px solid var(--cp-line);
}

.cbl-foot__notes {
    padding: 4px 12px 10px 14px;
}

.cbl-foot__add {
    margin: 0;
    padding: 4px 10px 6px 11px;
    border-top: 1px solid var(--cp-line);
}

.cbl-foot__add > button {
    display: flex;
    width: 100%;
    height: 30px;
    align-items: center;
    gap: 7px;
    padding: 0 4px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 12px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cbl-foot__add > button:hover:not(:disabled) {
    background: var(--cp-note);
    color: var(--status-warning);
}

.cbl-foot__add .i-lucide-pen-line {
    width: 12px;
    height: 12px;
}

.cbl-notes-failed {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 8px 10px 8px 14px;
    border-top: 1px solid var(--cp-line);
    color: var(--text-muted);
    font-size: 12px;
}

.cbl-notes-failed > .i-lucide-circle-alert {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--status-warning);
}

.cbl-notes-failed > button {
    margin-inline-start: auto;
}
</style>
