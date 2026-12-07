<script setup lang="ts">
/** w00059 t05 沉浸阅读与段评抽屉静态稿台子。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsReaderR1 from "./NovelsReaderR1.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsReaderR1>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-hidden bg-[var(--bg-main)]" data-lab-subject>
        <NovelsReaderR1 v-bind="subject.bindings.value" />
    </div>
</template>
