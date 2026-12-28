<script setup lang="ts">
import {computed, nextTick, ref, watch} from "vue";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE, hasExplicitOtherOption, includesOtherValue, otherOptionValue} from "../../core/questions.js";
import {hasLeadingQuestionNumber, ownFlag, ownString, ownValue, type AnswerDraft} from "../host/answers.js";
import type {QuestionState} from "../host/types.js";
import type {LightboxMark} from "../bridge/protocol.js";

/**
 * 放大看图底部的悬浮快捷作答与标注步进条（t29 第 2 批）：
 * 选答直接写同一份答复草稿，实时同步到页面与右下核对单；
 * “按我说的来”输入框与校验提示均独立浮于作答条正上方，确保点击任何按钮都不改变底栏自身外框宽高与位置；
 * 自由输入与文字题使用单行自适应 `<textarea rows="1">`，保留多行草稿里的换行符。
 * 契约见同名 .md。
 */
const props = withDefaults(defineProps<{
    question: QuestionState | null;
    questionIndex: number;
    draft: AnswerDraft | null;
    disabledReason: string | null;
    problem?: string | null;
    canCancelEdit?: boolean;
    marks: readonly LightboxMark[];
    activeMarkIndex: number;
}>(), {
    problem: null,
    canCancelEdit: false,
});

const emit = defineEmits<{
    "pick-option": [questionId: string, value: unknown];
    "update-comment": [questionId: string, text: string];
    "cancel-edit": [questionId: string];
    "step-mark": [delta: -1 | 1];
    "open-mark": [mark: LightboxMark];
}>();

const otherInputEl = ref<HTMLTextAreaElement | null>(null);
const textInputEl = ref<HTMLTextAreaElement | null>(null);
const otherEditorOpen = ref(false);

const hasQuestion = computed(() => props.question !== null);
const hasMarks = computed(() => props.marks.length > 0);
const visible = computed(() => hasQuestion.value || hasMarks.value);
const disabled = computed(() => props.disabledReason !== null);

const questionDisplayTitle = computed(() => {
    const q = props.question?.question;
    if (!q) return "";
    if (hasLeadingQuestionNumber(q.label)) return q.label;
    return `${props.questionIndex}. ${q.label}`;
});

type QuickOption = {value: unknown; label: string; ariaLabel?: string; isOther: boolean};

const quickOptions = computed<QuickOption[]>(() => {
    const q = props.question?.question;
    if (!q) return [];
    if (q.type === "confirm") {
        return [
            {value: true, label: "同意", isOther: false},
            {value: false, label: "不同意", isOther: false},
        ];
    }
    if (q.type !== "single" && q.type !== "multi") return [];
    const hasExplicitOther = hasExplicitOtherOption(q.options);
    const list: QuickOption[] = q.options.map((opt) => {
        if (opt.value === "other") {
            const label = opt.label === BUILTIN_OTHER_LABEL || opt.label === "其他" ? "按我说的来" : opt.label;
            return {value: opt.value, label, ariaLabel: label === "按我说的来" ? "其他，按我说的来" : undefined, isOther: true};
        }
        return {value: opt.value, label: opt.label, isOther: false};
    });
    if (!hasExplicitOther) {
        list.push({value: BUILTIN_OTHER_VALUE, label: "按我说的来", ariaLabel: "其他，按我说的来", isOther: true});
    }
    return list;
});

const currentValue = computed<unknown>(() => {
    const state = props.question;
    if (!state) return undefined;
    const id = state.question.id;
    const d = props.draft;
    if (state.state === "answered" && (!d || !ownFlag(d.editing, id))) {
        return state.answer?.value;
    }
    return d ? ownValue(d.values, id) : undefined;
});

const currentComment = computed<string>(() => {
    const state = props.question;
    if (!state) return "";
    const id = state.question.id;
    const d = props.draft;
    if (state.state === "answered" && (!d || !ownFlag(d.editing, id))) {
        return state.answer?.comment ?? "";
    }
    return d ? ownString(d.comments, id) : "";
});

const otherSelected = computed(() => {
    const state = props.question;
    if (!state) return false;
    return includesOtherValue(state.question, currentValue.value);
});

watch(() => props.question?.question.id ?? null, () => {
    otherEditorOpen.value = false;
});
watch(otherSelected, (selected) => {
    if (!selected) otherEditorOpen.value = false;
});

