<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE, hasExplicitOtherOption, includesOtherValue, otherOptionValue} from "../../core/questions.js";
import {draftAttachmentKey, draftAttachmentUrl, hasLeadingQuestionNumber, ownFlag, ownString, ownValue, type AnswerDraft} from "../host/answers.js";
import {extractImageFiles, imageBadgeLabel, insertImagePlaceholders, planAttachmentSeqs, resolveDraftAttachmentSeqs, sortByAttachmentSeq} from "../host/attachment-placeholders.js";
import type {UploadJob} from "../host/answer-uploads.js";
import type {QuestionState} from "../host/types.js";
import type {LightboxMark} from "../bridge/protocol.js";
import AttachmentStrip, {type AttachmentTile} from "./AttachmentStrip.vue";

/**
 * 放大看图底部的悬浮快捷作答与标注步进条（t29 第 2–3 批）：
 * 选答直接写同一份答复草稿，实时同步到页面与右下核对单；
 * - 文字题输入框：1–4 行整数行高（18px/行）自动长高，超过 4 行框内滚动；
 * - “按我说的来”输入框：打开至少 4 行（72px），随内容自动长高到可用高度约四成后框内滚动，支持右下角竖向拖高并记住手动高度；
 * - 多选题“按我说的来”旁提供可见“不选这项”按钮，点后取消勾选并清掉说明文字（先前写了字时给出轻量“撤回”条）。
 * 长高时向上伸展并经 `height-change` 通知放大画布让出图片可用高度。契约见同名 .md。
 */
const LINE_HEIGHT_PX = 18;
const TEXT_MAX_VISIBLE_LINES = 4;
const OTHER_MIN_VISIBLE_LINES = 4;

const props = withDefaults(defineProps<{
    question: QuestionState | null;
    questionIndex: number;
    draft: AnswerDraft | null;
    disabledReason: string | null;
    problem?: string | null;
    canCancelEdit?: boolean;
    uploads?: readonly UploadJob[];
    marks: readonly LightboxMark[];
    activeMarkIndex: number;
}>(), {
    problem: null,
    canCancelEdit: false,
    uploads: () => [],
});

const emit = defineEmits<{
    "pick-option": [questionId: string, value: unknown];
    "update-comment": [questionId: string, text: string];
    "cancel-edit": [questionId: string];
    attach: [questionId: string, files: File[], plannedSeqs?: Array<number | null>];
    "remove-attachment": [key: string];
    "dismiss-upload": [key: string];
    "step-mark": [delta: -1 | 1];
    "open-mark": [mark: LightboxMark];
    "height-change": [reservedPx: number];
}>();

const dockEl = ref<HTMLElement | null>(null);
const otherInputEl = ref<HTMLTextAreaElement | null>(null);
const textInputEl = ref<HTMLTextAreaElement | null>(null);
const otherEditorOpen = ref(false);
const composing = ref(false);
/** 多选题点击“不选这项”清空已有文字后，保留一次轻量撤回记录（沿用本条现有还原条习惯）。 */
const clearedOtherUndo = ref<{questionId: string; optionValue: string; text: string} | null>(null);
/** 按题号记住用户手动从右下角拖出来的“按我说的来”输入框高度（px），后续自动长高不覆盖。 */
const manualOtherHeights = new Map<string, number>();
let lastAutoOtherHeight: number | null = null;
let syncingOtherHeight = false;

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

