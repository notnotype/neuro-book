<script setup lang="ts">
/** 单独摆着的草稿：和 `ChapterCheatViewFixture` 用同一章、同一份样本。 */
import {onUnmounted, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import type {DraftPlace} from "../beats/draft-place";
import ChapterDraftView from "../components/beats/ChapterDraftView.vue";
import {sampleBeatsStore, sampleReads} from "./beat-sample";
import {providePlotText} from "./plot-text";
import {XINGXIA_CHAPTER, xingxiaClient} from "./xingxia-sample";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const {reads} = sampleReads();
const client = xingxiaClient();
const store = sampleBeatsStore("sample", reads, client);
/** 组件要的是引用本身；模板会把顶层的引用拆开，包一层再传。 */
const editing = {document: shallowRef(`project://manuscripts.binder/${XINGXIA_CHAPTER.padStart(5, "0")}-正文.md`)};
const place = shallowRef<DraftPlace>({form: "float", mainDocked: true, dockable: true, arrange: (form) => void (place.value = {...place.value, form})});
onUnmounted(() => store.dispose());
</script>

<template>
    <div class="h-[min(420px,80dvh)] w-full bg-[var(--bg-sidebar)]">
        <ChapterDraftView data-lab-subject :reads="reads" :client="client" :beats-store="store" :active-document="editing.document" :place="place" :on-open-models="() => undefined" />
    </div>
</template>
