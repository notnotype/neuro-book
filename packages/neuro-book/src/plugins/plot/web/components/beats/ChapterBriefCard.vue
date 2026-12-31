<script setup lang="ts">
/** 细纲下面“发给写手的内容”（同名 .md）：点开就照现在的剧情拼好。拼法与取数在 `beats/chapter-loop.ts`，由外面拿着。 */
import {computed, watch} from "vue";

import type {ChapterBriefState} from "../../beats/chapter-loop";
import ChapterBrief from "./ChapterBrief.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterBriefCard"});

const props = withDefaults(defineProps<{
    /** `useChapterBrief` 的结果，跟着同一章走；挂着期间不换。 */
    state: ChapterBriefState;
    /** 一拍的原话；认不出为 null。 */
    beatText?: (beat: string) => string | null;
}>(), {beatText: () => null});
const open = defineModel<boolean>("open", {required: true});

const {view, outline, targetWords, outdated, busy, failure, setOutline, setTargetWords, generate} = props.state;
// 点开时照现在的拼；开着的时候剧情又变了只说一声，作者正在读的不换掉。
watch(open, (now) => {
    if (now && (view.value === null || outdated.value || failure.value !== null)) void generate();
}, {immediate: true});
const withheldBeats = computed(() => (view.value?.withheldBeats ?? []).map((beat) => props.beatText(beat)).filter((words) => words !== null));
</script>

<template>
    <ChapterBrief
        v-model:open="open"
        class="cp-card cp-scope"
        :view="view"
        :withheld-beats="withheldBeats"
        :outline="outline"
        :target-words="targetWords"
        :outdated="outdated"
        :busy="busy"
        :failure="failure"
        @update:outline="setOutline"
        @update:target-words="setTargetWords"
        @generate="generate"
    />
</template>