const questionTiles = computed<AttachmentTile[]>(() => {
    const qid = props.question?.question.id;
    if (!qid) return [];
    const attachments = props.draft?.attachments ?? [];
    const seqByAtt = resolveDraftAttachmentSeqs(attachments);
    const ready = attachments
        .filter((attachment) => attachment.questionId === qid)
        .map((attachment) => {
            const seq = seqByAtt.get(attachment) ?? 1;
            const tile: AttachmentTile = {
                key: draftAttachmentKey(attachment),
                name: attachment.name,
                src: draftAttachmentUrl(attachment.uploadId),
                state: "ready",
                error: null,
                width: attachment.width,
                height: attachment.height,
                size: attachment.size,
                badge: imageBadgeLabel(seq),
            };
            return {seq: seq as number | null, tile};
        });
    const jobs = props.uploads
        .filter((job) => job.questionId === qid)
        .map((job) => {
            const tile: AttachmentTile = {
                key: job.key,
                name: job.name,
                src: job.preview,
                state: job.state,
                error: job.error,
                width: null,
                height: null,
                size: null,
                badge: job.seq !== null ? imageBadgeLabel(job.seq) : null,
            };
            return {seq: job.seq, tile};
        });
    return sortByAttachmentSeq([...ready, ...jobs]).map((entry) => entry.tile);
});

function removeTile(key: string): void {
    const attachments = props.draft?.attachments ?? [];
    if (attachments.some((attachment) => draftAttachmentKey(attachment) === key)) {
        emit("remove-attachment", key);
    } else {
        emit("dismiss-upload", key);
    }
}

watch(() => props.question?.question.id ?? null, () => {
    otherEditorOpen.value = false;
    clearedOtherUndo.value = null;
    lastAutoOtherHeight = null;
});
watch(otherSelected, (selected) => {
    if (!selected) otherEditorOpen.value = false;
    else clearedOtherUndo.value = null;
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
        syncOtherTextarea(el);
        el.focus({preventScroll: true});
        const len = el.value.length;
        el.setSelectionRange(len, len);
    });
}

function uncheckMultiOther(): void {
    const state = props.question;
    if (!state || disabled.value || state.question.type !== "multi") return;
    const q = state.question;
    const otherVal = otherOptionValue(q);
    if (otherVal === null) return;
    const prev = Array.isArray(currentValue.value) ? [...(currentValue.value as string[])] : [];
    const matched = prev.find((v) => v === otherVal || v === BUILTIN_OTHER_VALUE) ?? otherVal;
    const next = prev.filter((v) => v !== otherVal && v !== BUILTIN_OTHER_VALUE);
    const priorText = currentComment.value;
    otherEditorOpen.value = false;
    emit("pick-option", q.id, next);
    if (priorText !== "") {
        emit("update-comment", q.id, "");
    }
    clearedOtherUndo.value = priorText.trim() !== ""
        ? {questionId: q.id, optionValue: matched, text: priorText}
        : null;
}

function restoreClearedOther(): void {
    const pending = clearedOtherUndo.value;
    const state = props.question;
    if (!pending || !state || disabled.value || state.question.id !== pending.questionId) return;
    clearedOtherUndo.value = null;
    const prev = Array.isArray(currentValue.value) ? [...(currentValue.value as string[])] : [];
    if (!prev.includes(pending.optionValue)) prev.push(pending.optionValue);
    emit("pick-option", pending.questionId, prev);
    emit("update-comment", pending.questionId, pending.text);
    focusOtherInput();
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
        const isOther = otherVal !== null && (strVal === otherVal || strVal === BUILTIN_OTHER_VALUE);
        const idx = prev.indexOf(strVal);
        const added = idx < 0;
        // 已勾选“按我说的来”但输入框已收起（如按 Enter 后）时，再点应重新打开输入框继续写，而不是先取消勾选。
        if (!added && isOther && !otherEditorOpen.value) {
            focusOtherInput();
            return;
        }
        if (!added && isOther) {
            uncheckMultiOther();
            return;
        }
        if (added) prev.push(strVal);
        else prev.splice(idx, 1);
        if (added && isOther) clearedOtherUndo.value = null;
        emit("pick-option", q.id, prev);
        if (added && isOther) focusOtherInput();
        return;
    }
    emit("pick-option", q.id, opt.value);
    if (otherVal !== null && (opt.value === otherVal || opt.value === BUILTIN_OTHER_VALUE)) {
        focusOtherInput();
    } else {
        otherEditorOpen.value = false;
    }
}

