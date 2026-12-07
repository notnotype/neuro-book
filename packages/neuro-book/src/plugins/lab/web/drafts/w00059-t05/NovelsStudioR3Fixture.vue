<script setup lang="ts">
/** w00059 t05 第 3 轮：A1/A2 融合作品工作台夹具。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsStudioR3 from "./NovelsStudioR3.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsStudioR3>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-hidden bg-[var(--bg-main)]" data-lab-subject>
        <NovelsStudioR3 v-bind="subject.bindings.value" />
    </div>
</template>