const activeMark = computed<LightboxMark | null>(() => {
    if (props.marks.length === 0) return null;
    const clamped = Math.min(props.marks.length - 1, Math.max(0, props.activeMarkIndex));
    return props.marks[clamped] ?? null;
});

function isSelected(opt: QuickOption): boolean {
    const q = props.question?.question;
    if (!q) return false;
    const val = currentValue.value;
    if (q.type === "multi") {
        return Array.isArray(val) && val.includes(opt.value);
    }
    return val === opt.value;
}

function focusOtherInput(): void {
    otherEditorOpen.value = true;
    void nextTick(() => {
        const el = otherInputEl.value;
        if (!el) return;
        el.focus({preventScroll: true});
        const len = el.value.length;
        el.setSelectionRange(len, len);
    });
}

function isEditorActive(): boolean {
    const active = document.activeElement;
    return otherEditorOpen.value
        || (otherInputEl.value !== null && active === otherInputEl.value)
        || (textInputEl.value !== null && active === textInputEl.value);
}

/** 正在底栏打字或展开了“按我说的来”输入框时，先收起/失焦输入而不直接关闭大图。 */
function dismissEditor(): boolean {
    const active = document.activeElement;
    const inOther = otherInputEl.value !== null && active === otherInputEl.value;
    const inText = textInputEl.value !== null && active === textInputEl.value;
    if (otherEditorOpen.value || inOther) {
        otherInputEl.value?.blur();
        otherEditorOpen.value = false;
        return true;
    }
    if (inText) {
        textInputEl.value?.blur();
        return true;
    }
    return false;
}

defineExpose({isEditorActive, dismissEditor});

function onOptionClick(opt: QuickOption): void {
    const state = props.question;
    if (!state || disabled.value) return;
    const q = state.question;
    const otherVal = otherOptionValue(q);
    if (q.type === "multi") {
        const prev = Array.isArray(currentValue.value) ? [...(currentValue.value as string[])] : [];
        const strVal = String(opt.value);
        const idx = prev.indexOf(strVal);
        const added = idx < 0;
        if (added) prev.push(strVal);
        else prev.splice(idx, 1);
        emit("pick-option", q.id, prev);
        if (added && otherVal !== null && (strVal === otherVal || strVal === BUILTIN_OTHER_VALUE)) {
            focusOtherInput();
        } else if (!added && otherVal !== null && (strVal === otherVal || strVal === BUILTIN_OTHER_VALUE)) {
            otherEditorOpen.value = false;
        }
        return;
    }
    emit("pick-option", q.id, opt.value);
    if (otherVal !== null && (opt.value === otherVal || opt.value === BUILTIN_OTHER_VALUE)) {
        focusOtherInput();
    } else {
        otherEditorOpen.value = false;
    }
}

function onTextInput(event: Event): void {
    const state = props.question;
    if (!state || disabled.value) return;
    emit("pick-option", state.question.id, (event.target as HTMLTextAreaElement).value);
}

function onOtherInput(event: Event): void {
    const state = props.question;
    if (!state || disabled.value) return;
    emit("update-comment", state.question.id, (event.target as HTMLTextAreaElement).value);
}

function onOtherKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        (event.target as HTMLTextAreaElement).blur();
        otherEditorOpen.value = false;
    }
}

function onTextKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        (event.target as HTMLTextAreaElement).blur();
    }
}
</script>

