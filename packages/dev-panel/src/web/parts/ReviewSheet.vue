<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";
import type {AnswerAnnotation} from "../../core/annotations.js";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE, hasExplicitOtherOption, includesOtherValue, otherOptionValue} from "../../core/questions.js";
import {ATTACHMENT_MISSING_TEXT, activeQuestionsInOrder, answerAttachmentUrl, answerText, buildAnswerSubmission, cancelEditDraftQuestion, clearDraftQuestion, draftAttachmentKey, draftAttachmentUrl, evaluateAnswerDraft, formatSubmitLabel, hasLeadingQuestionNumber, insertDraftImagePlaceholders, isNewQuestion, isQuestionFilledInDraft, isQuestionOnPage, ownFlag, ownString, ownValue, removeDraftAttachmentByKey, safeAnswerString, setDraftValue, staleText, startEditDraftQuestion, type AnswerDraft, type AnswerSubmission} from "../host/answers.js";
import {attachmentKeySeq, imageBadgeLabel, planAttachmentSeqs, resolveDraftAttachmentSeqs, sortByAttachmentSeq} from "../host/attachment-placeholders.js";
import type {UploadJob} from "../host/answer-uploads.js";
import {relativeTime} from "../host/format.js";
import type {AckRecord, AnswerAttachment, AnswerRecord, NotifyAttempt, NotifyJob, QuestionState} from "../host/types.js";
import type {Notice} from "../host/writes.js";
import AnnotationList from "./AnnotationList.vue";
import AttachmentStrip, {type AttachmentTile} from "./AttachmentStrip.vue";
import ImageDropArea, {type ImageAttachSource} from "./ImageDropArea.vue";
import NotifyStatus from "./NotifyStatus.vue";
import QuestionPanel from "./QuestionPanel.vue";
import WriteResult from "./WriteResult.vue";

export type SheetView = "form" | "history" | "submitted";

export type SubmitReceipt = {
    answerId: string | null;
    title: string;
    commitText?: string;
    warnings?: string[];
    items: Array<{label: string; value: string; comment?: string | null}>;
    annotations: AnswerAnnotation[];
    note: string | null;
    attachmentCount: number;
    /** 本次提交保存后的附件列表（含最终序号 key），用于在回执里与 `[图 N]` 对照展示。 */
    attachments?: AnswerAttachment[];
};

/**
 * 产物页右下角浮动核对单（定稿 sheet 左栏 all-open）：不压暗画布、不推挤画面，
 * 单一可直接填写和改答的题目清单，右上角“交过 N 次”进入历史记录，提交后展示回执与采纳进度。
 * 契约见同名 .md。
 */
const props = withDefaults(defineProps<{
    open: boolean;
    view: SheetView;
    mode?: "floating" | "inline";
    questions: QuestionState[];
    answers: AnswerRecord[];
    acks: AckRecord[];
    version?: number | null;
    latestVersion: number;
    pending: boolean;
    slowText: string;
    disabledReason: string | null;
    errors: Record<string, string>;
    revealable?: boolean;
    missingAnnotationIds?: ReadonlySet<string>;
    annotatable?: boolean;
    uploads?: UploadJob[];
    attachmentBase?: string | null;
    notice?: Notice | null;
    receipt?: SubmitReceipt | null;
    notifyJobs?: NotifyJob[];
    notifyAttempts?: NotifyAttempt[];
    notifyPending?: boolean;
    notifyDismissed?: string[];
    notifyNotice?: Notice | null;
}>(), {
    mode: "floating",
    version: null,
    revealable: false,
    annotatable: false,
    uploads: () => [],
    attachmentBase: null,
    notice: null,
    receipt: null,
    notifyJobs: () => [],
    notifyAttempts: () => [],
    notifyPending: false,
    notifyDismissed: () => [],
    notifyNotice: null,
});

const emit = defineEmits<{
    close: [];
    "update:view": [view: SheetView];
    submit: [answer: AnswerSubmission];
    retry: [];
    dismissNotice: [];
    reveal: [id: string];
    revealAnnotation: [annotation: AnswerAnnotation];
    startAnnotate: [];
    attach: [questionId: string | null, files: File[], plannedSeqs?: Array<number | null>];
    dismissUpload: [key: string];
    notifySend: [job: NotifyJob, target: {paneId: string; sessionKey: string}];
    notifySkip: [job: NotifyJob];
    notifyReplaced: [job: NotifyJob];
    notifyDismiss: [attemptId: string];
    dismissNotifyNotice: [];
    goHome: [];
}>();

const draft = defineModel<AnswerDraft>("draft", {required: true});
const bodyEl = ref<HTMLElement | null>(null);
const noteEl = ref<HTMLTextAreaElement | null>(null);
const scrolled = ref(false);
/** 记住各题与总备注输入框最近一次的光标选区，点“附图片”按钮失焦或拖图时仍能精准落到原光标位。 */
const lastSelections = new Map<string, {field: "value" | "comment" | "note"; start: number; end: number}>();

function recordSelection(scopeKey: string, field: "value" | "comment" | "note", event: Event): void {
    const el = event.target;
    if (!(el instanceof HTMLTextAreaElement)) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    lastSelections.set(scopeKey, {field, start, end});
}

function findTextareaFor(questionId: string | null, field: "value" | "comment" | "note"): HTMLTextAreaElement | null {
    if (questionId === null || field === "note") return noteEl.value;
    if (field === "value") return bodyEl.value?.querySelector<HTMLTextAreaElement>(`[data-text-input="${questionId}"]`) ?? null;
    return bodyEl.value?.querySelector<HTMLTextAreaElement>(`[data-other-input="${questionId}"], [data-note-input="${questionId}"]`) ?? null;
}

function focusTextareaAt(questionId: string | null, field: "value" | "comment" | "note", caret: number): void {
    void nextTick(() => {
        const el = findTextareaFor(questionId, field);
        if (!el) return;
        el.focus();
        const clamped = Math.max(0, Math.min(el.value.length, caret));
        el.setSelectionRange(clamped, clamped);
    });
}

const uploading = computed(() => props.uploads.some((job) => job.state === "uploading"));
const evaluation = computed(() => evaluateAnswerDraft(props.questions, draft.value, uploading.value));
const activeQuestions = computed(() => activeQuestionsInOrder(props.questions));
const groups = computed(() => evaluation.value.groups);
const hasReadonlyHistoryQuestions = computed(() => groups.value.earlier.length > 0 || groups.value.closed.length > 0);
const hasControls = computed(() => activeQuestions.value.length > 0 || props.annotatable || draft.value.annotations.length > 0);

const note = computed({
    get: () => draft.value.note,
    set: (text: string) => {
        draft.value = {...draft.value, note: text};
    },
});

const ackedIds = computed(() => {
    const ids = new Set<string>();
    for (const ack of props.acks) {
        for (const answerId of ack.answers) ids.add(answerId);
    }
    return ids;
});

const orderedAnswers = computed(() => [...props.answers].sort((left, right) => right.answerId.localeCompare(left.answerId)));
const questionById = computed(() => new Map(props.questions.map((state) => [state.question.id, state.question])));

type DisplayOption = {value: string; label: string; ariaLabel?: string; isOther: boolean};

/** 构造单选/多选题展示选项：始终提供“其他，按我说的来”（按钮文“按我说的来”，无障碍名“其他，按我说的来”）。 */
function displayOptions(state: QuestionState): DisplayOption[] {
    const q = state.question;
    if (q.type !== "single" && q.type !== "multi") return [];
    const hasExplicitOther = hasExplicitOtherOption(q.options);
    const base: DisplayOption[] = q.options.map((opt) => {
        if (opt.value === "other") {
            const label = opt.label === BUILTIN_OTHER_LABEL || opt.label === "其他" ? "按我说的来" : opt.label;
            return {value: opt.value, label, ariaLabel: label === "按我说的来" ? "其他，按我说的来" : undefined, isOther: true};
        }
        return {value: opt.value, label: opt.label, isOther: false};
    });
    if (!hasExplicitOther) {
        base.push({value: BUILTIN_OTHER_VALUE, label: "按我说的来", ariaLabel: "其他，按我说的来", isOther: true});
    }
    return base;
}

