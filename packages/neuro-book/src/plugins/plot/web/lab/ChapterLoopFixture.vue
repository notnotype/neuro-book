<script setup lang="ts">
/** 写前简报与章节体检接在样本上：两行能真的点，宽取写作提醒里的那一档。 */
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import ChapterLoop from "../components/beats/ChapterLoop.vue";
import {sampleClient, sampleReads} from "./beat-sample";
import {SAMPLE_OUTLINE, sampleLoop} from "./loop-sample";
import type {LoopSampleKind} from "./loop-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const {reads} = sampleReads();
const client = {...sampleClient("sample"), ...sampleLoop(props.scene.replace(/-english$/u, "") as LoopSampleKind)};
const nothing = (): void => undefined;
</script>

<template>
    <div style="width: 268px; max-width: 100%">
        <ChapterLoop data-lab-subject :reads="reads" :client="client" chapter-id="1" :outline="SAMPLE_OUTLINE.split('\n')" :name-of="() => null" :on-open-models="nothing" />
    </div>
</template>
