<script setup lang="ts">
/** w00059 t05 第 2 轮：.txt / .md 两步导入向导静态稿台子。 */
import {computed} from "vue";

import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsImportWizardR2 from "./NovelsImportWizardR2.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsImportWizardR2>(() => props.input, []);
const isFlowStage = computed(
    () => subject.bindings.value.stage === "step1-upload" || subject.bindings.value.stage === "step1-parsing",
);
</script>

<template>
    <div
        class="h-full w-full bg-[var(--bg-main)]"
        :class="isFlowStage ? 'overflow-auto' : 'overflow-hidden'"
        data-lab-subject
    >
        <NovelsImportWizardR2 v-bind="subject.bindings.value" />
    </div>
</template>