/** 单选题控件风格：只按静态选项数与字长决定（始终计入推荐标记宽度），避免点击选中后切换布局导致跳动与失焦。 */
function singleLayout(state: QuestionState): "trough" | "chips" | "long-chips" {
    const opts = displayOptions(state);
    const maxLen = Math.max(0, ...opts.map((opt) => opt.label.length));
    if (maxLen > 12) return "long-chips";
    const effectiveMax = Math.max(0, ...opts.map((opt) => opt.label.length + (state.question.recommend.includes(opt.value) ? 2 : 0)));
    if (opts.length <= 3 && maxLen <= 8 && effectiveMax <= 9) return "trough";
    return "chips";
}

function isEditingAnswered(state: QuestionState): boolean {
    return state.state === "answered" && ownFlag(draft.value.editing, state.question.id);
}

/** 界面当前展示给用户的选中值：已答题未点改答时直接呈现已答值，改答中或待答时呈现草稿值。 */
function currentValue(state: QuestionState): unknown {
    const id = state.question.id;
    if (state.state === "answered" && !ownFlag(draft.value.editing, id)) return state.answer?.value;
    return ownValue(draft.value.values, id);
}

function currentComment(state: QuestionState): string {
    const id = state.question.id;
    if (state.state === "answered" && !ownFlag(draft.value.editing, id)) return state.answer?.comment ?? "";
    return ownString(draft.value.comments, id);
}

function hasAnswerSelected(state: QuestionState): boolean {
    const val = currentValue(state);
    if (state.question.type === "multi") return Array.isArray(val) && val.length > 0;
    if (state.question.type === "text") return typeof val === "string" && val.trim() !== "";
    return val !== undefined && val !== null && val !== "";
}

function isOtherSelected(state: QuestionState): boolean {
    return includesOtherValue(state.question, currentValue(state));
}

function showNoteBox(state: QuestionState): boolean {
    const id = state.question.id;
    if (isOtherSelected(state)) return true;
    if (state.state === "answered" && !ownFlag(draft.value.editing, id)) return (state.answer?.comment ?? "").trim() !== "";
    return ownFlag(draft.value.commenting, id) || ownString(draft.value.comments, id).trim() !== "";
}

function onPage(state: QuestionState): boolean {
    return props.revealable && isQuestionOnPage(state.question);
}

function hasExtra(state: QuestionState): boolean {
    const id = state.question.id;
    return showNoteBox(state)
        || draft.value.attachments.some((attachment) => attachment.questionId === id)
        || props.uploads.some((job) => job.questionId === id)
        || (state.answer?.attachments?.length ?? 0) > 0;
}

function canClearPending(state: QuestionState): boolean {
    if (state.state !== "open") return false;
    const id = state.question.id;
    return ownFlag(draft.value.touched, id)
        || ownValue(draft.value.values, id) !== undefined
        || ownString(draft.value.comments, id).trim() !== ""
        || draft.value.attachments.some((attachment) => attachment.questionId === id);
}

/** 已答题在未进入改答态被操作时，先平滑切入改答草稿，保证原回答与说明不丢失。 */
function ensureEditableDraft(state: QuestionState): AnswerDraft {
    if (state.state === "answered" && !ownFlag(draft.value.editing, state.question.id)) {
        return startEditDraftQuestion(draft.value, state);
    }
    return draft.value;
}

function questionError(id: string): string {
    return ownString(evaluation.value.problems, id) || ownString(props.errors, id);
}

function focusInputSelector(selector: string): void {
    void nextTick(() => {
        const el = bodyEl.value?.querySelector<HTMLElement>(selector);
        if (!el) return;
        el.focus();
        if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
            const len = el.value.length;
            el.setSelectionRange(len, len);
        }
    });
}

function pickSingle(state: QuestionState, val: unknown): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    draft.value = setDraftValue(base, state.question.id, val, false);
    const otherVal = otherOptionValue(state.question);
    if (otherVal !== null && (val === otherVal || val === BUILTIN_OTHER_VALUE)) {
        focusInputSelector(`[data-other-input="${state.question.id}"]`);
    }
}

function toggleMulti(state: QuestionState, val: string): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    const id = state.question.id;
    const rawPrev = ownValue(base.values, id);
    const prev = Array.isArray(rawPrev) ? [...(rawPrev as string[])] : [];
    const index = prev.indexOf(val);
    const added = index < 0;
    if (added) prev.push(val);
    else prev.splice(index, 1);
    draft.value = setDraftValue(base, id, prev, false);
    const otherVal = otherOptionValue(state.question);
    if (added && otherVal !== null && (val === otherVal || val === BUILTIN_OTHER_VALUE)) {
        focusInputSelector(`[data-other-input="${id}"]`);
    }
}

function onTextInput(state: QuestionState, text: string): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    draft.value = setDraftValue(base, state.question.id, text, false);
}

function onCommentInput(state: QuestionState, text: string): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    const id = state.question.id;
    draft.value = {
        ...base,
        comments: {...base.comments, [id]: text},
    };
}

function openNote(state: QuestionState): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    const id = state.question.id;
    draft.value = {
        ...base,
        commenting: {...base.commenting, [id]: true},
    };
    focusInputSelector(`[data-note-input="${id}"]`);
}

function onAttachQuestion(state: QuestionState, files: File[], source: ImageAttachSource): void {
    if (props.disabledReason !== null || props.pending) return;
    const base = ensureEditableDraft(state);
    const id = state.question.id;
    let field: "value" | "comment" = state.question.type === "text" ? "value" : "comment";
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;

    if (source.target instanceof HTMLTextAreaElement) {
        field = source.target.hasAttribute("data-text-input") ? "value" : "comment";
        selectionStart = source.target.selectionStart ?? source.target.value.length;
        selectionEnd = source.target.selectionEnd ?? selectionStart;
    } else {
        const remembered = lastSelections.get(id);
        if (remembered && (remembered.field === "comment" || (remembered.field === "value" && state.question.type === "text"))) {
            field = remembered.field;
            selectionStart = remembered.start;
            selectionEnd = remembered.end;
        }
    }

    const plannedSeqs = planAttachmentSeqs(base.attachments, props.uploads, files);
    const validSeqs = plannedSeqs.filter((seq): seq is number => seq !== null);
    if (validSeqs.length > 0) {
        const inserted = insertDraftImagePlaceholders(base, {
            questionId: id,
            field,
            seqs: validSeqs,
            selectionStart,
            selectionEnd,
        });
        draft.value = inserted.draft;
        lastSelections.set(id, {field, start: inserted.caret, end: inserted.caret});
        // 已挂载的输入框立刻同步 DOM 值与光标，保证连续两次极快粘贴（同一 tick 内）不会读到旧光标。
        const liveEl = source.target instanceof HTMLTextAreaElement ? source.target : findTextareaFor(id, field);
        if (liveEl) {
            liveEl.value = inserted.text;
            liveEl.setSelectionRange(inserted.caret, inserted.caret);
        }
        focusTextareaAt(id, field, inserted.caret);
    } else if (base !== draft.value) {
        draft.value = base;
    }
    emit("attach", id, files, plannedSeqs);
}

function onAttachNote(files: File[], source: ImageAttachSource): void {
    if (props.disabledReason !== null || props.pending) return;
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    if (source.target instanceof HTMLTextAreaElement) {
        selectionStart = source.target.selectionStart ?? source.target.value.length;
        selectionEnd = source.target.selectionEnd ?? selectionStart;
    } else {
        const remembered = lastSelections.get("__note__");
        if (remembered) {
            selectionStart = remembered.start;
            selectionEnd = remembered.end;
        }
    }
    const plannedSeqs = planAttachmentSeqs(draft.value.attachments, props.uploads, files);
    const validSeqs = plannedSeqs.filter((seq): seq is number => seq !== null);
    if (validSeqs.length > 0) {
        const inserted = insertDraftImagePlaceholders(draft.value, {
            questionId: null,
            field: "note",
            seqs: validSeqs,
            selectionStart,
            selectionEnd,
        });
        draft.value = inserted.draft;
        lastSelections.set("__note__", {field: "note", start: inserted.caret, end: inserted.caret});
        if (noteEl.value) {
            noteEl.value.value = inserted.text;
            noteEl.value.setSelectionRange(inserted.caret, inserted.caret);
        }
        focusTextareaAt(null, "note", inserted.caret);
    }
    emit("attach", null, files, plannedSeqs);
}

