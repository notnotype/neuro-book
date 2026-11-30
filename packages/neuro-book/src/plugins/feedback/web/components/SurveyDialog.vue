<script setup lang="ts">
/**
 * 作答一份问卷的对话框（同名 .md；docs/specs/feedback/surveys.md 输出 7 到 10）。草稿、步骤与结果只在这一次打开里，关掉即丢；
 * 原文由 `../answers.ts` 的 `rawBodyOf`（`shared/compose.ts`）组出，发送一步显示的与交给 `submit` 的是同一个字符串。
 */
import type {Answer, Environment} from "@notnotype/nb-site-feedback-contract/constants";
import {AlertDialog, Button, Dialog} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {answeredCount, blockReason, problemOf, rawBodyOf} from "../answers";
import type {StoredSurvey, SubmitOutcome} from "../../shared/contracts";
import {useFeedbackText} from "../text";
import SurveyPreview from "./SurveyPreview.vue";
import SurveyQuestion from "./SurveyQuestion.vue";
import SurveyResult from "./SurveyResult.vue";

const props = defineProps<{
    /** 要作答的问卷；宿主在 `closed` 之前不清掉它。 */
    survey: StoredSurvey | null;
    /** 此刻的环境，勾上“附上应用版本与环境”时进原文。 */
    environment: Environment;
    /** 交出原文、回提交的结果；宿主把远程调用的失败折成 `failed`。 */
    submit: (rawBody: string) => Promise<SubmitOutcome>;
}>();

/** 受控：开合；变成 true 时草稿重置。 */
const open = defineModel<boolean>("open", {required: true});

const emit = defineEmits<{
    (event: "closed"): void;
}>();

const text = useFeedbackText();

/** 计划 3.6 的状态表：作答、发送一步、提交中，或提交的结果。 */
type Phase = "answer" | "preview" | "submitting" | SubmitOutcome;

const phase = ref<Phase>("answer");
const draft = ref<Record<string, Answer | undefined>>({});
const withEnvironment = ref(false);
/** 按过“下一步”且被拦下：之后漏答的题标出、状态行写原因，直到进了发送一步。 */
const attempted = ref(false);
const confirming = ref(false);

function reset(): void {
    phase.value = "answer";
    draft.value = {};
    withEnvironment.value = false;
    attempted.value = false;
    confirming.value = false;
}
// 每次打开、换一份问卷都从空白的作答一步开始（关掉即丢弃草稿，surveys.md 输出 7）。
watch(() => [open.value, props.survey?.id] as const, ([isOpen], previous) => {
    if (isOpen && (previous === undefined || !previous[0] || previous[1] !== props.survey?.id)) reset();
}, {immediate: true});

const answering = computed(() => phase.value === "answer" || phase.value === "preview" || phase.value === "submitting");
const outcome = computed<SubmitOutcome | null>(() => (answering.value ? null : (phase.value as SubmitOutcome)));
/** 面板的 `data-feedback-dialog`：结果 `submitted` 写作 `done`（计划第 8 节）。 */
const stateAttribute = computed(() => (phase.value === "submitted" ? "done" : phase.value));

const questions = computed(() => props.survey?.questions ?? []);
const rawBody = computed(() => (props.survey === null ? "" : rawBodyOf(props.survey, draft.value, withEnvironment.value ? props.environment : null)));

const reason = computed(() => (props.survey === null || !attempted.value ? null : blockReason(props.survey, draft.value)));
const reasonText = computed(() => {
    const current = reason.value;
    if (current === null) return "";
    if (current.kind === "missing") return text("dialog.missing", {count: current.count});
    return text(current.kind === "too-long" ? "dialog.tooLong" : "dialog.badText", {index: current.index});
});
const progress = computed(() => text("dialog.progress", {answered: props.survey === null ? 0 : answeredCount(props.survey, draft.value), total: questions.value.length}));
const missing = (questionId: string): boolean => {
    if (!attempted.value) return false;
    const question = questions.value.find((candidate) => candidate.id === questionId);
    return question !== undefined && problemOf(question, draft.value[questionId])?.kind === "required";
};

/** 写过文字题（去掉首尾空白后不空）：关掉之前先确认。 */
const wroteText = computed(() => questions.value.some((question) => {
    const value = draft.value[question.id];
    return question.kind === "text" && typeof value === "string" && value.trim() !== "";
}));

