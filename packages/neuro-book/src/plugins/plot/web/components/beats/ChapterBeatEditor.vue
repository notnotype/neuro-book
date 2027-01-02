<script setup lang="ts">
/** “编辑更多”（同名 .md）：与因果网、章节编排共用的编辑窗，接到这一份“本章剧情”上。面板与几扇浮着的卡都挂它，只有先挂上的那个画。 */
import {computed, ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {buildWorldView, solveBeatTimes} from "../../beats/story-beat-model";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import StoryBeatNetEdit from "./StoryBeatNetEdit.vue";

defineOptions({name: "ChapterBeatEditor"});

const props = defineProps<{plot: ChapterPlot}>();
const {beatsStore, beatState, idx, readonlyReason, claimEditor, options} = props.plot;

const mine = claimEditor();
const editOpen = computed(() => mine.value && beatsStore.editWindow.value.open && beatsStore.editWindow.value.owner === "chapter-cheat");
const editBeatId = computed(() => (editOpen.value ? beatsStore.selection.value.beatId : null));
const editWorldId = computed(() => {
    const bid = editBeatId.value;
    return (bid ? idx.value.beatById.get(bid)?.worldId : null) ?? MAIN_LINE;
});
const editWorldView = computed(() => buildWorldView(idx.value, editWorldId.value));
const editTimes = computed(() => solveBeatTimes(idx.value, editWorldView.value));
const editRef = ref<InstanceType<typeof StoryBeatNetEdit> | null>(null);
const isReadonly = computed(() => readonlyReason.value !== null);
const editHost = useRealBeatEditHost({
    store: beatsStore,
    origin: "chapter-cheat",
    worldId: editWorldId,
    beatId: editBeatId,
    state: beatState,
    idx,
    view: editWorldView,
    times: editTimes,
    onStartPick: (_kind, beatId) => {
        // 挑拍要在图上点：关掉这里的编辑窗，到因果网接着做
        beatsStore.closeBeatEditor();
        options.onOpenCausalNet(beatId);
    },
    onGoBeat: (targetBeatId) => {
        beatsStore.select(targetBeatId, "chapter-cheat");
    },
    onRestoreDraft: (field, value) => {
        editRef.value?.restoreDraft(field, value);
    },
});
</script>

<template>
    <StoryBeatNetEdit
        ref="editRef"
        :open="editOpen"
        :data="editHost.panel.value"
        :pick-at="null"
        dock="body"
        :width="420"
        :max-height="620"
        :parse="editHost.parse"
        :preview="editHost.preview"
        :tellings="editHost.tellings.value"
        :perspectives="editHost.perspectives.value"
        :telling-go="false"
        :telling-add="false"
        :readonly="isReadonly"
        :readonly-reason="readonlyReason"
        :saving="beatsStore.busy.value"
        :field-errors="editHost.fieldErrors.value"
        @close="beatsStore.closeBeatEditor()"
        @text="editHost.handlers.text"
        @description="editHost.handlers.description"
        @certainty="editHost.handlers.certainty"
        @booked="editHost.handlers.booked"
        @opening="editHost.handlers.opening"
        @ending="editHost.handlers.ending"
        @standalone="editHost.handlers.standalone"
        @order="editHost.handlers.order"
        @take-out="editHost.handlers.takeOut"
        @join-scene="editHost.handlers.joinScene"
        @participants="editHost.handlers.participants"
        @place="editHost.handlers.place"
        @tags="editHost.handlers.tags"
        @tag-create-attach="editHost.handlers.tagCreateAttach"
        @tag-update="editHost.handlers.tagUpdate"
        @tag-delete="editHost.handlers.tagDelete"
        @time-add="editHost.handlers.timeAdd"
        @time-remove="editHost.handlers.timeRemove"
        @time-edge="editHost.handlers.timeEdge"
        @pick="editHost.handlers.pick"
        @why="editHost.handlers.why"
        @unlink="editHost.handlers.unlink"
        @go="editHost.handlers.go"
        @telling-perspective="editHost.handlers.tellingPerspective"
        @telling-remove="editHost.handlers.tellingRemove"
    />
</template>