function clearPending(state: QuestionState): void {
    if (props.disabledReason !== null || props.pending) return;
    draft.value = clearDraftQuestion(draft.value, state.question.id);
}

function cancelEdit(state: QuestionState): void {
    if (props.disabledReason !== null || props.pending) return;
    draft.value = cancelEditDraftQuestion(draft.value, state.question.id);
}

function onTroughKeydown(event: KeyboardEvent, state: QuestionState, values: readonly unknown[], currentIdx: number): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (values.length <= 1) return;
    event.preventDefault();
    const nextIdx = (currentIdx + (event.key === "ArrowRight" ? 1 : -1) + values.length) % values.length;
    const nextVal = values[nextIdx];
    pickSingle(state, nextVal);
    const otherVal = otherOptionValue(state.question);
    if (otherVal === null || (nextVal !== otherVal && nextVal !== BUILTIN_OTHER_VALUE)) {
        const trough = (event.currentTarget as HTMLElement | null)?.closest(".nbdev-trough");
        const buttons = trough ? Array.from(trough.querySelectorAll<HTMLButtonElement>(".nbdev-trough-btn")) : [];
        buttons[nextIdx]?.focus();
    }
}

function updateAnnotation(id: string, text: string): void {
    draft.value = {
        ...draft.value,
        annotations: draft.value.annotations.map((item) => (item.id === id ? {...item, note: text} : item)),
    };
}

function removeAnnotation(id: string): void {
    draft.value = {
        ...draft.value,
        annotations: draft.value.annotations.filter((item) => item.id !== id),
    };
}

function tilesFor(questionId: string | null): AttachmentTile[] {
    const seqByAtt = resolveDraftAttachmentSeqs(draft.value.attachments);
    const ready = draft.value.attachments
        .filter((attachment) => attachment.questionId === questionId)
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
        .filter((job) => job.questionId === questionId)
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
}

function removeTile(key: string): void {
    if (draft.value.attachments.some((attachment) => draftAttachmentKey(attachment) === key)) {
        draft.value = removeDraftAttachmentByKey(draft.value, key);
    } else {
        emit("dismissUpload", key);
    }
}

function answeredTiles(attachments: readonly AnswerAttachment[] | undefined): AttachmentTile[] {
    const base = props.attachmentBase;
    if (!base || !attachments || attachments.length === 0) return [];
    return attachments.map((attachment, index) => {
        const seq = attachmentKeySeq(attachment.key, index + 1);
        return {
            key: attachment.key,
            name: attachment.name,
            src: answerAttachmentUrl(base, attachment.key),
            state: "ready",
            error: null,
            missingText: ATTACHMENT_MISSING_TEXT,
            width: attachment.width,
            height: attachment.height,
            size: attachment.size,
            badge: seq === null ? null : imageBadgeLabel(seq),
        };
    });
}

function historyTiles(answer: AnswerRecord): AttachmentTile[] {
    const base = props.attachmentBase;
    if (!base || !answer.attachments || answer.attachments.length === 0) return [];
    return answer.attachments.map((attachment, index) => {
        const seq = attachmentKeySeq(attachment.key, index + 1);
        return {
            key: attachment.key,
            name: attachment.name,
            src: answerAttachmentUrl(base, attachment.key),
            state: "ready",
            error: null,
            missingText: ATTACHMENT_MISSING_TEXT,
            width: attachment.width,
            height: attachment.height,
            size: attachment.size,
            badge: seq === null ? null : imageBadgeLabel(seq),
            caption: attachment.questionId === null ? "整份备注" : questionById.value.get(attachment.questionId)?.label ?? attachment.questionId,
        };
    });
}

function historyEntries(answer: AnswerRecord): Array<{label: string; value: string; comment: string}> {
    const entries: Array<{label: string; value: string; comment: string}> = [];
    const seen = new Set<string>();
    for (const [id, value] of Object.entries(answer.values)) {
        seen.add(id);
        const q = questionById.value.get(id);
        const label = q?.label ?? id;
        const text = q ? answerText(q, value) : safeAnswerString(value);
        const rawComment = Object.hasOwn(answer.comments, id) ? answer.comments[id] : undefined;
        const comment = typeof rawComment === "string" ? rawComment.trim() : "";
        entries.push({label, value: text, comment});
    }
    for (const [id, rawComment] of Object.entries(answer.comments)) {
        if (seen.has(id) || typeof rawComment !== "string" || rawComment.trim() === "") continue;
        const q = questionById.value.get(id);
        entries.push({label: q?.label ?? id, value: "", comment: rawComment.trim()});
    }
    return entries;
}

function isEmptyHistoryAnswer(answer: AnswerRecord): boolean {
    return historyEntries(answer).length === 0
        && (!answer.note || answer.note.trim() === "")
        && (answer.annotations?.length ?? 0) === 0
        && (answer.attachments?.length ?? 0) === 0;
}

/** 底部状态栏文字与跳转目标（校验报错优先于未答计数，避免出错时静默灰按钮却写“都答了”）。 */
const footerStatus = computed<{text: string; warn: boolean; jumpTargetId: string | null; jumpLabel: string}>(() => {
    if (props.slowText) return {text: props.slowText, warn: false, jumpTargetId: null, jumpLabel: ""};
    if (uploading.value) return {text: "图片还在上传", warn: false, jumpTargetId: null, jumpLabel: ""};
    const problemIds = Object.keys(evaluation.value.problems);
    if (problemIds.length > 0) {
        return {
            text: `有 ${problemIds.length} 处需要修改`,
            warn: true,
            jumpTargetId: problemIds[0]!,
            jumpLabel: "去改",
        };
    }
    if (evaluation.value.noteProblem) {
        return {
            text: "整份备注有误",
            warn: true,
            jumpTargetId: "__note__",
            jumpLabel: "去改",
        };
    }
    const emptyActive = activeQuestions.value
        .map((state, index) => ({state, num: index + 1}))
        .filter(({state}) => !isQuestionFilledInDraft(state, draft.value));
    const requiredEmpty = emptyActive.filter(({state}) => state.question.required);
    if (requiredEmpty.length > 0) {
        return {
            text: `第 ${requiredEmpty.map((entry) => entry.num).join("、")} 题必答`,
            warn: true,
            jumpTargetId: requiredEmpty[0]!.state.question.id,
            jumpLabel: "去答",
        };
    }
    if (emptyActive.length > 0) {
        return {
            text: `${emptyActive.length} 题没答`,
            warn: true,
            jumpTargetId: emptyActive[0]!.state.question.id,
            jumpLabel: "去答",
        };
    }
    if (activeQuestions.value.length > 0) {
        return {text: `${activeQuestions.value.length} 题都答了`, warn: false, jumpTargetId: null, jumpLabel: ""};
    }
    if (evaluation.value.annotationCount > 0) {
        return {text: `已标 ${evaluation.value.annotationCount} 处`, warn: false, jumpTargetId: null, jumpLabel: ""};
    }
    return {text: "可以附标注或备注", warn: false, jumpTargetId: null, jumpLabel: ""};
});

const submitLabel = computed(() => formatSubmitLabel(evaluation.value, note.value, activeQuestions.value.length));
const canSubmit = computed(() => evaluation.value.ready && !props.pending && props.disabledReason === null);
const headerTitle = computed(() => (props.view === "history" ? "以前交过的" : "核对"));

function onBodyScroll(): void {
    scrolled.value = (bodyEl.value?.scrollTop ?? 0) > 4;
}

watch(() => [props.open, props.view], () => {
    void nextTick(onBodyScroll);
});

