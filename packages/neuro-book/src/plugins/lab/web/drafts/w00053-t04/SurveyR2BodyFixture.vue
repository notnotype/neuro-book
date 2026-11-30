<script setup lang="ts">
/** w00053 t04 第 2 轮静态稿的台子：内容区放在与对话框正文同宽的一列里。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SurveyR2Body from "./SurveyR2Body.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SurveyR2Body>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <div class="mx-auto box-border w-full max-w-[560px] p-6">
            <SurveyR2Body v-bind="subject.bindings.value" />
        </div>
    </div>
</template>