// 焦点（计划 3.6 状态表的“焦点”一列）：换步之后按新状态放；换步有 `out-in` 过渡，新内容在旧的离场之后才插入，所以在过渡进场
// 结束时（`after-enter`）放，换内容的时刻（`watch` 的 `post`）也试一次：没有过渡（减弱动效、测试的替身）时那时新内容已经在了；
// 有过渡时那时还只有离场中的旧的一步，按 `data-step` 认出来不是这一步，留给 `after-enter`。
// 正文与页脚按 DOM 找，不用模板 ref：几个 `v-if` 分支里同名的 ref 换分支时，旧的卸载可能晚于新的挂上，把 ref 清成 null。
type FocusTarget = "first" | "problem" | "step" | "primary";
let focusTarget: FocusTarget | null = null;
const body = ref<HTMLElement | null>(null);
const FOCUSABLE = "[tabindex='0'], input:not([disabled]):not([type='hidden']), textarea:not([disabled]), button:not([disabled]):not([tabindex='-1'])";
const stepName = computed(() => (phase.value === "answer" ? "answer" : answering.value ? "preview" : "result"));

function settleFocus(): void {
    const target = focusTarget;
    const container = body.value;
    if (target === null || container === null) return;
    const step = container.querySelector<HTMLElement>(`[data-step='${stepName.value}']`);
    if (step === null) return;
    let element: HTMLElement | null = null;
    if (target === "primary") {
        element = container.closest<HTMLElement>("[data-feedback-dialog]")?.querySelector<HTMLElement>("[data-feedback-primary]") ?? null;
    } else if (target === "step") {
        element = step;
    } else {
        const problem = target === "problem" ? questions.value.find((question) => problemOf(question, draft.value[question.id]) !== null) : questions.value[0];
        const item = problem === undefined ? null : step.querySelector<HTMLElement>(`[data-feedback-question='${CSS.escape(problem.id)}']`);
        element = item?.querySelector<HTMLElement>(FOCUSABLE) ?? null;
    }
    if (element === null) return;
    element.focus();
    focusTarget = null;
}
function moveTo(next: Phase, target: FocusTarget | null): void {
    phase.value = next;
    focusTarget = target;
}
watch(phase, () => void nextTick(settleFocus), {flush: "post"});

function next(): void {
    const survey = props.survey;
    if (survey === null) return;
    if (blockReason(survey, draft.value) !== null) {
        attempted.value = true;
        focusTarget = "problem";
        void nextTick(settleFocus);
        return;
    }
    attempted.value = false;
    moveTo("preview", "step");
}

async function send(): Promise<void> {
    if (phase.value !== "preview") return;
    const body = rawBody.value;
    moveTo("submitting", null);
    const result = await props.submit(body);
    moveTo(result, "primary");
}

function close(): void {
    confirming.value = false;
    open.value = false;
}
/** 关闭的请求（“关闭”、Esc、点遮罩）：提交中不响应；作答中写过文字时先确认。 */
function requestClose(): void {
    if (phase.value === "submitting") return;
    if ((phase.value === "answer" || phase.value === "preview") && wroteText.value) {
        confirming.value = true;
        return;
    }
    close();
}

function setAnswer(questionId: string, value: Answer | undefined): void {
    draft.value = {...draft.value, [questionId]: value};
}

/** 作答、发送一步与提交中的外框高；结果收矮到这个高（计划 3.6：过渡到结果的高度，不跳变）。 */
const ANSWERING_HEIGHT = 680;
const RESULT_HEIGHT = 280;
</script>

