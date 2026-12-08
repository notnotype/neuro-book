<script setup lang="ts">
/**
 * w00053 t04 静态稿：作答一份问卷的外壳（同名 .md）。同一份内容（`SurveyAnswerBody`）放进两种外壳比较：
 * A 对话框（`placement="dialog"`），B 工作台编辑区里的一个标签页（`placement="tab"`，按钮行贴底常驻）。
 * 步骤：作答 → 看将要发送的内容 → 结果（已提交，或已保存、稍后自动发送）。
 */
import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef, watch} from "vue";

import SurveyAnswerBody from "./SurveyAnswerBody.vue";
import {SURVEY} from "./samples";

const props = withDefaults(defineProps<{
    placement?: "dialog" | "tab";
    step?: "answer" | "preview" | "done" | "pending";
    filled?: boolean;
    invalid?: boolean;
    withEnvironment?: boolean;
}>(), {placement: "dialog", step: "answer", filled: false, invalid: false, withEnvironment: false});

const step = ref(props.step);
watch(() => props.step, (nextStep) => {
    step.value = nextStep;
});

const body = useTemplateRef<InstanceType<typeof SurveyAnswerBody>>("body");
const status = computed(() => {
    const count = step.value === "answer" ? body.value?.missing.length ?? 0 : 0;
    return count > 0 ? `还有 ${count} 道必答题没答` : "";
});
const answering = computed(() => step.value === "answer" || step.value === "preview");
const stepIndex = computed(() => step.value === "answer" ? 1 : 2);
const result = computed(() => step.value === "done" ? "已提交，谢谢" : "已保存，稍后自动发送");
</script>

<template>
    <!-- B：编辑区里的标签页。只画一条标签栏与内容，工作台别的部分不画。 -->
    <div v-if="placement === 'tab'" class="survey-tab-draft" data-survey-answer-draft="tab">
        <div class="survey-tab-draft__tabs" aria-hidden="true">
            <span class="survey-tab-draft__tab">第十二章 水位</span>
            <span class="survey-tab-draft__tab is-active">问卷：{{ SURVEY.title }}</span>
        </div>
        <div class="survey-tab-draft__scroll">
            <div class="survey-tab-draft__column">
                <header v-if="answering" class="survey-tab-draft__head">
                    <h2>{{ SURVEY.title }}</h2>
                    <span class="survey-tab-draft__step">{{ stepIndex }} / 2</span>
                </header>
                <SurveyAnswerBody v-if="answering" ref="body" :with-environment="withEnvironment" :step="step === 'preview' ? 'preview' : 'answer'" :filled="filled" :invalid="invalid" />
                <div v-else class="survey-result-draft">
                    <span class="survey-result-draft__mark" :class="step === 'done' ? 'is-done' : 'is-pending'" aria-hidden="true" />
                    <h2>{{ result }}</h2>
                    <Button variant="secondary">关闭</Button>
                </div>
            </div>
        </div>
        <!-- 按钮行贴底常驻：20 道题时不用滚到底找按钮；状态行在同一行左侧，出现与消失不推动内容。 -->
        <footer v-if="answering" class="survey-tab-draft__foot">
            <div class="survey-tab-draft__foot-inner">
                <span class="survey-tab-draft__status" role="status">{{ status }}</span>
                <template v-if="step === 'answer'">
                    <Button variant="secondary">关闭</Button>
                    <Button variant="primary" @click="step = 'preview'">下一步</Button>
                </template>
                <template v-else>
                    <Button variant="secondary" @click="step = 'answer'">上一步</Button>
                    <Button variant="primary" @click="step = 'done'">提交</Button>
                </template>
            </div>
        </footer>
    </div>

    <!-- A：对话框。标题是问卷标题，按钮在最后一块；状态行放对话框的状态位。 -->
    <ModalDialog :dirty="false"
        v-else
        :open="true"
        size="md"
        :width="600"
        :height="answering ? 640 : 280"
        :title="answering ? SURVEY.title : ''"
        :show-header="answering"
        :close-on-overlay="false"
        :close-on-request="false"
        :status="status"
        data-survey-answer-draft="dialog"
    >
        <template #header-extra>
            <span class="survey-tab-draft__step">{{ stepIndex }} / 2</span>
        </template>
        <SurveyAnswerBody v-if="answering" ref="body" :with-environment="withEnvironment" :step="step === 'preview' ? 'preview' : 'answer'" :filled="filled" :invalid="invalid" />
        <div v-else class="survey-result-draft">
            <span class="survey-result-draft__mark" :class="step === 'done' ? 'is-done' : 'is-pending'" aria-hidden="true" />
            <h2>{{ result }}</h2>
        </div>
        <template #footer>
            <template v-if="step === 'answer'">
                <Button variant="secondary">关闭</Button>
                <Button variant="primary" @click="step = 'preview'">下一步</Button>
            </template>
            <template v-else-if="step === 'preview'">
                <Button variant="secondary" @click="step = 'answer'">上一步</Button>
                <Button variant="primary" @click="step = 'done'">提交</Button>
            </template>
            <Button v-else variant="primary">关闭</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
/* Lab 画布的高度随内容走，标签页要有确定的高度，底栏才贴得住底：取一个常见编辑区的高度。 */
.survey-tab-draft {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: min(820px, 100vh);
    background: var(--bg-editor, var(--bg-panel));
}

.survey-tab-draft__tabs {
    display: flex;
    gap: 1px;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}

.survey-tab-draft__tab {
    padding: var(--space-2) var(--space-4);
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.survey-tab-draft__tab.is-active {
    background: var(--bg-editor, var(--bg-panel));
    color: var(--text-main);
}

.survey-tab-draft__scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
}

.survey-tab-draft__column,
.survey-tab-draft__foot-inner {
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding-inline: var(--space-6);
}

.survey-tab-draft__column {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-block: var(--space-8);
}

.survey-tab-draft__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
}

.survey-tab-draft__head h2 {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

.survey-tab-draft__step {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-tab-draft__foot {
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-editor, var(--bg-panel));
}

.survey-tab-draft__foot-inner {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-block: var(--space-3);
}

.survey-tab-draft__status {
    flex: 1;
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--status-danger);
}

.survey-result-draft {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-7) 0;
    text-align: center;
}

.survey-result-draft h2 {
    margin: 0;
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
}

.survey-result-draft__mark {
    width: 40px;
    height: 40px;
    border-radius: 50%;
}

.survey-result-draft__mark.is-done {
    background: color-mix(in srgb, var(--status-success) 18%, transparent);
    box-shadow: inset 0 0 0 2px var(--status-success);
}

.survey-result-draft__mark.is-pending {
    background: color-mix(in srgb, var(--status-warning) 18%, transparent);
    box-shadow: inset 0 0 0 2px var(--status-warning);
}
</style>
