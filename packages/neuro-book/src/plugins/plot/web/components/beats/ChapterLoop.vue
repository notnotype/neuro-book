<script setup lang="ts">
/** 写完一章之后的章节体检（同名 .md），放在“本章剧情”里。读取与运行在 `beats/chapter-loop.ts`，由外面拿着：收起来时外面也要知道过期没有。 */
import {ref, watch} from "vue";

import type {ChapterCheckState} from "../../beats/chapter-loop";
import ChapterCheck from "./ChapterCheck.vue";

defineOptions({name: "ChapterLoop"});

const props = defineProps<{
    /** `useChapterCheck` 的结果，跟着同一章走；挂着期间不换。 */
    check: ChapterCheckState;
    chapterId: string;
    onOpenModels: () => void;
}>();

const {available, phase, report, failure, cancelling, cancel, run: start} = props.check;

const open = ref(false);
/** 在这里点了体检的那一章：结果到了替作者展开。 */
const asked = ref<string | null>(null);
watch(() => props.chapterId, () => {
    open.value = false;
    asked.value = null;
});
watch(phase, (now, previous) => {
    if (previous !== "running" || now === "running" || asked.value !== props.chapterId) return;
    asked.value = null;
    if (now === "valid" && failure.value === null) open.value = true;
});
function run(): void {
    asked.value = props.chapterId;
    void start();
}
</script>

<template>
    <ChapterCheck
        v-if="available"
        v-model:open="open"
        data-chapter-loop
        :phase="phase"
        :report="report"
        :failure="failure"
        :cancelling="cancelling"
        @run="run"
        @cancel="cancel"
        @open-models="props.onOpenModels()"
    />
</template>
