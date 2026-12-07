<script setup lang="ts">
/** w00059 t05 第 3 轮：沉浸阅读页精修与可选横排分页夹具。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsReaderR3 from "./NovelsReaderR3.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsReaderR3>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-hidden bg-[var(--bg-main)]" data-lab-subject>
        <NovelsReaderR3 v-bind="subject.bindings.value" />
    </div>
</template>
