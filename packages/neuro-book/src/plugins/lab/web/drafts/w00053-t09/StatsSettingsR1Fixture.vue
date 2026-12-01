<script setup lang="ts">
/** w00053 t09 统计静态稿的台子：草稿铺满画布，底色取编辑区的面板色。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import StatsSettingsR1 from "./StatsSettingsR1.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StatsSettingsR1>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <StatsSettingsR1 v-bind="subject.bindings.value" />
    </div>
</template>