function focusQuestion(id: string): void {
    if (props.view !== "form") emit("update:view", "form");
    void nextTick(() => {
        if (id === "__note__") {
            noteEl.value?.focus();
            return;
        }
        const card = bodyEl.value?.querySelector<HTMLElement>(`[data-q-card="${id}"]`);
        if (!card) return;
        card.scrollIntoView({block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
        const focusable = card.querySelector<HTMLElement>("button:not(:disabled), textarea:not(:disabled), input:not(:disabled)");
        focusable?.focus({preventScroll: true});
    });
}

function toggleHistory(): void {
    emit("update:view", props.view === "history" ? "form" : "history");
}

function submit(): void {
    if (!canSubmit.value) return;
    emit("submit", buildAnswerSubmission(props.questions, draft.value));
}

defineExpose({focusQuestion});
</script>

<template>
    <div
        v-if="mode === 'inline' || open"
        :class="mode === 'floating' ? 'nbdev-sheet-layer' : 'nbdev-sheet-inline-wrap'"
        data-review-sheet-root="true"
        :data-sheet-mode="mode"
        :data-sheet-view="view"
    >
        <!-- 手机端（<640px）浅遮罩，点遮罩关闭；桌面端隐藏，绝不压暗画布。 -->
        <div
            v-if="mode === 'floating'"
            class="nbdev-sheet-scrim"
            aria-hidden="true"
            @click="emit('close')"
        />

        <section
            id="nbdev-review-sheet"
            class="nbdev-sheet-card"
            :class="mode === 'inline' ? 'is-inline' : 'is-floating'"
            :role="mode === 'floating' ? 'dialog' : 'region'"
            aria-label="核对单"
            aria-modal="false"
            data-review-sheet="true"
        >
            <div v-if="mode === 'floating'" class="nbdev-sheet-handle" aria-hidden="true" />

            <!-- 头部：标题 + 右上角“交过 N 次” + 关闭 -->
            <header class="nbdev-sheet-head" :class="{'is-scrolled': scrolled}">
                <div class="nbdev-sheet-head-left">
                    <h2 class="nbdev-sheet-title">{{ headerTitle }}</h2>
                </div>
                <div class="nbdev-sheet-head-actions">
                    <button
                        v-if="orderedAnswers.length > 0 || view === 'history'"
                        type="button"
                        class="nbdev-sheet-ghost-btn nbdev-num"
                        :class="{'is-active': view === 'history'}"
                        data-sheet-action="toggle-history"
                        @click="toggleHistory"
                    >
                        {{ view === "history" ? "回到核对" : `交过 ${orderedAnswers.length} 次` }}
                    </button>
                    <button
                        v-if="mode === 'floating'"
                        type="button"
                        class="nbdev-sheet-icon-btn"
                        aria-label="收起核对单"
                        title="收起"
                        data-sheet-action="close"
                        @click="emit('close')"
                    >
                        <span class="i-lucide-x size-4" aria-hidden="true" />
                    </button>
                </div>
            </header>

            <!-- 中部滚动体（带 relative，符合 web-scroll-containers 契约） -->
            <div ref="bodyEl" class="nbdev-sheet-body relative" @scroll.passive="onBodyScroll">
                <!-- 1. 历史记录视图 -->
                <template v-if="view === 'history'">
                    <section v-if="notifyJobs.length > 0 || notifyAttempts.length > 0 || notifyNotice" class="nbdev-sheet-notify-box" aria-label="通知与采纳状态">
                        <NotifyStatus
                            :jobs="notifyJobs"
                            :attempts="notifyAttempts"
                            :pending="notifyPending"
                            :dismissed="notifyDismissed"
                            @send="(job, target) => emit('notifySend', job, target)"
                            @skip="(job) => emit('notifySkip', job)"
                            @replaced="(job) => emit('notifyReplaced', job)"
                            @dismiss="(attemptId) => emit('notifyDismiss', attemptId)"
                        />
                        <WriteResult v-if="notifyNotice" :notice="notifyNotice" @dismiss="emit('dismissNotifyNotice')" />
                    </section>

                    <p v-if="orderedAnswers.length === 0" class="nbdev-empty py-6 text-center">还没有交过答复</p>

                    <div v-else class="nbdev-history-list">
                        <article v-for="answer in orderedAnswers" :key="answer.answerId" class="nbdev-hist-item">
                            <div class="nbdev-hist-head">
                                <span class="nbdev-hist-when nbdev-num">{{ relativeTime(answer.submittedAt) }}</span>
                                <span class="nbdev-hist-status nbdev-num" :class="{'is-read': ackedIds.has(answer.answerId)}">
                                    第 {{ answer.artifactVersion }} 版 · {{ answer.submittedBy.kind === "developer" ? "面板" : "代录" }} · {{ ackedIds.has(answer.answerId) ? "会话已采纳" : "待采纳" }}
                                </span>
                            </div>
                            <div class="nbdev-hist-entries">
                                <div v-for="(entry, idx) in historyEntries(answer)" :key="idx" class="nbdev-hist-entry">
                                    <span class="nbdev-hist-q">{{ entry.label }}</span>
                                    <span v-if="entry.value" class="nbdev-hist-a">{{ entry.value }}</span>
                                    <span v-if="entry.comment" class="nbdev-hist-c">{{ entry.comment }}</span>
                                </div>
                                <div v-if="answer.note && answer.note.trim() !== ''" class="nbdev-hist-entry">
                                    <span class="nbdev-hist-q">整份备注</span>
                                    <span class="nbdev-hist-c whitespace-pre-wrap">{{ answer.note.trim() }}</span>
                                </div>
                                <p v-if="isEmptyHistoryAnswer(answer)" class="nbdev-hist-c m-0">没有改答案</p>
                            </div>
                            <AnnotationList
                                v-if="(answer.annotations ?? []).length > 0"
                                :annotations="answer.annotations!"
                                :editable="false"
                                @reveal="(ann) => emit('revealAnnotation', ann)"
                            />
                            <AttachmentStrip :items="historyTiles(answer)" label="这份答复附的图片" />
                        </article>
                    </div>
                </template>

                <!-- 2. 提交成功回执视图 -->
                <template v-else-if="view === 'submitted' && receipt">
                    <div class="nbdev-done-box">
                        <div class="nbdev-done-head">
                            <span class="nbdev-done-check" aria-hidden="true">
                                <span class="i-lucide-check size-3.5" />
                            </span>
                            <div class="min-w-0">
                                <p class="nbdev-done-title">交好了</p>
                                <p class="nbdev-done-sub nbdev-num">
                                    {{ receipt.title }}<template v-if="receipt.commitText"> · {{ receipt.commitText }}</template>
                                </p>
                            </div>
                        </div>

                        <div v-if="(receipt.warnings?.length ?? 0) > 0" class="nbdev-done-warnings" role="status" data-receipt-warnings="true">
                            <p class="nbdev-done-warnings-title">
                                <span class="i-lucide-triangle-alert size-3.5 shrink-0" aria-hidden="true" />
                                <span>服务端附注 {{ receipt.warnings!.length }} 条</span>
                            </p>
                            <ul class="nbdev-done-warnings-list">
                                <li v-for="(warning, idx) in receipt.warnings" :key="idx">{{ warning }}</li>
                            </ul>
                        </div>

                        <div v-if="receipt.items.length > 0 || receipt.annotations.length > 0 || receipt.note || receipt.attachmentCount > 0" class="nbdev-done-summary">
                            <div v-for="(item, idx) in receipt.items" :key="idx" class="nbdev-done-item">
                                <span class="nbdev-done-q">{{ item.label }}</span>
                                <span class="nbdev-done-a">
                                    {{ item.value }}
                                    <span v-if="item.comment" class="block text-[length:var(--text-xs)] font-normal text-[var(--text-secondary)]">{{ item.comment }}</span>
                                </span>
                            </div>
                            <div v-if="receipt.annotations.length > 0" class="nbdev-done-item">
                                <span class="nbdev-done-q">画布标注</span>
                                <span class="nbdev-done-a nbdev-num">{{ receipt.annotations.length }} 条</span>
                            </div>
                            <div v-if="receipt.note" class="nbdev-done-item">
                                <span class="nbdev-done-q">整份备注</span>
                                <span class="nbdev-done-a whitespace-pre-wrap">{{ receipt.note }}</span>
                            </div>
                            <div v-if="receipt.attachmentCount > 0" class="nbdev-done-item">
                                <span class="nbdev-done-q">附带图片</span>
                                <span class="nbdev-done-a nbdev-num">{{ receipt.attachmentCount }} 张</span>
                            </div>
                        </div>

                        <AttachmentStrip
                            v-if="(receipt.attachments?.length ?? 0) > 0 && attachmentBase"
                            :items="answeredTiles(receipt.attachments)"
                            label="这次提交附的图片"
                        />

                        <section class="nbdev-sheet-notify-box" aria-label="采纳与通知进度">
                            <NotifyStatus
                                :jobs="notifyJobs"
                                :attempts="notifyAttempts"
                                :pending="notifyPending"
                                :dismissed="notifyDismissed"
                                empty-text="已记入答复记录；会话下次读答复时会看到"
                                @send="(job, target) => emit('notifySend', job, target)"
                                @skip="(job) => emit('notifySkip', job)"
                                @replaced="(job) => emit('notifyReplaced', job)"
                                @dismiss="(attemptId) => emit('notifyDismiss', attemptId)"
                            />
                            <WriteResult v-if="notifyNotice" :notice="notifyNotice" @dismiss="emit('dismissNotifyNotice')" />
                        </section>
                    </div>
                </template>

                <!-- 3. 默认：平铺核对清单（all-open） -->
                <template v-else>
                    <p v-if="disabledReason" class="nbdev-hint">{{ disabledReason }}</p>

                    <div v-if="activeQuestions.length > 0" class="nbdev-q-list-open">
                        <div
                            v-for="(state, index) in activeQuestions"
                            :key="state.question.id"
                            class="nbdev-open-item"
                            :class="{
                                'is-unanswered': !isQuestionFilledInDraft(state, draft),
                                'has-extra': hasExtra(state),
                            }"
                            :data-q-card="state.question.id"
                        >
                            <ImageDropArea
                                v-slot="{pick}"
                                class="flex flex-col gap-1.5"
                                :disabled="disabledReason !== null || pending"
                                @files="(files, source) => onAttachQuestion(state, files, source)"
                            >
                                <div class="nbdev-open-head">
                                    <div class="nbdev-open-title-wrap">
                                        <span class="nbdev-open-q">
                                            <template v-if="!hasLeadingQuestionNumber(state.question.label)"><span class="nbdev-num">{{ index + 1 }}.</span>{{ " " }}</template>{{ state.question.label }}
                                        </span>
                                        <span v-if="isNewQuestion(state.question, latestVersion)" class="nbdev-cue-accent">新</span>
                                        <span v-if="!isQuestionOnPage(state.question)" class="nbdev-cue-muted">页面里没有</span>
                                        <span v-if="!isQuestionFilledInDraft(state, draft)" class="nbdev-cue-warn">
                                            {{ state.question.required ? "必答" : "没答" }}
                                        </span>
                                        <span v-else-if="isEditingAnswered(state)" class="nbdev-cue-accent">改答中</span>
                                        <span v-else-if="state.state === 'answered' && state.answer" class="nbdev-cue-muted nbdev-num">v{{ state.answer.artifactVersion }} 已答</span>
                                    </div>

                                    <div class="nbdev-open-tools">
                                        <button
                                            v-if="disabledReason === null && !isOtherSelected(state)"
                                            type="button"
                                            class="nbdev-sheet-icon-btn is-xs"
                                            :disabled="pending"
                                            :aria-label="`给第 ${index + 1} 题写一句`"
                                            title="写一句"
                                            data-q-action="open-note"
                                            @click="openNote(state)"
                                        >
                                            <span class="i-lucide-message-square size-3.5" aria-hidden="true" />
                                        </button>
                                        <button
                                            v-if="disabledReason === null"
                                            type="button"
                                            class="nbdev-sheet-icon-btn is-xs"
                                            :disabled="pending"
                                            :aria-label="`给第 ${index + 1} 题附图片`"
                                            title="附图片"
                                            data-q-action="add-image"
                                            @click="pick"
                                        >
                                            <span class="i-lucide-image size-3.5" aria-hidden="true" />
                                        </button>
                                        <button
                                            v-if="disabledReason === null && canClearPending(state)"
                                            type="button"
                                            class="nbdev-sheet-icon-btn is-xs"
                                            :disabled="pending"
                                            :aria-label="`清除第 ${index + 1} 题`"
                                            title="清除"
                                            data-q-action="clear"
                                            @click="clearPending(state)"
                                        >
                                            <span class="i-lucide-eraser size-3.5" aria-hidden="true" />
                                        </button>
                                        <button
                                            v-if="disabledReason === null && isEditingAnswered(state)"
                                            type="button"
                                            class="nbdev-sheet-icon-btn is-xs"
                                            :disabled="pending"
                                            :aria-label="`取消改答第 ${index + 1} 题`"
                                            title="取消改答"
                                            data-q-action="cancel-edit"
                                            @click="cancelEdit(state)"
                                        >
                                            <span class="i-lucide-undo-2 size-3.5" aria-hidden="true" />
                                        </button>
                                        <button
                                            v-if="onPage(state)"
                                            type="button"
                                            class="nbdev-sheet-icon-btn is-xs"
                                            :aria-label="`回到画面里的第 ${index + 1} 题`"
                                            title="回到画面"
                                            data-q-action="reveal"
                                            @click="emit('reveal', state.question.id)"
                                        >
                                            <span class="i-lucide-locate size-3.5" aria-hidden="true" />
                                        </button>
                                    </div>
                                </div>

                                <p v-if="state.question.about" class="nbdev-cue-muted m-0">关于 {{ state.question.about }}</p>
                                <p v-if="state.stale" class="nbdev-stale-cue">{{ staleText(state) }}</p>

                                <!-- 单选题 -->
                                <template v-if="state.question.type === 'single'">
                                    <div
                                        v-if="singleLayout(state) === 'trough'"
                                        class="nbdev-trough"
                                        role="radiogroup"
                                        :aria-label="state.question.label"
                                    >
                                        <button
                                            v-for="(opt, optIdx) in displayOptions(state)"
                                            :key="opt.value"
                                            type="button"
                                            class="nbdev-trough-btn"
                                            :class="{'is-selected': currentValue(state) === opt.value}"
                                            role="radio"
                                            :aria-checked="currentValue(state) === opt.value"
                                            :aria-label="opt.ariaLabel"
                                            :disabled="disabledReason !== null || pending"
                                            :data-opt-val="opt.value"
                                            @click="pickSingle(state, opt.value)"
                                            @keydown="onTroughKeydown($event, state, displayOptions(state).map((o) => o.value), optIdx)"
                                        >
                                            <span>{{ opt.label }}</span>
                                            <span v-if="!hasAnswerSelected(state) && state.question.recommend.includes(opt.value)" class="nbdev-opt-rec">推荐</span>
                                        </button>
                                    </div>
                                    <div
                                        v-else
                                        class="nbdev-chip-wrap"
                                        :class="{'is-long': singleLayout(state) === 'long-chips'}"
                                        role="radiogroup"
                                        :aria-label="state.question.label"
                                    >
                                        <button
                                            v-for="opt in displayOptions(state)"
                                            :key="opt.value"
                                            type="button"
                                            class="nbdev-opt-chip"
                                            :class="{'is-selected': currentValue(state) === opt.value}"
                                            role="radio"
                                            :aria-checked="currentValue(state) === opt.value"
                                            :aria-label="opt.ariaLabel"
                                            :disabled="disabledReason !== null || pending"
                                            :data-opt-val="opt.value"
                                            @click="pickSingle(state, opt.value)"
                                        >
                                            <span v-if="currentValue(state) === opt.value" class="i-lucide-check nbdev-opt-check" aria-hidden="true" />
                                            <span>{{ opt.label }}</span>
                                            <span v-if="!hasAnswerSelected(state) && state.question.recommend.includes(opt.value)" class="nbdev-opt-rec">推荐</span>
                                        </button>
                                    </div>
                                </template>

                                <!-- 多选题 -->
                                <div
                                    v-else-if="state.question.type === 'multi'"
                                    class="nbdev-chip-wrap"
                                    role="group"
                                    :aria-label="state.question.label"
                                >
                                    <button
                                        v-for="opt in displayOptions(state)"
                                        :key="opt.value"
                                        type="button"
                                        class="nbdev-opt-chip"
                                        :class="{'is-selected': Array.isArray(currentValue(state)) && (currentValue(state) as string[]).includes(opt.value)}"
                                        role="checkbox"
                                        :aria-checked="Array.isArray(currentValue(state)) && (currentValue(state) as string[]).includes(opt.value)"
                                        :aria-label="opt.ariaLabel"
                                        :disabled="disabledReason !== null || pending"
                                        :data-opt-val="opt.value"
                                        @click="toggleMulti(state, opt.value)"
                                    >
                                        <span
                                            v-if="Array.isArray(currentValue(state)) && (currentValue(state) as string[]).includes(opt.value)"
                                            class="i-lucide-check nbdev-opt-check"
                                            aria-hidden="true"
                                        />
                                        <span>{{ opt.label }}</span>
                                        <span v-if="!hasAnswerSelected(state) && state.question.recommend.includes(opt.value)" class="nbdev-opt-rec">推荐</span>
                                    </button>
                                </div>

                                <!-- 确认题 -->
                                <div
                                    v-else-if="state.question.type === 'confirm'"
                                    class="nbdev-trough"
                                    role="radiogroup"
                                    :aria-label="state.question.label"
                                >
                                    <button
                                        type="button"
                                        class="nbdev-trough-btn"
                                        :class="{'is-selected': currentValue(state) === true}"
                                        role="radio"
                                        :aria-checked="currentValue(state) === true"
                                        :disabled="disabledReason !== null || pending"
                                        data-opt-val="true"
                                        @click="pickSingle(state, true)"
                                        @keydown="onTroughKeydown($event, state, [true, false], 0)"
                                    >
                                        同意
                                    </button>
                                    <button
                                        type="button"
                                        class="nbdev-trough-btn"
                                        :class="{'is-selected': currentValue(state) === false}"
                                        role="radio"
                                        :aria-checked="currentValue(state) === false"
                                        :disabled="disabledReason !== null || pending"
                                        data-opt-val="false"
                                        @click="pickSingle(state, false)"
                                        @keydown="onTroughKeydown($event, state, [true, false], 1)"
                                    >
                                        不同意
                                    </button>
                                </div>

                                <!-- 文字题 -->
                                <textarea
                                    v-else
                                    class="nbdev-input-auto"
                                    rows="1"
                                    :value="typeof currentValue(state) === 'string' ? (currentValue(state) as string) : ''"
                                    :disabled="disabledReason !== null || pending"
                                    placeholder="写在这里"
                                    :aria-label="state.question.label"
                                    :data-text-input="state.question.id"
                                    @input="onTextInput(state, ($event.target as HTMLTextAreaElement).value); recordSelection(state.question.id, 'value', $event)"
                                    @focus="recordSelection(state.question.id, 'value', $event)"
                                    @select="recordSelection(state.question.id, 'value', $event)"
                                    @keyup="recordSelection(state.question.id, 'value', $event)"
                                    @mouseup="recordSelection(state.question.id, 'value', $event)"
                                />

                                <!-- “按我说的来”或“写一句”展开的自适应说明框 -->
                                <textarea
                                    v-if="showNoteBox(state)"
                                    class="nbdev-input-auto"
                                    rows="1"
                                    :value="currentComment(state)"
                                    :disabled="disabledReason !== null || pending"
                                    :placeholder="isOtherSelected(state) ? '写下你的想法，按你说的来…' : '写一句（可选）'"
                                    :aria-label="`${state.question.label}：补充说明`"
                                    :data-other-input="isOtherSelected(state) ? state.question.id : undefined"
                                    :data-note-input="!isOtherSelected(state) ? state.question.id : undefined"
                                    @input="onCommentInput(state, ($event.target as HTMLTextAreaElement).value); recordSelection(state.question.id, 'comment', $event)"
                                    @focus="recordSelection(state.question.id, 'comment', $event)"
                                    @select="recordSelection(state.question.id, 'comment', $event)"
                                    @keyup="recordSelection(state.question.id, 'comment', $event)"
                                    @mouseup="recordSelection(state.question.id, 'comment', $event)"
                                />

                                <!-- 已有已提交答复的附图（未改答时只读展示） -->
                                <AttachmentStrip
                                    v-if="state.state === 'answered' && !isEditingAnswered(state) && (state.answer?.attachments?.length ?? 0) > 0"
                                    :items="answeredTiles(state.answer?.attachments)"
                                    :label="`${state.question.label}的答复附的图片`"
                                />

                                <!-- 草稿附图 -->
                                <AttachmentStrip
                                    :items="tilesFor(state.question.id)"
                                    :removable="disabledReason === null"
                                    :label="`${state.question.label}附的图片`"
                                    @remove="removeTile"
                                />

                                <p v-if="questionError(state.question.id)" class="nbdev-danger nbdev-small m-0" role="alert">
                                    {{ questionError(state.question.id) }}
                                </p>
                            </ImageDropArea>
                        </div>
                    </div>

                    <!-- 无题产物时的空态提示 -->
                    <section v-else-if="annotatable && draft.annotations.length === 0 && disabledReason === null" class="flex items-center justify-between gap-2 py-2" aria-label="标注">
                        <span class="nbdev-empty">这张板子没有提问，可以直接在画面上框选标注或写备注</span>
                        <Button size="sm" variant="secondary" icon-class="i-lucide-highlighter" @click="emit('startAnnotate')">开始标注</Button>
                    </section>
                    <p v-else-if="!hasReadonlyHistoryQuestions && draft.annotations.length === 0" class="nbdev-empty py-4 text-center">
                        {{ disabledReason ? "当前版本没有题目" : "当前没有题目" }}
                    </p>

                    <!-- 草稿标注区 -->
                    <div v-if="draft.annotations.length > 0" class="nbdev-sec-group">
                        <AnnotationList
                            title="标注"
                            :annotations="draft.annotations"
                            :missing-ids="missingAnnotationIds"
                            :editable="disabledReason === null"
                            :disabled="pending"
                            @reveal="(ann) => emit('revealAnnotation', ann)"
                            @update="updateAnnotation"
                            @remove="removeAnnotation"
                        />
                    </div>

                    <!-- 之前几版的题 / 已取代与撤回 -->
                    <div v-if="hasReadonlyHistoryQuestions" class="nbdev-sec-group">
                        <QuestionPanel
                            :questions="questions"
                            :version="version ?? latestVersion"
                            :latest-version="latestVersion"
                            :attachment-base="attachmentBase"
                            answering
                        />
                    </div>
                </template>
            </div>

            <!-- 底部：核对提交栏 -->
            <footer v-if="view === 'form' && ((hasControls && disabledReason === null) || notice)" class="nbdev-sheet-foot">
                <WriteResult
                    v-if="notice"
                    :notice="notice"
                    :retry-disabled="pending"
                    @dismiss="emit('dismissNotice')"
                    @retry="emit('retry')"
                />

                <template v-if="hasControls && disabledReason === null">
                    <ImageDropArea
                        v-slot="{pick}"
                        class="flex flex-col gap-1.5"
                        :disabled="pending"
                        @files="onAttachNote"
                    >
                        <div class="nbdev-note-bar">
                            <textarea
                                ref="noteEl"
                                v-model="note"
                                rows="1"
                                class="nbdev-note-input"
                                :disabled="pending"
                                placeholder="给整份写一句"
                                aria-label="整份备注"
                                data-sheet-note="true"
                                @input="recordSelection('__note__', 'note', $event)"
                                @focus="recordSelection('__note__', 'note', $event)"
                                @select="recordSelection('__note__', 'note', $event)"
                                @keyup="recordSelection('__note__', 'note', $event)"
                                @mouseup="recordSelection('__note__', 'note', $event)"
                            />
                            <button
                                type="button"
                                class="nbdev-sheet-icon-btn is-xs"
                                :disabled="pending"
                                aria-label="给整份备注附图片"
                                title="附图片"
                                data-sheet-action="add-note-image"
                                @click="pick"
                            >
                                <span class="i-lucide-image size-3.5" aria-hidden="true" />
                            </button>
                        </div>
                        <AttachmentStrip :items="tilesFor(null)" :removable="true" label="备注附的图片" @remove="removeTile" />
                        <p v-if="evaluation.noteProblem" class="nbdev-danger nbdev-small m-0" role="alert">{{ evaluation.noteProblem }}</p>
                    </ImageDropArea>

                    <div class="nbdev-submit-row">
                        <span class="nbdev-status-wrap" role="status">
                            <span class="nbdev-sheet-status nbdev-num" :class="{'is-warn': footerStatus.warn}">{{ footerStatus.text }}</span>
                            <button
                                v-if="footerStatus.jumpTargetId"
                                type="button"
                                class="nbdev-status-jump"
                                data-sheet-action="jump-missing"
                                @click="focusQuestion(footerStatus.jumpTargetId)"
                            >
                                {{ footerStatus.jumpLabel }}
                            </button>
                        </span>
                        <div class="nbdev-submit-actions">
                            <Button
                                variant="primary"
                                :loading="pending"
                                :disabled="!canSubmit"
                                data-sheet-action="submit"
                                @click="submit"
                            >
                                <span class="nbdev-num">{{ submitLabel }}</span>
                            </Button>
                        </div>
                    </div>
                </template>
            </footer>

            <!-- 底部：提交回执栏 -->
            <footer v-else-if="view === 'submitted'" class="nbdev-sheet-foot">
                <div class="nbdev-submit-row">
                    <span class="nbdev-sheet-status">已保存为最新答复</span>
                    <div class="nbdev-submit-actions">
                        <Button size="sm" variant="ghost" data-sheet-action="go-home" @click="emit('goHome')">回首页</Button>
                        <Button size="sm" variant="secondary" data-sheet-action="reopen-edit" @click="emit('update:view', 'form')">再改改</Button>
                        <Button v-if="mode === 'floating'" size="sm" variant="primary" data-sheet-action="close-after-submit" @click="emit('close')">收起</Button>
                    </div>
                </div>
            </footer>
        </section>
    </div>
</template>

<style scoped>
.nbdev-sheet-layer {
    position: absolute;
    inset: 0;
    z-index: 30;
    pointer-events: none;
}

.nbdev-sheet-scrim {
    display: none;
}

.nbdev-sheet-inline-wrap {
    width: 100%;
    max-width: 44rem;
    margin: 0 auto;
    padding: 16px;
}

.nbdev-sheet-card {
    --nbdev-trough-bg: color-mix(in srgb, var(--text-main) 6%, transparent);
    --nbdev-trough-selected-bg: var(--bg-panel);
    --nbdev-trough-selected-ring: color-mix(in srgb, var(--accent-main) 44%, transparent);
    --nbdev-chip-selected-bg: color-mix(in srgb, var(--accent-main) 8.5%, var(--bg-panel));
    --nbdev-chip-selected-ring: color-mix(in srgb, var(--accent-main) 58%, transparent);
    --nbdev-soft-fill: color-mix(in srgb, var(--text-main) 6.5%, transparent);
    --nbdev-soft-fill-hover: color-mix(in srgb, var(--text-main) 12%, transparent);
    --nbdev-recess-bg: color-mix(in srgb, var(--text-main) 3.4%, transparent);
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-window);
    background: var(--panel-surface);
    color: var(--text-main);
    overflow: hidden;
}

