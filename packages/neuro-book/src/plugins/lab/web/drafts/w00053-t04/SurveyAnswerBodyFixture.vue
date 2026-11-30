<script setup lang="ts">
/** w00053 t04 静态稿的台子：内容区放在与标签页同宽的一列里。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SurveyAnswerBody from "./SurveyAnswerBody.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SurveyAnswerBody>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <div class="mx-auto box-border w-full max-w-[720px] p-6">
            <SurveyAnswerBody v-bind="subject.bindings.value" />
        </div>
    </div>
</template>
