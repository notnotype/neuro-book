<script setup lang="ts">
/** w00053 t04 静态稿的台子：草稿铺满画布，底色取面板色。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SurveyAnswerDraftDialog from "./SurveyAnswerDraftDialog.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SurveyAnswerDraftDialog>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <SurveyAnswerDraftDialog v-bind="subject.bindings.value" />
    </div>
</template>