:global(:root[data-nb-appearance="dark"]) .nbdev-sheet-card {
    --nbdev-trough-bg: color-mix(in srgb, var(--text-main) 7%, transparent);
    --nbdev-trough-selected-bg: color-mix(in srgb, var(--accent-main) 14%, var(--bg-hover));
    --nbdev-trough-selected-ring: color-mix(in srgb, var(--accent-main) 52%, transparent);
    --nbdev-chip-selected-bg: color-mix(in srgb, var(--accent-main) 17%, var(--bg-panel));
    --nbdev-chip-selected-ring: color-mix(in srgb, var(--accent-main) 62%, transparent);
    --nbdev-soft-fill: color-mix(in srgb, var(--text-main) 7.5%, transparent);
    --nbdev-soft-fill-hover: color-mix(in srgb, var(--text-main) 14%, transparent);
    --nbdev-recess-bg: color-mix(in srgb, var(--text-main) 4.2%, transparent);
}

.nbdev-sheet-card.is-floating {
    position: absolute;
    right: 16px;
    bottom: 16px;
    width: min(436px, calc(100% - 32px));
    max-height: min(760px, calc(100% - 32px));
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 18%, transparent),
        0 4px 12px color-mix(in srgb, var(--shadow-color) 8%, transparent),
        0 20px 52px -12px color-mix(in srgb, var(--shadow-color) 20%, transparent);
    animation: nbdev-sheet-in var(--motion-move) var(--ease-layout);
}