let lastReportedReserve = -1;

function reportDockHeight(): void {
    const el = dockEl.value;
    if (!visible.value || !el) {
        if (lastReportedReserve !== 0) {
            lastReportedReserve = 0;
            emit("height-change", 0);
        }
        return;
    }
    const rect = el.getBoundingClientRect();
    let dockH = Math.ceil(rect.height);
    if (dockH <= 0) {
        // 无布局引擎（如 JSDOM 单测）时按可见控件与当前输入框行高推算预留高度。
        const textH = textInputEl.value ? (Number.parseInt(textInputEl.value.style.height, 10) || LINE_HEIGHT_PX) : LINE_HEIGHT_PX;
        const barH = Math.max(38, textH + 20);
        const otherMinH = OTHER_MIN_VISIBLE_LINES * LINE_HEIGHT_PX;
        const otherH = props.question && otherSelected.value && otherEditorOpen.value
            ? (Number.parseInt(otherInputEl.value?.style.height ?? "", 10) || otherMinH) + 46
            : 0;
        dockH = barH + (otherH > 0 ? otherH + 8 : 0);
    }
    const bottomGap = typeof window !== "undefined" && window.innerWidth <= 639 ? 10 : 14;
    const reserved = dockH + bottomGap + 10;
    if (reserved !== lastReportedReserve) {
        lastReportedReserve = reserved;
        emit("height-change", reserved);
    }
}

function otherMaxAutoLines(): number {
    const vh = typeof window !== "undefined" && window.innerHeight > 0 ? window.innerHeight : 900;
    // 扣掉放大看图顶栏与底部主操作条后取可用高度的四成，并按 18px 行高整行对齐，不切半行。
    const available = Math.max(240, vh - 160);
    return Math.max(OTHER_MIN_VISIBLE_LINES, Math.floor((available * 0.4) / LINE_HEIGHT_PX));
}

function measureTextareaLines(el: HTMLTextAreaElement, probeHeightPx: number): number {
    el.style.height = `${probeHeightPx}px`;
    const rawScroll = el.scrollHeight;
    return rawScroll > 0
        ? Math.max(1, Math.ceil((rawScroll - 1) / LINE_HEIGHT_PX))
        : Math.max(1, el.value.split("\n").length);
}

/** 文字题输入框：1–4 行自动长高，超过 4 行框内滚动（不切半行）。 */
function syncTextTextarea(el: HTMLTextAreaElement | null): void {
    if (!el) return;
    if (el.value === "" && !composing.value) {
        el.style.height = `${LINE_HEIGHT_PX}px`;
        el.style.overflowY = "hidden";
        el.scrollTop = 0;
        reportDockHeight();
        return;
    }
    const wasScrollable = el.style.overflowY === "auto";
    const prevScrollTop = el.scrollTop;
    const prevScrollHeight = el.scrollHeight;
    const prevClientHeight = el.clientHeight;

    const lines = measureTextareaLines(el, LINE_HEIGHT_PX);
    const clampedLines = Math.min(TEXT_MAX_VISIBLE_LINES, lines);
    const nextHeight = clampedLines * LINE_HEIGHT_PX;
    const scrollable = lines > TEXT_MAX_VISIBLE_LINES;

    el.style.height = `${nextHeight}px`;
    el.style.overflowY = scrollable ? "auto" : "hidden";
    if (scrollable) {
        const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
        const wasNearBottom = !wasScrollable || (prevScrollHeight > 0 && prevScrollTop + prevClientHeight >= prevScrollHeight - LINE_HEIGHT_PX);
        el.scrollTop = atEnd && wasNearBottom ? Math.max(0, el.scrollHeight - el.clientHeight) : prevScrollTop;
    } else {
        el.scrollTop = 0;
    }
    reportDockHeight();
}

