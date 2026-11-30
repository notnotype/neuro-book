<script setup lang="ts">
/**
 * 发送一步的 Lab 场景。原文由对话框按草稿与勾选组出（`answers.ts` 的 `rawBodyOf`），这里照同样的组法从场景的问卷、草稿与 model 层的
 * 勾选算出来，勾上、去掉勾时原文跟着变，同对话框里一样。
 */
import {computed} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import {rawBodyOf} from "../answers";
import SurveyPreview from "../components/SurveyPreview.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SurveyPreview>(() => props.input);
const rawBody = computed(() => {
    const {survey, draft, environment, withEnvironment} = subject.bindings.value;
    return rawBodyOf(survey, draft, withEnvironment === true ? environment : null);
});
</script>

<template>
    <div class="survey-preview-fixture">
        <LabFixtureControls />
        <SurveyPreview v-bind="subject.bindings.value" :raw-body="rawBody" data-lab-subject />
    </div>
</template>

<style scoped>
/* 宽同对话框的正文（560 减去两侧内边距）。 */
.survey-preview-fixture {
    width: 100%;
    max-width: 512px;
}
</style>