:global(:root[data-nb-appearance="dark"]) .nbdev-sheet-card.is-floating {
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 11%, transparent),
        inset 0 1px 0 rgb(255 255 255 / 0.06),
        0 12px 32px color-mix(in srgb, var(--shadow-color) 48%, transparent),
        0 28px 68px -12px color-mix(in srgb, var(--shadow-color) 62%, transparent);
}

.nbdev-sheet-card.is-inline {
    border: 1px solid var(--divider);
}

@keyframes nbdev-sheet-in {
    from {
        opacity: 0;
        transform: translateY(8px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.nbdev-sheet-handle {
    display: none;
}

/* ---- Header ---- */
.nbdev-sheet-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 15px 18px 10px;
    position: relative;
    z-index: 3;
}

.nbdev-sheet-head.is-scrolled::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -10px;
    height: 10px;
    pointer-events: none;
    background: linear-gradient(var(--panel-surface), transparent);
}

.nbdev-sheet-head-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nbdev-sheet-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 22px;
    color: var(--text-main);
}

.nbdev-sheet-head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
}

.nbdev-sheet-ghost-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: var(--control-h-sm);
    padding: 0 9px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout);
}

.nbdev-sheet-ghost-btn:hover {
    background: var(--nbdev-soft-fill);
    color: var(--text-main);
}