/**
 * “按我说的来”输入框：打开至少 4 行（72px），随内容自动长高到可用高度约四成后框内滚动；
 * 一旦用户拖过右下角调高度，记住手动高度并不再被自动长高覆盖。
 */
function syncOtherTextarea(el: HTMLTextAreaElement | null): void {
    if (!el) return;
    const qid = props.question?.question.id ?? null;
    const minHeight = OTHER_MIN_VISIBLE_LINES * LINE_HEIGHT_PX;
    const manual = qid ? manualOtherHeights.get(qid) : undefined;
    if (manual !== undefined) {
        syncingOtherHeight = true;
        el.style.height = `${manual}px`;
        el.style.overflowY = "auto";
        syncingOtherHeight = false;
        reportDockHeight();
        return;
    }
    const maxLines = otherMaxAutoLines();
    if (el.value === "" && !composing.value) {
        syncingOtherHeight = true;
        el.style.height = `${minHeight}px`;
        el.style.overflowY = "hidden";
        el.scrollTop = 0;
        lastAutoOtherHeight = minHeight;
        syncingOtherHeight = false;
        reportDockHeight();
        return;
    }
    const wasScrollable = el.style.overflowY === "auto";
    const prevScrollTop = el.scrollTop;
    const prevScrollHeight = el.scrollHeight;
    const prevClientHeight = el.clientHeight;

    syncingOtherHeight = true;
    const lines = measureTextareaLines(el, minHeight);
    const clampedLines = Math.min(maxLines, Math.max(OTHER_MIN_VISIBLE_LINES, lines));
    const nextHeight = clampedLines * LINE_HEIGHT_PX;
    const scrollable = lines > maxLines;
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = scrollable ? "auto" : "hidden";
    lastAutoOtherHeight = nextHeight;
    syncingOtherHeight = false;

    if (scrollable) {
        const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
        const wasNearBottom = !wasScrollable || (prevScrollHeight > 0 && prevScrollTop + prevClientHeight >= prevScrollHeight - LINE_HEIGHT_PX);
        el.scrollTop = atEnd && wasNearBottom ? Math.max(0, el.scrollHeight - el.clientHeight) : prevScrollTop;
    } else {
        el.scrollTop = 0;
    }
    reportDockHeight();
}

function captureManualOtherHeight(el: HTMLTextAreaElement | null): void {
    if (!el || syncingOtherHeight) return;
    const qid = props.question?.question.id ?? null;
    if (!qid) return;
    const minHeight = OTHER_MIN_VISIBLE_LINES * LINE_HEIGHT_PX;
    const inlineH = Number.parseFloat(el.style.height);
    const measured = Number.isFinite(inlineH) && inlineH > 0 ? Math.round(inlineH) : Math.round(el.getBoundingClientRect().height);
    if (measured <= 0) return;
    const baseline = manualOtherHeights.get(qid) ?? lastAutoOtherHeight;
    if (baseline !== null && Math.abs(measured - baseline) <= 2) return;
    const clamped = Math.max(minHeight, measured);
    manualOtherHeights.set(qid, clamped);
    syncingOtherHeight = true;
    el.style.height = `${clamped}px`;
    el.style.overflowY = "auto";
    syncingOtherHeight = false;
    reportDockHeight();
}

function syncAllTextareas(): void {
    syncTextTextarea(textInputEl.value);
    syncOtherTextarea(otherInputEl.value);
    reportDockHeight();
}