<template>
    <div
        v-if="visible"
        class="nbdev-lb-bottom-dock"
        data-lightbox-bottom-bar="true"
        @pointerdown.stop
        @click.stop
        @dblclick.stop
    >
        <!-- 1. 关联题目快捷作答条 -->
        <div
            v-if="question"
            class="nbdev-lb-q-wrap"
            :data-lightbox-question="question.question.id"
        >
            <!-- “按我说的来”独立浮在作答条上方，绝不推动底栏自身宽高与按钮位置 -->
            <div
                v-if="otherSelected && otherEditorOpen"
                class="nbdev-lb-other-pop"
                data-lightbox-other-pop="true"
            >
                <label class="nbdev-lb-other-label" :for="`lb-other-${question.question.id}`">按我说的来</label>
                <textarea
                    :id="`lb-other-${question.question.id}`"
                    ref="otherInputEl"
                    rows="1"
                    class="nbdev-lb-other-input"
                    :value="currentComment"
                    :disabled="disabled"
                    placeholder="直接写你的想法（Shift+Enter 换行，Enter 收起）…"
                    aria-label="其他，按我说的来具体说明"
                    data-lightbox-other-input="true"
                    @input="onOtherInput"
                    @keydown="onOtherKeydown"
                />
            </div>

            <!-- 改答清空等校验提示：同样浮于条上方，绝不改动底栏尺寸，并可一键还原已答内容 -->
            <div
                v-else-if="problem"
                class="nbdev-lb-problem-pop"
                role="alert"
                data-lightbox-problem="true"
            >
                <span class="nbdev-lb-problem-text">{{ problem }}</span>
                <button
                    v-if="canCancelEdit && !disabled"
                    type="button"
                    class="nbdev-lb-problem-undo"
                    data-lightbox-action="cancel-edit"
                    @click="emit('cancel-edit', question.question.id)"
                >
                    还原
                </button>
            </div>

            <div class="nbdev-lb-q-bar" role="group" :aria-label="`快捷作答：${question.question.label}`">
                <span class="nbdev-lb-q-title" :title="question.question.label">{{ questionDisplayTitle }}</span>

                <div
                    v-if="question.question.type === 'text'"
                    class="nbdev-lb-text-wrap"
                >
                    <textarea
                        ref="textInputEl"
                        rows="1"
                        class="nbdev-lb-text-input"
                        :value="typeof currentValue === 'string' ? currentValue : ''"
                        :disabled="disabled"
                        placeholder="写一句答复（Shift+Enter 换行）…"
                        :aria-label="question.question.label"
                        data-lightbox-text-input="true"
                        @input="onTextInput"
                        @keydown="onTextKeydown"
                    />
                </div>

                <div v-else class="nbdev-lb-q-opts">
                    <button
                        v-for="opt in quickOptions"
                        :key="String(opt.value)"
                        type="button"
                        class="nbdev-lb-q-chip"
                        :class="{'is-selected': isSelected(opt)}"
                        :disabled="disabled"
                        :aria-pressed="isSelected(opt)"
                        :aria-label="opt.ariaLabel"
                        :data-lightbox-option="String(opt.value)"
                        @click="onOptionClick(opt)"
                    >
                        {{ opt.label }}
                    </button>
                </div>
            </div>
        </div>

        <!-- 2. Agent 标注步进条 -->
        <div
            v-if="hasMarks && activeMark"
            class="nbdev-lb-stepper"
            role="group"
            aria-label="逐条查看标注"
            data-lightbox-mark-stepper="true"
        >
            <button
                type="button"
                class="nbdev-lb-step-btn"
                :disabled="marks.length <= 1"
                aria-label="上一处标注"
                title="上一处标注"
                data-lightbox-step="prev"
                @click="emit('step-mark', -1)"
            >
                <span class="i-lucide-chevron-left size-3.5" aria-hidden="true" />
            </button>

            <button
                type="button"
                class="nbdev-lb-step-info"
                :title="`${activeMark.key} ${activeMark.label}（点击写意见）`"
                data-lightbox-step="open"
                @click="emit('open-mark', activeMark)"
            >
                <span
                    class="nbdev-lb-step-key nbdev-num"
                    :style="{background: activeMark.color}"
                >
                    {{ activeMark.key }}
                </span>
                <span class="nbdev-lb-step-text">{{ activeMark.label }}</span>
                <span class="nbdev-lb-step-count nbdev-num">{{ Math.min(marks.length, activeMarkIndex + 1) }}/{{ marks.length }}</span>
            </button>

            <button
                type="button"
                class="nbdev-lb-step-btn"
                :disabled="marks.length <= 1"
                aria-label="下一处标注"
                title="下一处标注"
                data-lightbox-step="next"
                @click="emit('step-mark', 1)"
            >
                <span class="i-lucide-chevron-right size-3.5" aria-hidden="true" />
            </button>
        </div>
    </div>
</template>

<style scoped>
.nbdev-lb-bottom-dock {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 14px;
    z-index: 25;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    flex-wrap: wrap;
    pointer-events: none;
    touch-action: auto;
}

.nbdev-lb-q-wrap {
    position: relative;
    pointer-events: auto;
    max-width: 100%;
}

.nbdev-lb-other-pop {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 8px);
    transform: translateX(-50%);
    width: min(440px, calc(100vw - 24px));
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 8px 6px 10px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow:
        0 0 0 1px var(--control-outline),
        var(--shadow-float);
}