.nbdev-sheet-ghost-btn.is-active {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    color: var(--accent-text, var(--accent-main));
}

.nbdev-sheet-icon-btn {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex: none;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout);
}

.nbdev-sheet-icon-btn.is-xs {
    width: 24px;
    height: 24px;
    border-radius: 6px;
}

.nbdev-sheet-icon-btn:hover:not(:disabled) {
    background: var(--nbdev-soft-fill);
    color: var(--text-main);
}

.nbdev-sheet-icon-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

/* ---- Body ---- */
.nbdev-sheet-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px 18px 14px;
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.nbdev-q-list-open {
    display: flex;
    flex-direction: column;
    gap: 15px;
}

.nbdev-open-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.nbdev-open-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    min-height: 20px;
}

.nbdev-open-title-wrap {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px 6px;
    min-width: 0;
    flex: 1;
}

.nbdev-open-q {
    font-size: 12.5px;
    font-weight: 500;
    line-height: 18px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.nbdev-open-item.is-unanswered .nbdev-open-q {
    color: var(--text-secondary);
}

.nbdev-cue-warn {
    font-size: 12px;
    font-weight: 500;
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
    white-space: nowrap;
}

.nbdev-cue-muted {
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
}

.nbdev-cue-accent {
    font-size: 12px;
    font-weight: 500;
    color: var(--accent-text, var(--accent-main));
    white-space: nowrap;
}

.nbdev-stale-cue {
    margin: 0;
    font-size: 12px;
    line-height: 17px;
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
}

.nbdev-open-tools {
    display: flex;
    align-items: center;
    gap: 1px;
    flex: none;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbdev-open-item:hover .nbdev-open-tools,
.nbdev-open-item:focus-within .nbdev-open-tools,
.nbdev-open-item.has-extra .nbdev-open-tools {
    opacity: 1;
}

@media (hover: none), (pointer: coarse) {
    .nbdev-open-tools {
        opacity: 1;
    }
}

/* ---- Segmented Trough ---- */
.nbdev-trough {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 2px;
    padding: 2.5px;
    border-radius: 8px;
    background: var(--nbdev-trough-bg);
}

.nbdev-trough-btn {
    min-height: 30px;
    padding: 4px 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 13px;
    font-weight: 400;
    line-height: 18px;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    text-align: center;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout),
                box-shadow var(--motion-fast) var(--ease-layout);
}

.nbdev-trough-btn:hover:not(:disabled) {
    color: var(--text-main);
}

.nbdev-trough-btn.is-selected {
    background: var(--nbdev-trough-selected-bg);
    color: var(--accent-text, var(--accent-main));
    font-weight: 550;
    box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.35),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 16%, transparent),
        0 0 0 1px var(--nbdev-trough-selected-ring);
}