let dockResizeObserver: ResizeObserver | null = null;
let otherResizeObserver: ResizeObserver | null = null;
function onWindowResize(): void {
    syncAllTextareas();
}
onMounted(() => {
    window.addEventListener("resize", onWindowResize);
    if (typeof ResizeObserver !== "undefined") {
        dockResizeObserver = new ResizeObserver(() => reportDockHeight());
        if (dockEl.value) dockResizeObserver.observe(dockEl.value);
        otherResizeObserver = new ResizeObserver(() => captureManualOtherHeight(otherInputEl.value));
        if (otherInputEl.value) otherResizeObserver.observe(otherInputEl.value);
    }
    void nextTick(syncAllTextareas);
});
onBeforeUnmount(() => {
    window.removeEventListener("resize", onWindowResize);
    dockResizeObserver?.disconnect();
    otherResizeObserver?.disconnect();
    if (lastReportedReserve !== 0) {
        lastReportedReserve = 0;
        emit("height-change", 0);
    }
});
watch(dockEl, (el, prev) => {
    if (prev) dockResizeObserver?.unobserve(prev);
    if (el) {
        dockResizeObserver?.observe(el);
        void nextTick(syncAllTextareas);
    } else {
        reportDockHeight();
    }
});
watch(otherInputEl, (el, prev) => {
    if (prev) otherResizeObserver?.unobserve(prev);
    if (el) {
        otherResizeObserver?.observe(el);
        void nextTick(() => syncOtherTextarea(el));
    }
});
watch(
    [() => props.question?.question.id ?? null, currentValue, currentComment, otherEditorOpen, visible, hasMarks, () => questionTiles.value.length],
    () => {
        syncAllTextareas();
    },
    {immediate: true, flush: "post"},
);

function onTextInput(event: Event): void {
    const state = props.question;
    const el = event.target as HTMLTextAreaElement;
    if (!state || disabled.value) return;
    emit("pick-option", state.question.id, el.value);
    syncTextTextarea(el);
}

function onOtherInput(event: Event): void {
    const state = props.question;
    const el = event.target as HTMLTextAreaElement;
    if (!state || disabled.value) return;
    emit("update-comment", state.question.id, el.value);
    syncOtherTextarea(el);
}

function onTextareaPaste(event: ClipboardEvent, kind: "other" | "text"): void {
    const el = event.target as HTMLTextAreaElement;
    const state = props.question;
    const files = extractImageFiles(event.clipboardData);
    if (files.length > 0 && state && !disabled.value) {
        event.preventDefault();
        const plannedSeqs = planAttachmentSeqs(props.draft?.attachments ?? [], props.uploads, files);
        const validSeqs = plannedSeqs.filter((seq): seq is number => seq !== null);
        if (validSeqs.length > 0) {
            const inserted = insertImagePlaceholders(el.value, validSeqs, el.selectionStart, el.selectionEnd);
            el.value = inserted.text;
            el.setSelectionRange(inserted.caret, inserted.caret);
            if (kind === "other") emit("update-comment", state.question.id, inserted.text);
            else emit("pick-option", state.question.id, inserted.text);
            void nextTick(() => {
                if (kind === "other") syncOtherTextarea(el);
                else syncTextTextarea(el);
                el.focus({preventScroll: true});
                const clamped = Math.max(0, Math.min(el.value.length, inserted.caret));
                el.setSelectionRange(clamped, clamped);
            });
        }
        emit("attach", state.question.id, files, plannedSeqs);
        return;
    }
    void nextTick(() => (kind === "other" ? syncOtherTextarea(el) : syncTextTextarea(el)));
}

function onCompositionStart(): void {
    composing.value = true;
}

function onCompositionUpdate(event: Event, kind: "other" | "text"): void {
    const el = event.target as HTMLTextAreaElement;
    if (kind === "other") syncOtherTextarea(el);
    else syncTextTextarea(el);
}

function onCompositionEnd(event: Event, kind: "other" | "text"): void {
    composing.value = false;
    const el = event.target as HTMLTextAreaElement;
    const state = props.question;
    if (state && !disabled.value) {
        if (kind === "other") emit("update-comment", state.question.id, el.value);
        else emit("pick-option", state.question.id, el.value);
    }
    if (kind === "other") syncOtherTextarea(el);
    else syncTextTextarea(el);
}

function onOtherKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !composing.value) {
        event.preventDefault();
        (event.target as HTMLTextAreaElement).blur();
        otherEditorOpen.value = false;
    }
}

function onTextKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !composing.value) {
        event.preventDefault();
        (event.target as HTMLTextAreaElement).blur();
    }
}
</script>

<template>
    <div
        v-if="visible"
        ref="dockEl"
        class="nbdev-lb-bottom-dock"
        data-lightbox-bottom-bar="true"
        @pointerdown.stop
        @click.stop
        @dblclick.stop
    >
        <!-- “按我说的来”输入框与校验提示置在底栏主行正上方，随内容向上长高且固定主行底边位置不动 -->
        <div
            v-if="question && otherSelected && otherEditorOpen"
            class="nbdev-lb-other-pop"
            data-lightbox-other-pop="true"
        >
            <div class="nbdev-lb-other-head">
                <label class="nbdev-lb-other-label" :for="`lb-other-${question.question.id}`">按我说的来</label>
                <span class="nbdev-lb-other-hint">Shift+Enter 换行 · Enter 收起 · 右下角可拖高</span>
                <button
                    v-if="question.question.type === 'multi' && !disabled"
                    type="button"
                    class="nbdev-lb-other-uncheck"
                    data-lightbox-other-uncheck="true"
                    @click="uncheckMultiOther"
                >
                    不选这项
                </button>
            </div>
            <div class="nbdev-lb-input-shell nbdev-lb-other-shell">
                <textarea
                    :id="`lb-other-${question.question.id}`"
                    ref="otherInputEl"
                    rows="4"
                    class="nbdev-lb-autogrow-ta nbdev-lb-other-input"
                    :value="currentComment"
                    :disabled="disabled"
                    placeholder="写下你的想法，按你说的来…"
                    aria-label="其他，按我说的来具体说明"
                    data-lightbox-other-input="true"
                    @input="onOtherInput"
                    @paste="onTextareaPaste($event, 'other')"
                    @compositionstart="onCompositionStart"
                    @compositionupdate="onCompositionUpdate($event, 'other')"
                    @compositionend="onCompositionEnd($event, 'other')"
                    @keydown="onOtherKeydown"
                    @mouseup="captureManualOtherHeight(otherInputEl)"
                    @pointerup="captureManualOtherHeight(otherInputEl)"
                />
            </div>
            <AttachmentStrip
                v-if="questionTiles.length > 0"
                :items="questionTiles"
                :removable="!disabled"
                :label="`${question.question.label}附的图片`"
                @remove="removeTile"
            />
        </div>

        <div
            v-else-if="question && question.question.type === 'text' && questionTiles.length > 0"
            class="nbdev-lb-other-pop"
            data-lightbox-text-attachments="true"
        >
            <AttachmentStrip
                :items="questionTiles"
                :removable="!disabled"
                :label="`${question.question.label}附的图片`"
                @remove="removeTile"
            />
        </div>

        <div
            v-else-if="question && clearedOtherUndo && clearedOtherUndo.questionId === question.question.id && !disabled"
            class="nbdev-lb-undo-pop"
            role="status"
            data-lightbox-other-undo-bar="true"
        >
            <span class="nbdev-lb-undo-text">已取消“按我说的来”并清空文字</span>
            <button
                type="button"
                class="nbdev-lb-problem-undo"
                data-lightbox-other-undo="true"
                @click="restoreClearedOther"
            >
                撤回
            </button>
        </div>

        <div
            v-else-if="question && problem"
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

        <div class="nbdev-lb-dock-row">
            <!-- 1. 关联题目快捷作答条 -->
            <div
                v-if="question"
                class="nbdev-lb-q-wrap"
                :data-lightbox-question="question.question.id"
            >
                <div
                    class="nbdev-lb-q-bar"
                    :class="{'is-text': question.question.type === 'text'}"
                    role="group"
                    :aria-label="`快捷作答：${question.question.label}`"
                >
                    <span class="nbdev-lb-q-title" :title="question.question.label">{{ questionDisplayTitle }}</span>

                    <div
                        v-if="question.question.type === 'text'"
                        class="nbdev-lb-text-wrap"
                    >
                        <div class="nbdev-lb-input-shell">
                            <textarea
                                ref="textInputEl"
                                rows="1"
                                class="nbdev-lb-autogrow-ta nbdev-lb-text-input"
                                :value="typeof currentValue === 'string' ? currentValue : ''"
                                :disabled="disabled"
                                placeholder="写一句答复（Shift+Enter 换行）"
                                :aria-label="question.question.label"
                                data-lightbox-text-input="true"
                                @input="onTextInput"
                                @paste="onTextareaPaste($event, 'text')"
                                @compositionstart="onCompositionStart"
                                @compositionupdate="onCompositionUpdate($event, 'text')"
                                @compositionend="onCompositionEnd($event, 'text')"
                                @keydown="onTextKeydown"
                            />
                        </div>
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
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
    touch-action: auto;
}

