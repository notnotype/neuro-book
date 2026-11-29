<script setup lang="ts">
/** w00053 t06 统计静态稿的台子：草稿铺满画布，底色取编辑区的面板色。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import StatsSettingsDraft from "./StatsSettingsDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StatsSettingsDraft>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <StatsSettingsDraft v-bind="subject.bindings.value" />
    </div>
</template>