:global(:root[data-nb-appearance="dark"]) .nbdev-trough-btn.is-selected {
    box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.12),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 45%, transparent),
        0 0 0 1px var(--nbdev-trough-selected-ring);
}

.nbdev-trough-btn:disabled {
    cursor: default;
}

/* ---- Soft-fill Option Chips ---- */
.nbdev-chip-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.nbdev-chip-wrap.is-long {
    flex-direction: column;
    gap: 5px;
}

.nbdev-opt-chip {
    min-height: 30px;
    padding: 5px 11px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: var(--nbdev-soft-fill);
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 400;
    line-height: 18px;
    text-align: left;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout),
                box-shadow var(--motion-fast) var(--ease-layout);
}

.nbdev-chip-wrap.is-long .nbdev-opt-chip {
    width: 100%;
    padding: 7px 11px;
    align-items: flex-start;
}

.nbdev-opt-chip:hover:not(:disabled) {
    background: var(--nbdev-soft-fill-hover);
    color: var(--text-main);
}

.nbdev-opt-chip.is-selected {
    background: var(--nbdev-chip-selected-bg);
    color: var(--accent-text, var(--accent-main));
    font-weight: 550;
    box-shadow:
        inset 0 0 0 1px var(--nbdev-chip-selected-ring),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 8%, transparent);
}

.nbdev-opt-chip:disabled {
    cursor: default;
}

.nbdev-opt-check {
    width: 13px;
    height: 13px;
    margin-top: 2px;
    flex: none;
    color: var(--accent-main);
}

.nbdev-opt-rec {
    font-size: 11px;
    font-weight: 500;
    color: var(--accent-text, var(--accent-main));
    opacity: 0.85;
    white-space: nowrap;
    flex: none;
}

/* ---- Auto-sizing Textarea ---- */
.nbdev-input-auto {
    display: block;
    width: 100%;
    min-height: 34px;
    max-height: 136px;
    padding: 6px 11px;
    border-radius: var(--radius-control);
    border: 1px solid var(--control-outline);
    background: var(--bg-input);
    box-shadow: inset 0 1px 1.5px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    font: inherit;
    font-size: 13.5px;
    line-height: 20px;
    color: var(--text-main);
    resize: none;
    field-sizing: content;
    overflow-y: auto;
    transition: border-color var(--motion-fast) var(--ease-layout),
                box-shadow var(--motion-fast) var(--ease-layout);
}

.nbdev-input-auto:hover:not(:disabled) {
    border-color: var(--control-outline-hover);
}

.nbdev-input-auto:focus-visible {
    outline: none;
    border-color: var(--focus-outline);
    box-shadow: var(--focus-ring);
}

.nbdev-input-auto::placeholder {
    color: var(--text-muted);
}

/* ---- Sections / History / Receipt ---- */
.nbdev-sec-group {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--divider);
}

.nbdev-sheet-notify-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-control);
    background: var(--nbdev-recess-bg);
    border: 1px solid var(--divider);
}

.nbdev-history-list {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.nbdev-hist-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.nbdev-hist-item + .nbdev-hist-item {
    padding-top: 14px;
    border-top: 1px solid var(--divider);
}

.nbdev-hist-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.nbdev-hist-when {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text-main);
}

.nbdev-hist-status {
    font-size: 12px;
    color: var(--text-muted);
}

.nbdev-hist-status.is-read {
    color: color-mix(in srgb, var(--status-success) 84%, var(--text-main));
}

.nbdev-hist-entries {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.nbdev-hist-entry {
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.nbdev-hist-q {
    font-size: 12px;
    color: var(--text-muted);
}

.nbdev-hist-a {
    font-size: 13px;
    color: var(--text-main);
}

.nbdev-hist-c {
    font-size: 12.5px;
    color: var(--text-secondary);
}

.nbdev-done-box {
    padding: 4px 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.nbdev-done-head {
    display: flex;
    align-items: center;
    gap: 10px;
}

.nbdev-done-check {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--status-success) 13%, transparent);
    color: color-mix(in srgb, var(--status-success) 84%, var(--text-main));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
}

.nbdev-done-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-main);
}

.nbdev-done-sub {
    margin: 2px 0 0;
    font-size: 12.5px;
    color: var(--text-muted);
}

.nbdev-done-warnings {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    border: 1px solid color-mix(in srgb, var(--status-warning) 30%, transparent);
    background: color-mix(in srgb, var(--status-warning) 9%, var(--panel-surface));
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
    font-size: 12.5px;
    line-height: 18px;
}

.nbdev-done-warnings-title {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 550;
}

.nbdev-done-warnings-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--text-secondary);
}

.nbdev-done-summary {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.nbdev-done-item {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
    line-height: 19px;
}

.nbdev-done-q {
    color: var(--text-muted);
    flex: 0 1 44%;
}

.nbdev-done-a {
    color: var(--text-main);
    font-weight: 500;
    text-align: right;
    flex: 1;
    overflow-wrap: anywhere;
}

/* ---- Footer ---- */
.nbdev-sheet-foot {
    flex: none;
    padding: 10px 18px 14px;
    border-top: 1px solid var(--divider);
    background: var(--panel-surface);
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.nbdev-note-bar {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    padding: 0 4px 0 10px;
    min-height: 32px;
    border-radius: var(--radius-control);
    background: var(--nbdev-recess-bg);
    border: 1px solid transparent;
    transition: border-color var(--motion-fast) var(--ease-layout),
                background-color var(--motion-fast) var(--ease-layout),
                box-shadow var(--motion-fast) var(--ease-layout);
}

.nbdev-note-bar .nbdev-sheet-icon-btn {
    margin-bottom: 3px;
}

.nbdev-note-bar:hover {
    border-color: var(--divider);
}

.nbdev-note-bar:focus-within {
    background: var(--bg-input);
    border-color: var(--focus-outline);
    box-shadow: var(--focus-ring);
}

.nbdev-note-input {
    flex: 1;
    min-width: 0;
    min-height: 30px;
    max-height: 110px;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: 13px;
    line-height: 20px;
    color: var(--text-main);
    padding: 5px 0;
    margin: 0;
    resize: none;
    field-sizing: content;
    overflow-y: auto;
    outline: none;
}

.nbdev-note-input::placeholder {
    color: var(--text-muted);
}

.nbdev-submit-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.nbdev-status-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
}

.nbdev-sheet-status {
    font-size: 12.5px;
    line-height: 18px;
    color: var(--text-muted);
}

.nbdev-sheet-status.is-warn {
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
    font-weight: 500;
}

.nbdev-status-jump {
    border: 0;
    background: transparent;
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--accent-text, var(--accent-main));
    padding: 2px 6px;
    border-radius: 5px;
    cursor: pointer;
}

.nbdev-status-jump:hover {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

.nbdev-submit-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
}

@media (prefers-reduced-motion: reduce) {
    .nbdev-sheet-card.is-floating {
        animation: none;
    }
}

/* ---- Mobile (<640px): Bottom pull-up drawer ---- */
@media (max-width: 639px) {
    .nbdev-sheet-scrim {
        display: block;
        position: fixed;
        inset: 0;
        background: color-mix(in srgb, var(--shadow-color) 28%, transparent);
        pointer-events: auto;
    }

    .nbdev-sheet-card.is-floating {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100%;
        max-width: 100%;
        height: 82vh;
        max-height: 82vh;
        border-radius: 18px 18px 0 0;
        animation: nbdev-sheet-up var(--motion-move) var(--ease-layout);
    }

    @keyframes nbdev-sheet-up {
        from {
            transform: translateY(100%);
        }
        to {
            transform: translateY(0);
        }
    }

    .nbdev-sheet-handle {
        display: block;
        width: 38px;
        height: 4px;
        border-radius: 999px;
        background: var(--border-strong);
        margin: 8px auto 2px;
        flex: none;
    }

    .nbdev-sheet-head {
        padding: 6px 14px 10px;
    }

    .nbdev-sheet-body {
        padding: 2px 14px 14px;
    }

    .nbdev-sheet-foot {
        padding: 10px 14px 14px;
    }

    .nbdev-sheet-inline-wrap {
        padding: 12px;
    }
}
</style>
