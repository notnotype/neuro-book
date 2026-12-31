<script setup lang="ts">
/** 节拍这张纸里写的（同名 .md）：作用与字数、一条条节拍、记一条。面板里与单独摆着时是同一份。 */
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import ChapterAside from "./ChapterAside.vue";
import ChapterItemList from "./ChapterItemList.vue";
import ChapterMetaOf from "./ChapterMetaOf.vue";

defineOptions({name: "ChapterBeatsLeaf"});

const props = defineProps<{plot: ChapterPlot; chapterId: string}>();
const {items, names, people, looks, quotes, chapterTight, expanded, writes, readonlyReason, place, moveTargets, spotlight, sceneMenu, toggle, onAction, go, openMark, addNew} = props.plot;
const {editing, adding, addBusy, addFailure} = writes;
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
        <template #below="{beat}"><ChapterAside :plot="props.plot" :beat="beat" /></template>
    </ChapterItemList>
</template>