.nbdev-lb-dock-row {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 10px;
    flex-wrap: wrap;
    max-width: 100%;
    pointer-events: none;
}

.nbdev-lb-q-wrap {
    position: relative;
    pointer-events: auto;
    max-width: 100%;
}

.nbdev-lb-other-pop {
    pointer-events: auto;
    width: min(640px, 100%);
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow:
        0 0 0 1px var(--control-outline),
        var(--shadow-float);
}

.nbdev-lb-other-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 22px;
}

.nbdev-lb-other-hint {
    flex: 1;
    min-width: 0;
    font-size: 11.5px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nbdev-lb-other-uncheck {
    flex: none;
    margin-left: auto;
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--control-outline);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout),
                border-color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-other-uncheck:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nbdev-lb-undo-pop {
    pointer-events: auto;
    max-width: min(420px, 100%);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    box-shadow:
        0 0 0 1px var(--control-outline),
        var(--shadow-float);
}

.nbdev-lb-undo-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nbdev-lb-problem-pop {
    pointer-events: auto;
    max-width: min(420px, 100%);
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
    line-height: 22px;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--accent-main);
    white-space: nowrap;
}

.nbdev-lb-input-shell {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    padding: 4px 9px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--control-outline);
    background: var(--bg-input, var(--bg-main));
    transition: border-color var(--motion-fast) var(--ease-layout);
}

.nbdev-lb-other-shell {
    width: 100%;
    padding: 6px 9px;
    align-items: stretch;
}

.nbdev-lb-input-shell:focus-within {
    border-color: var(--accent-main);
}

.nbdev-lb-autogrow-ta {
    display: block;
    width: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    line-height: 18px;
    height: 18px;
    min-height: 18px;
    overflow-x: hidden;
    overflow-y: hidden;
    overflow-wrap: break-word;
    word-break: break-word;
    resize: none;
    outline: none;
    box-sizing: content-box;
}

.nbdev-lb-text-input {
    max-height: 72px;
}

.nbdev-lb-other-input {
    font-size: 13px;
    min-height: 72px;
    max-height: 55vh;
    resize: vertical;
}

.nbdev-lb-q-bar {
    display: inline-flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 38px;
    max-width: 100%;
    padding: 5px 6px 5px 11px;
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
    height: 28px;
    line-height: 28px;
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
    width: min(360px, 44vw);
    min-width: 0;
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

    .nbdev-lb-dock-row {
        gap: 6px;
        width: 100%;
    }

    .nbdev-lb-q-bar {
        padding: 5px 6px;
    }

    .nbdev-lb-q-bar.is-text {
        width: min(374px, calc(100vw - 16px));
    }

    .nbdev-lb-q-bar.is-text .nbdev-lb-text-wrap {
        flex: 1;
        width: auto;
    }

    .nbdev-lb-q-title {
        display: none;
    }

    .nbdev-lb-other-hint {
        display: none;
    }

    .nbdev-lb-step-info {
        width: min(196px, 56vw);
    }
}
</style>
