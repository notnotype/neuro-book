<script setup lang="ts">
/** 细纲下面“发给写手的内容”（同名 .md）：画出来就照现在的剧情拼好，收起态是一行极简入口，点开平滑展开抽屉。拼法与取数在 `beats/chapter-loop.ts`，由外面拿着。 */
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
    /** 此刻看得见：看不见时不拼。 */
    active?: boolean;
    /** `bar` 仅画一行触发条；`drawer` 画抽屉主体；`card` 独立整卡。 */
    mode?: "card" | "bar" | "drawer";
    /** 跨实例共享面板 ID（供 `bar` 的 `aria-controls` 关联 `drawer`）。 */
    panelId?: string;
}>(), {beatText: () => null, active: true, mode: "card", panelId: undefined});
const open = defineModel<boolean>("open", {required: true});

const {view, outline, targetWords, outdated, busy, failure, setOutline, setTargetWords, generate, ensure} = props.state;
// 收着时一直是最新的；开着的时候剧情又变了只说一声，作者正在读的不换掉。正在拼时剧情又变，拼完再看一次。
watch(() => [props.active, open.value, view.value, outdated.value, busy.value, failure.value] as const, ([active, opened, made]) => {
    if (active && (made === null || !opened)) ensure();
}, {immediate: true});
const withheldBeats = computed(() => (view.value?.withheldBeats ?? []).map((beat) => props.beatText(beat)).filter((words) => words !== null));
</script>

<template>
    <ChapterBrief
        v-model:open="open"
        class="cp-scope"
        :class="{'cp-card': props.mode === 'card' && open}"
        :mode="props.mode"
        :panel-id="props.panelId"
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
