<script setup lang="ts">
/**
 * 提问向导（docs/specs/agent/conversation.md 输出 13）：一次 1 到 4 题，单选或多选，总带“其它”；带表单的题用 `renderers.form`。
 * 对照定稿 `bot-delegates` 确认卡：正文字体、大块可点选项、编号方块支持数字键 1–9；
 * 单题单选（无表单）点了即选定并留 3 秒缓冲可改/撤销或立即提交；多题、多选、表单仍统一点“提交”一起送出。
 */
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {Button, Input} from "@notnotype/nb-ui/components";

import type {JsonValue, PendingQuestionsView} from "../../types";
import {formatWithinTool} from "../../tool-humanize";
import {answered, emptyAnswer} from "../../wizard";
import type {QuestionAnswer, WizardState} from "../../wizard";
import {useAgentRenderers, useAgentText} from "../host";
import AgentWizardFrame from "./AgentWizardFrame.vue";

/** 单题单选点选后留给用户反悔或改选的缓冲秒数。 */
const QUICK_CONFIRM_SECONDS = 3;

const props = withDefaults(defineProps<{
    item: PendingQuestionsView;
    state: WizardState;
    /** 有“终止本轮”：同步提问时有；停靠区里的（异步的、子代理的）没有，那一轮不在等它。 */
    stoppable?: boolean;
}>(), {stoppable: true});

const emit = defineEmits<{
    "update:state": [state: WizardState];
    submit: [];
    stop: [];
    collapse: [];
}>();

const {t, locale} = useAgentText();
const renderers = useAgentRenderers();

const step = computed(() => Math.min(props.state.step, props.item.questions.length - 1));
const question = computed(() => props.item.questions[step.value]!);
const answers = computed(() => props.state.answers[props.item.id] ?? []);
const answer = computed(() => answers.value[step.value] ?? emptyAnswer());
const total = computed(() => props.item.questions.length);

const isQuickSingle = computed(() => total.value === 1 && !question.value.multiSelect && question.value.form === undefined);
const isAnswered = (index: number) => answered(props.item.questions[index]!, answers.value[index]);
const allAnswered = computed(() => props.item.questions.every((_, index) => isAnswered(index)));
const isPicked = (label: string): boolean => answer.value.selected.includes(label);
const maxShortcut = computed(() => Math.min(question.value.options.length, 9));

// ─── 单题单选的延时确认（几秒内可换选或撤销，也可立即提交） ───────────────

const confirmingChoice = ref<string | null>(null);
const secondsLeft = ref(0);
let countdownTimer: ReturnType<typeof setInterval> | null = null;

function cancelCountdown(): void {
    if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
    }
    confirmingChoice.value = null;
    secondsLeft.value = 0;
}

function startCountdown(choice: string): void {
    cancelCountdown();
    confirmingChoice.value = choice;
    secondsLeft.value = QUICK_CONFIRM_SECONDS;
    countdownTimer = setInterval(() => {
        if (secondsLeft.value <= 1) {
            cancelCountdown();
            emit("submit");
            return;
        }
        secondsLeft.value -= 1;
    }, 1000);
}

watch(() => props.item.id, cancelCountdown);
const rootRef = ref<HTMLElement | null>(null);
let keyHost: HTMLElement | null = null;
onMounted(() => {
    keyHost = rootRef.value?.closest<HTMLElement>("[data-agent-wizard], [data-agent-dock]") ?? rootRef.value;
    keyHost?.addEventListener("keydown", onCardKeydown);
});
onBeforeUnmount(() => {
    keyHost?.removeEventListener("keydown", onCardKeydown);
    keyHost = null;
    cancelCountdown();
});

function update(change: Partial<QuestionAnswer>): void {
    const next = [...answers.value];
    next[step.value] = {...answer.value, ...change};
    emit("update:state", {...props.state, answers: {...props.state.answers, [props.item.id]: next}});
}

function pickOption(label: string): void {
    if (question.value.multiSelect) {
        const current = answer.value.selected;
        const next = current.includes(label) ? current.filter((item) => item !== label) : [...current, label];
        update({selected: next});
        return;
    }
    // 单选再次点击已选中的选项：取消勾选并终止倒计时。
    if (isPicked(label)) {
        cancelCountdown();
        update({selected: []});
        return;
    }
    // 单选题选了预设选项时清空互斥的“其他”文字，防同时提交两个互斥答案。
    update({selected: [label], ...(answer.value.other ? {other: ""} : {})});
    if (isQuickSingle.value) startCountdown(label);
}

function undoQuickChoice(): void {
    cancelCountdown();
    update({selected: []});
}

function onOtherInput(value: string): void {
    // 开始输入自定义回答时撤销预设选项的自动发送倒计时；单选题同时清空已选预设项，防提交互斥双答案。
    if (confirmingChoice.value !== null) cancelCountdown();
    if (!question.value.multiSelect && value.trim() !== "" && answer.value.selected.length > 0) {
        update({other: value, selected: []});
        return;
    }
    update({other: value});
}

function submitNow(): void {
    cancelCountdown();
    emit("submit");
}

/** 表单组件一挂上就报一次；没变时不写，免得切回来多发一次状态。 */
function onFormValid(valid: boolean): void {
    if ((answer.value.formInvalid === true) !== valid) return;
    update({formInvalid: !valid});
}

function go(delta: number): void {
    cancelCountdown();
    emit("update:state", {...props.state, step: step.value + delta});
}

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/** 数字键 1–9 快速点选对应选项；焦点在输入框里打字时不拦。 */
function onCardKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    if (isEditableTarget(event.target)) return;
    if (!/^[1-9]$/u.test(event.key)) return;
    const index = Number(event.key) - 1;
    const option = question.value.options[index];
    if (option === undefined) return;
    event.preventDefault();
    pickOption(option.label);
}

