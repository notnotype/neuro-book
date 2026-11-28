<script setup lang="ts">
/** 净增条形的场景：分段来自场景输入（`fixtures.ts` 用 `barSeries` 从样本算好）。 */
import {useLabSubject, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import StatsBars from "nbook/plugins/stats/web/components/StatsBars.vue";

import {provideStatsLabText} from "./stats-lab-text";

const props = defineProps<LabFixtureProps>();
provideStatsLabText(props.scene);
const subject = useLabSubject<typeof StatsBars>(() => props.input);
</script>

<template>
    <StatsBars data-lab-subject v-bind="subject.bindings.value" />
</template>