<template>
    <Dialog
        v-model:open="open"
        size="md"
        :height="answering ? ANSWERING_HEIGHT : RESULT_HEIGHT"
        :title="survey?.title ?? ''"
        :show-header="answering"
        :close-on-request="false"
        :busy="phase === 'submitting'"
        class="feedback-survey-dialog"
        :data-feedback-dialog="stateAttribute"
        @request-close="requestClose"
        @closed="emit('closed')"
    >
        <template #header-extra>
            <span class="survey-dialog__step">{{ text("dialog.step", {step: phase === "answer" ? 1 : 2, total: 2}) }}</span>
        </template>

        <div ref="body">
            <Transition name="survey-dialog-step" mode="out-in" @after-enter="settleFocus">
                <div v-if="survey !== null && phase === 'answer'" key="answer" data-step="answer" class="survey-dialog__answer">
                    <p v-if="survey.intro !== ''" class="survey-dialog__intro">{{ survey.intro }}</p>
                    <ol class="survey-dialog__questions">
                        <SurveyQuestion
                            v-for="(question, index) in survey.questions"
                            :key="question.id"
                            :question="question"
                            :index="index + 1"
                            :missing="missing(question.id)"
                            :value="draft[question.id] ?? null"
                            @update:value="(value: Answer | null) => setAnswer(question.id, value ?? undefined)"
                        />
                    </ol>
                </div>
                <div v-else-if="survey !== null && (phase === 'preview' || phase === 'submitting')" key="preview" data-step="preview" class="survey-dialog__preview" tabindex="-1">
                    <SurveyPreview
                        v-model:with-environment="withEnvironment"
                        :survey="survey"
                        :draft="draft"
                        :environment="environment"
                        :raw-body="rawBody"
                        :disabled="phase === 'submitting'"
                    />
                </div>
                <div v-else-if="survey !== null && outcome !== null" :key="`result:${outcome}`" data-step="result">
                    <SurveyResult :outcome="outcome" :title="survey.title" />
                </div>
            </Transition>
        </div>

        <template #status>
            <span v-if="phase === 'answer'" class="survey-dialog__status" data-feedback-status>
                <Transition name="survey-dialog-fade" mode="out-in">
                    <span v-if="reason !== null" :key="reasonText" class="survey-dialog__reason">
                        <span class="i-lucide-circle-alert survey-dialog__reason-icon" aria-hidden="true" />{{ reasonText }}
                    </span>
                    <span v-else key="progress" class="survey-dialog__progress" aria-live="off">{{ progress }}</span>
                </Transition>
            </span>
        </template>

        <template #footer>
            <template v-if="phase === 'answer'">
                <Button variant="secondary" @click="requestClose">{{ text("dialog.close") }}</Button>
                <Button data-feedback-primary variant="primary" @click="next">{{ text("dialog.next") }}</Button>
            </template>
            <template v-else-if="phase === 'preview' || phase === 'submitting'">
                <Button variant="secondary" :disabled="phase === 'submitting'" @click="moveTo('answer', 'first')">{{ text("dialog.back") }}</Button>
                <Button data-feedback-primary variant="primary" :loading="phase === 'submitting'" @click="send">{{ text("dialog.submit") }}</Button>
            </template>
            <template v-else-if="phase === 'failed'">
                <Button variant="secondary" @click="close">{{ text("dialog.close") }}</Button>
                <Button data-feedback-primary variant="primary" @click="moveTo('answer', 'first')">{{ text("dialog.retry") }}</Button>
            </template>
            <Button v-else data-feedback-primary variant="primary" @click="close">{{ text("dialog.finish") }}</Button>
        </template>
    </Dialog>

    <AlertDialog
        v-model:open="confirming"
        :title="text('dialog.discard.title')"
        :description="text('dialog.discard.description')"
        :confirm-label="text('dialog.discard.confirm')"
        :cancel-label="text('dialog.discard.cancel')"
        tone="danger"
        @confirm="close"
    />
</template>

<style scoped>
.survey-dialog__step {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-dialog__intro {
    max-width: 34em;
    margin: 0 0 var(--space-6);
    font-size: var(--text-sm);
    line-height: 1.5;
    white-space: pre-wrap;
    color: var(--text-secondary);
}

/* 题与题之间 28，题内最大 10：组内最大的 2 倍不超过组间（第 2 轮定稿）。 */
.survey-dialog__questions {
    display: flex;
    flex-direction: column;
    gap: 28px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.survey-dialog__preview:focus {
    outline: none;
}

.survey-dialog__status {
    display: inline-flex;
    min-width: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.survey-dialog__progress {
    color: var(--text-muted);
}

.survey-dialog__reason {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--status-danger);
}

.survey-dialog__reason-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

/* 换步：外框不动，内容横向挪一小段并淡变；减弱动效时只剩淡变。 */
.survey-dialog-step-enter-active,
.survey-dialog-step-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.survey-dialog-step-enter-from {
    opacity: 0;
    transform: translateX(12px);
}

.survey-dialog-step-leave-to {
    opacity: 0;
    transform: translateX(-12px);
}

@media (prefers-reduced-motion: reduce) {
    .survey-dialog-step-enter-from,
    .survey-dialog-step-leave-to {
        transform: none;
    }
}

.survey-dialog-fade-enter-active,
.survey-dialog-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-dialog-fade-enter-from,
.survey-dialog-fade-leave-to {
    opacity: 0;
}

/* 外框高度：从作答到结果（与重新作答时回去）过渡，不跳变。面板由 `Dialog` 渲染、class 落在它上面，所以写全局选择器。 */
:global(.feedback-survey-dialog) {
    transition: height var(--motion-dialog) var(--ease-layout);
}
</style>
