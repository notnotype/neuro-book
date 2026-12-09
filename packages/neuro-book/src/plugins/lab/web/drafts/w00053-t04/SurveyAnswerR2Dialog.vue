<script setup lang="ts">
/**
 * w00053 t04 第 2 轮静态稿：作答一份问卷的对话框（同名 .md）。开发者在第 1 轮选了对话框（Task 决定 9）。
 * 两步：作答、看将要发送的内容；最后是结果（已提交，或已保存、稍后自动发送），对话框随之收矮。
 * 状态行平时是安静的“已答 n / 共”，漏答时原地换成危险色的原因；按钮与正文都不动。
 */
import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef, watch} from "vue";

import SurveyR2Body from "./SurveyR2Body.vue";
import {SURVEY} from "./samples";

const props = withDefaults(defineProps<{
    step?: "answer" | "preview" | "done" | "pending";
    filled?: boolean;
    invalid?: boolean;
    withEnvironment?: boolean;
}>(), {step: "answer", filled: false, invalid: false, withEnvironment: false});

const step = ref(props.step);
watch(() => props.step, (nextStep) => {
    step.value = nextStep;
});

const body = useTemplateRef<InstanceType<typeof SurveyR2Body>>("body");
const answering = computed(() => step.value === "answer" || step.value === "preview");
const missingCount = computed(() => step.value === "answer" ? body.value?.missing.length ?? 0 : 0);
const error = computed(() => missingCount.value > 0 ? `还有 ${missingCount.value} 道必答题没答` : "");
const progress = computed(() => step.value === "answer" ? `已答 ${body.value?.answeredCount ?? 0} / ${SURVEY.questions.length}` : "");
</script>

<template>
    <ModalDialog :dirty="false"
        :open="true"
        size="md"
        :height="answering ? 680 : undefined"
        :title="answering ? SURVEY.title : ''"
        :show-header="answering"
        :close-on-overlay="false"
        :close-on-request="false"
        :status="error"
        data-survey-r2-dialog
    >
        <template #header-extra>
            <span class="survey-r2-dialog__step">步骤 {{ step === 'answer' ? 1 : 2 }} / 2</span>
        </template>

        <SurveyR2Body
            v-if="answering"
            ref="body"
            :with-environment="withEnvironment"
            :step="step === 'preview' ? 'preview' : 'answer'"
            :filled="filled"
            :invalid="invalid"
        />
        <div v-else class="survey-r2-result" :data-survey-result="step">
            <span class="survey-r2-result__stamp" :class="step === 'done' ? 'is-done' : 'is-pending'" aria-hidden="true">
                <span :class="step === 'done' ? 'i-lucide-check' : 'i-lucide-clock-3'" />
            </span>
            <h2>{{ step === 'done' ? '已提交，谢谢' : '已保存，稍后自动发送' }}</h2>
            <p>{{ SURVEY.title }}</p>
        </div>

        <template #status>
            <span class="survey-r2-dialog__progress">{{ progress }}</span>
        </template>
        <template #footer>
            <template v-if="step === 'answer'">
                <Button variant="secondary">关闭</Button>
                <Button variant="primary" @click="step = 'preview'">下一步</Button>
            </template>
            <template v-else-if="step === 'preview'">
                <Button variant="secondary" @click="step = 'answer'">上一步</Button>
                <Button variant="primary" @click="step = 'done'">提交</Button>
            </template>
            <Button v-else variant="primary">完成</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.survey-r2-dialog__step,
.survey-r2-dialog__progress {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

/* 结果：圆章、一句结果、问卷名落款；圆章轻轻落定，文字稍晚上浮淡入。 */
.survey-r2-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-7) 0 var(--space-4);
    text-align: center;
}

.survey-r2-result__stamp {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-bottom: var(--space-4);
    border-radius: 50%;
    animation: survey-r2-stamp var(--motion-dialog) var(--ease-layout) both;
}

.survey-r2-result__stamp > span {
    width: 22px;
    height: 22px;
}

.survey-r2-result__stamp.is-done {
    background: color-mix(in srgb, var(--status-success) 14%, transparent);
    color: var(--status-success);
}

.survey-r2-result__stamp.is-pending {
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
    color: var(--status-warning);
}

.survey-r2-result h2,
.survey-r2-result p {
    margin: 0;
    font-size: var(--text-sm);
    animation: survey-r2-rise var(--motion-dialog) var(--ease-layout) 40ms both;
}

.survey-r2-result h2 {
    font-weight: var(--weight-strong);
}

.survey-r2-result p {
    margin-top: var(--space-1);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

@keyframes survey-r2-stamp {
    from {
        opacity: 0;
        transform: scale(0.9);
    }
}

@keyframes survey-r2-rise {
    from {
        opacity: 0;
        transform: translateY(6px);
    }
}

@media (prefers-reduced-motion: reduce) {
    .survey-r2-result__stamp,
    .survey-r2-result h2,
    .survey-r2-result p {
        animation-name: none;
    }
}
</style>
