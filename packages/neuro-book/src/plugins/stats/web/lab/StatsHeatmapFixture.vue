<script setup lang="ts">
/** 热力图的场景：一年的字数由夹具按场景从样本算（`sparse` 刚装上，其余常写）；“今天”来自场景输入。 */
import {computed} from "vue";

import {useLabSubject, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import StatsHeatmap from "nbook/plugins/stats/web/components/StatsHeatmap.vue";

import {dayWords} from "../dashboard";
import {sampleDays} from "./samples";
import {provideStatsLabText} from "./stats-lab-text";

const props = defineProps<LabFixtureProps>();
provideStatsLabText(props.scene);
const subject = useLabSubject<typeof StatsHeatmap>(() => props.input);
const words = computed(() => dayWords(sampleDays(371, props.scene === "sparse" ? "sparse" : "typical", subject.bindings.value.today)));
</script>

<template>
    <StatsHeatmap data-lab-subject v-bind="subject.bindings.value" :words="words" />
</template>
