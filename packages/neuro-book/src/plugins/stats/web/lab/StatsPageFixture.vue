<script setup lang="ts">
/**
 * “统计”页的场景：读数与范围都来自场景输入（`fixtures.ts`），夹具扮演宿主，只把换范围写回 model 层、把“重试”记进事件。
 * 选到“全部”而场景没给那份读数时，下面两块停在读取中（宿主这时才去读）。
 */
import {useLabSubject, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import StatsPage from "nbook/plugins/stats/web/components/StatsPage.vue";

import {provideStatsLabText} from "./stats-lab-text";

const props = defineProps<LabFixtureProps>();
provideStatsLabText(props.scene);
const subject = useLabSubject<typeof StatsPage>(() => props.input, ["retry"]);
</script>

<template>
    <StatsPage data-lab-subject v-bind="subject.bindings.value" />
</template>
