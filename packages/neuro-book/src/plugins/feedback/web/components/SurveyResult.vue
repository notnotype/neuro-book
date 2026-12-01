<script setup lang="ts">
/** 作答对话框的结果：圆章、一句结果、问卷名（同名 .md；docs/specs/feedback/surveys.md 输出 10）。 */
import {computed} from "vue";

import type {SubmitOutcome} from "../../shared/contracts";
import {useFeedbackText} from "../text";

const props = defineProps<{
    outcome: SubmitOutcome;
    /** 问卷标题，落款用。 */
    title: string;
}>();

const text = useFeedbackText();

/** 圆章的色调与图标（计划 3.6 的状态表）：成功、警告、淡色、危险。 */
const STAMPS = {
    submitted: {tone: "success", icon: "i-lucide-check"},
    pending: {tone: "warning", icon: "i-lucide-clock-3"},
    ended: {tone: "muted", icon: "i-lucide-minus"},
    full: {tone: "muted", icon: "i-lucide-minus"},
    failed: {tone: "danger", icon: "i-lucide-circle-alert"},
} as const satisfies Record<SubmitOutcome, {tone: string; icon: string}>;

const stamp = computed(() => STAMPS[props.outcome]);
</script>

<template>
    <!-- 结果是点“提交”之后唯一要知道的事，焦点落到的按钮只念自己的名字：结果这一块自己播报。它在换步过渡里随新内容一起插入；
         失败要用户接着做（重新作答），用 alert。 -->
    <div class="survey-result" :data-feedback-result="outcome" :role="outcome === 'failed' ? 'alert' : 'status'" aria-atomic="true">
        <span class="survey-result__stamp" :class="`is-${stamp.tone}`" aria-hidden="true">
            <span :class="stamp.icon" />
        </span>
        <h2>{{ text(`dialog.result.${outcome}`) }}</h2>
        <p>{{ title }}</p>
    </div>
</template>

<style scoped>
/* 结果：圆章、一句结果、问卷名落款；圆章轻轻落定，文字稍晚上浮淡入（第 2 轮定稿）。 */
.survey-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-7) 0 var(--space-4);
    text-align: center;
}

.survey-result__stamp {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-bottom: var(--space-4);
    border-radius: 50%;
    animation: survey-result-stamp var(--motion-dialog) var(--ease-layout) both;
}

.survey-result__stamp > span {
    width: 22px;
    height: 22px;
}

.survey-result__stamp.is-success {
    background: color-mix(in srgb, var(--status-success) 14%, transparent);
    color: var(--status-success);
}

.survey-result__stamp.is-warning {
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
    color: var(--status-warning);
}

.survey-result__stamp.is-muted {
    background: var(--bg-subtle);
    color: var(--text-muted);
}

.survey-result__stamp.is-danger {
    background: color-mix(in srgb, var(--status-danger) 14%, transparent);
    color: var(--status-danger);
}

.survey-result h2,
.survey-result p {
    margin: 0;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
    animation: survey-result-rise var(--motion-dialog) var(--ease-layout) 40ms both;
}

.survey-result h2 {
    font-weight: var(--weight-strong);
}

.survey-result p {
    margin-top: var(--space-1);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

@keyframes survey-result-stamp {
    from {
        opacity: 0;
        transform: scale(0.9);
    }
}

@keyframes survey-result-rise {
    from {
        opacity: 0;
        transform: translateY(6px);
    }
}

@media (prefers-reduced-motion: reduce) {
    .survey-result__stamp,
    .survey-result h2,
    .survey-result p {
        animation-name: none;
    }
}
</style>
