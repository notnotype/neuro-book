<script setup lang="ts">
/**
 * 作答对话框的 Lab 场景。`submit` 是宿主的远程调用，这里换成等一会儿再回结果的函数，结果取控件里选的那一种（场景 id 以结果名开头时
 * 初值是它，否则是“已提交”），交出的原文记进事件 tab。问卷、环境取场景的 props 层，开合取 model 层；关掉后点“打开”再开一次，
 * 草稿从空白开始。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import {SUBMIT_OUTCOMES} from "../../shared/contracts";
import type {SubmitOutcome} from "../../shared/contracts";
import SurveyDialog from "../components/SurveyDialog.vue";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof SurveyDialog>(() => props.input, ["closed", "submit-error"]);

const initial = SUBMIT_OUTCOMES.find((candidate) => props.scene.startsWith(candidate));
const outcome = ref<SubmitOutcome>(initial ?? "submitted");
const OPTIONS = SUBMIT_OUTCOMES.map((value) => ({value, label: value}));
function choose(value: string): void {
    outcome.value = SUBMIT_OUTCOMES.find((candidate) => candidate === value) ?? outcome.value;
}

/** 提交在途的样子要看得见：等 800ms 再回。 */
const submit = (rawBody: string): Promise<SubmitOutcome> => {
    record("submit", rawBody);
    const result = outcome.value;
    return new Promise((resolve) => {
        setTimeout(() => resolve(result), 800);
    });
};

const reopen = (): void => subject.write("model", "open", true);
</script>

<template>
    <div class="flex h-full w-full flex-col gap-3">
        <LabFixtureControls>
            <Select :model-value="outcome" :options="OPTIONS" size="sm" aria-label="submit 回的结果" @update:model-value="choose" />
            <Button size="sm" variant="secondary" @click="reopen">打开</Button>
        </LabFixtureControls>
        <SurveyDialog v-bind="subject.bindings.value" :submit="submit" data-lab-subject />
    </div>
</template>