.nbdev-lb-problem-pop {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 8px);
    transform: translateX(-50%);
    max-width: min(420px, calc(100vw - 24px));
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    color: var(--status-warning);
    font-size: var(--text-xs);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--status-warning) 45%, transparent),
        var(--shadow-float);
}

.nbdev-lb-problem-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nbdev-lb-problem-undo {
    flex: none;
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--control-outline);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 500;
    cursor: pointer;
}

.nbdev-lb-problem-undo:hover {
    background: var(--bg-hover);
}

.nbdev-lb-other-label {
    flex: none;
    padding-top: 5px;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--accent-main);
    white-space: nowrap;
}

.nbdev-lb-other-input,
.nbdev-lb-text-input {
    flex: 1;
    min-width: 0;
    min-height: 28px;
    max-height: 84px;
    padding: 5px 9px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--control-outline);
    background: var(--bg-input, var(--bg-main));
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    line-height: 1.35;
    resize: none;
    outline: none;
    field-sizing: content;
    transition: border-color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-text-input {
    height: 28px;
    max-height: 28px;
    overflow-y: auto;
    field-sizing: fixed;
}

.nbdev-lb-other-input:focus,
.nbdev-lb-text-input:focus {
    border-color: var(--accent-main);
}

.nbdev-lb-q-bar {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    max-width: 100%;
    padding: 0 6px 0 11px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--panel-surface) 92%, transparent);
    backdrop-filter: blur(14px) saturate(135%);
    -webkit-backdrop-filter: blur(14px) saturate(135%);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 20%, transparent),
        0 4px 12px color-mix(in srgb, var(--shadow-color) 10%, transparent),
        0 14px 32px -10px color-mix(in srgb, var(--shadow-color) 22%, transparent);
}

.nbdev-lb-q-title {
    flex: none;
    max-width: 176px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-main);
}

.nbdev-lb-text-wrap {
    display: flex;
    align-items: center;
    width: min(260px, 52vw);
}

.nbdev-lb-q-opts {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    overflow-x: auto;
    scrollbar-width: none;
    max-width: 100%;
}

.nbdev-lb-q-opts::-webkit-scrollbar {
    display: none;
}

.nbdev-lb-q-chip {
    flex: none;
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--control-outline);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout),
                border-color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-q-chip:hover:not(:disabled) {
    border-color: var(--accent-main);
}

.nbdev-lb-q-chip.is-selected {
    background: var(--accent-main);
    color: var(--text-inverse);
    border-color: var(--accent-main);
}

.nbdev-lb-q-chip:disabled {
    cursor: default;
    opacity: 0.55;
}

.nbdev-lb-stepper {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 38px;
    padding: 0 5px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--panel-surface) 92%, transparent);
    backdrop-filter: blur(14px) saturate(135%);
    -webkit-backdrop-filter: blur(14px) saturate(135%);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 20%, transparent),
        0 4px 12px color-mix(in srgb, var(--shadow-color) 10%, transparent),
        0 14px 32px -10px color-mix(in srgb, var(--shadow-color) 22%, transparent);
}

.nbdev-lb-step-btn {
    flex: none;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-step-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.nbdev-lb-step-btn:disabled {
    cursor: default;
    opacity: 0.35;
}

.nbdev-lb-step-info {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 212px;
    height: 28px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-main);
    font-size: 12.5px;
    cursor: pointer;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-step-info:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.nbdev-lb-step-key {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 18px;
    padding: 0 5px;
    border-radius: 4px;
    color: var(--text-inverse);
    font-size: 11px;
    font-weight: 600;
}

.nbdev-lb-step-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nbdev-lb-step-count {
    flex: none;
    font-size: 11.5px;
    color: var(--text-muted);
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nbdev-lb-q-bar,
    .nbdev-lb-stepper {
        background: var(--panel-surface);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
}

@media (max-width: 639px) {
    .nbdev-lb-bottom-dock {
        left: 8px;
        right: 8px;
        bottom: 10px;
        gap: 6px;
    }

    .nbdev-lb-q-bar {
        padding: 0 6px;
    }

    .nbdev-lb-q-title {
        display: none;
    }

    .nbdev-lb-step-info {
        width: min(196px, 56vw);
    }
}
</style>