const count = computed(() => (total.value > 1 ? t("wizard.questionCount", {index: step.value + 1, total: total.value}) : undefined));
const frameTitle = computed(() => {
    const base = question.value.header || question.value.question;
    return props.item.within === undefined
        ? base
        : t("wizard.within", {tool: formatWithinTool(props.item.within, locale.value), what: base});
});
</script>

<template>
    <div ref="rootRef" class="acv-question">
        <AgentWizardFrame icon="i-lucide-message-circle-question" :title="frameTitle" :count="count" :tall="question.form !== undefined" wrap-title @collapse="emit('collapse')">
            <p v-if="question.header" class="acv-question__text">{{ question.question }}</p>
            <div
                v-if="question.options.length > 0"
                class="acv-choice-list"
                :role="question.multiSelect ? 'group' : 'radiogroup'"
                :aria-label="question.question"
                data-question-options
            >
                <button
                    v-for="(option, index) in question.options"
                    :key="option.label"
                    type="button"
                    class="acv-choice-opt nb-ui-focus-ring-inset"
                    :class="{'is-picked': isPicked(option.label)}"
                    :role="question.multiSelect ? 'checkbox' : 'radio'"
                    :aria-checked="isPicked(option.label)"
                    :data-question-option="index + 1"
                    @click="pickOption(option.label)"
                >
                    <span class="acv-choice-num" aria-hidden="true">{{ index + 1 }}</span>
                    <span class="acv-choice-body">
                        <span class="acv-choice-title">{{ option.label }}</span>
                        <span v-if="option.description" class="acv-choice-desc">{{ option.description }}</span>
                    </span>
                    <span v-if="isPicked(option.label)" class="i-lucide-check acv-choice-check" aria-hidden="true" />
                </button>
            </div>
            <component
                :is="renderers.form"
                v-if="question.form !== undefined"
                :key="`${props.item.id}:${step}`"
                class="acv-question__form"
                :schema="question.form"
                :model-value="answer.form"
                data-question-form
                @update:model-value="update({form: $event as JsonValue})"
                @update:valid="onFormValid($event)"
            />
            <Input
                v-if="!isQuickSingle"
                :model-value="answer.other ?? ''"
                class="acv-question__other"
                :placeholder="t('wizard.question.otherPlaceholder')"
                :aria-label="t('wizard.question.otherPlaceholder')"
                data-question-other
                @update:model-value="onOtherInput(String($event))"
            />
            <template #foot>
                <div class="acv-question__actions">
                    <template v-if="confirmingChoice !== null">
                        <span class="acv-question__status" role="status" data-question-confirming>
                            {{ t("wizard.question.confirming", {choice: confirmingChoice, seconds: secondsLeft}) }}
                        </span>
                        <Button size="sm" variant="subtle" data-question-undo @click="undoQuickChoice">{{ t("wizard.question.undo") }}</Button>
                    </template>
                    <span v-else-if="isQuickSingle && maxShortcut > 0" class="acv-question__hint">{{ t("wizard.question.quickHint", {max: maxShortcut}) }}</span>
                    <span v-else-if="maxShortcut > 0" class="acv-question__hint">{{ t("wizard.question.shortcutHint", {max: maxShortcut}) }}</span>
                    <span class="acv-question__spacer" />
                    <Button v-if="props.stoppable" size="sm" variant="subtle" data-question-stop @click="emit('stop')">{{ t("wizard.question.stop") }}</Button>
                    <Button v-if="step > 0" size="sm" variant="subtle" data-question-step="previous" @click="go(-1)">{{ t("wizard.question.previous") }}</Button>
                    <Button v-if="step < total - 1" size="sm" :variant="isAnswered(step) ? 'primary' : 'subtle'" data-question-step="next" @click="go(1)">{{ t("wizard.question.next") }}</Button>
                    <Button v-else-if="!isQuickSingle || confirmingChoice !== null" size="sm" variant="primary" :disabled="!allAnswered" data-question-submit @click="submitNow">
                        {{ confirmingChoice !== null ? t("wizard.question.submitNow") : t("wizard.submit") }}
                    </Button>
                </div>
            </template>
        </AgentWizardFrame>
    </div>
</template>

<style scoped>
.acv-question {
    display: contents;
}

.acv-question__text {
    margin: 0 0 10px;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.6;
}

.acv-choice-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.acv-choice-opt {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    border: var(--border-w) solid color-mix(in srgb, var(--divider) 78%, transparent);
    border-radius: var(--radius-control);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
    font-family: var(--font-ui);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-choice-opt:hover {
    border-color: color-mix(in srgb, var(--text-main) 18%, var(--divider));
    background: color-mix(in srgb, var(--text-main) 4%, var(--surface-subtle-on-paper, var(--bg-subtle)));
}

.acv-choice-opt.is-picked {
    border-color: color-mix(in srgb, var(--accent-main) 38%, transparent);
    background: var(--accent-bg);
}

.acv-choice-num {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: calc(var(--radius-control) - 5px);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-choice-opt.is-picked .acv-choice-num {
    border-color: var(--accent-main);
    background: var(--accent-main);
    color: var(--text-inverse);
}

.acv-choice-body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.acv-choice-title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.45;
}

.acv-choice-desc {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.55;
}

.acv-choice-check {
    flex-shrink: 0;
    width: 15px;
    height: 15px;
    color: var(--accent-text);
}

.acv-question__form,
.acv-question__other {
    margin-top: 8px;
}

.acv-question__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 26px;
}

.acv-question__hint {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-question__status {
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.acv-question__spacer {
    flex: 1;
}
</style>
