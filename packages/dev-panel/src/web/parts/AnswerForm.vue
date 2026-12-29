<script setup lang="ts">
import {Badge, Button, Field, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";
import type {AnswerAnnotation} from "../../core/annotations.js";
import {includesOtherValue} from "../../core/questions.js";
import {ATTACHMENT_MISSING_TEXT, answerAttachmentUrl, answerText, buildAnswerSubmission, cancelEditDraftQuestion, clearDraftQuestion, draftAttachmentKey, draftAttachmentUrl, evaluateAnswerDraft, formatSubmitLabel, insertDraftImagePlaceholders, isNewQuestion, isQuestionOnPage, ownFlag, ownString, ownValue, removeDraftAttachmentByKey, setDraftValue, staleText, startEditDraftQuestion, type AnswerDraft, type AnswerSubmission} from "../host/answers.js";
import {attachmentKeySeq, imageBadgeLabel, planAttachmentSeqs, resolveDraftAttachmentSeqs, sortByAttachmentSeq} from "../host/attachment-placeholders.js";
import type {UploadJob} from "../host/answer-uploads.js";
import {relativeTime} from "../host/format.js";
import type {AnswerAttachment, QuestionState} from "../host/types.js";
import AnnotationList from "./AnnotationList.vue";
import AttachmentStrip, {type AttachmentTile} from "./AttachmentStrip.vue";
import ImageDropArea, {type ImageAttachSource} from "./ImageDropArea.vue";
import QuestionControl from "./QuestionControl.vue";

/**
 * 产物页侧栏的答复表单：待答的题给控件，已答的题只读、点“改答”才给控件；之前几版留下的题不进表单（宿主经 `readonly` 插槽放只读的列表）。
 * 标注列表与题目同在一份受控草稿 `draft` 中（t27），无题产物也可以只交标注或备注。提交栏贴在侧栏底部。零件不发请求：按“提交”只发 `submit`。
 * 契约见同名 .md。
 */
const props = defineProps<{
    questions: QuestionState[];
    /** 最新一版：标“新”用。 */
    latestVersion: number;
    pending: boolean;
    slowText: string;
    /** 不能答的原因（来自分支、产物已关闭、主工作区不能写、看的不是最新一版）；有值时表单只读。 */
    disabledReason: string | null;
    /** 服务端按题号退回的错误。 */
    errors: Record<string, string>;
    /** 旁边的评审板页面里有答题控件（t23）：页面上有元素的题给“在页面里看”，点了发 `reveal`。 */
    revealable?: boolean;
    /** 页面上已找不到目标元素的标注 id 集合（t27）。 */
    missingAnnotationIds?: ReadonlySet<string>;
    /** 当前产物支持在页面上加标注并随答复提交（包括 0 题的评审板）。 */
    annotatable?: boolean;
    /** 还在上传与上传失败的图（宿主的 `useAnswerUploads`）；传完的已在草稿的 `attachments` 里。 */
    uploads?: UploadJob[];
    /** 取已提交图片的地址前缀（`ArtifactPageData.attachmentBase`）：已答的题下面画答复里的图；没有时不画。 */
    attachmentBase?: string | null;
}>();
const emit = defineEmits<{
    submit: [answer: AnswerSubmission];
    /** 点了“在页面里看”：宿主让页面滚到这道题。 */
    reveal: [id: string];
    /** 点了一条标注：宿主让页面滚到对应元素或区域。 */
    revealAnnotation: [annotation: AnswerAnnotation];
    /** 无题产物侧栏空态点“开始标注”。 */
    startAnnotate: [];
    /** 在一道题（`questionId`）或备注（null）里粘贴、拖入或选了图片：宿主上传，传完写进草稿。 */
    attach: [questionId: string | null, files: File[], plannedSeqs?: Array<number | null>];
    /** 去掉一张还在上传或上传失败的图（宿主丢掉这次上传）。草稿里已传好的图由表单直接从草稿里去掉。 */
    dismissUpload: [key: string];
}>();
/** 页面上有这道题的元素：页面标记登记的、属于这一版页面的题（`ask` 登记的题页面上没有）。 */
const onPage = (state: QuestionState) => props.revealable === true && isQuestionOnPage(state.question);
/** 这道题现在的取值是在页面里填的（侧栏里没再改过）。 */
const fromPage = (state: QuestionState) => ownFlag(draft.value.fromPage, state.question.id) && ownFlag(touched.value, state.question.id);

/** 这块评审还没交的填写：受控，每次改动都整份换掉（宿主据此存进本机）。 */
const draft = defineModel<AnswerDraft>("draft", {required: true});
const formEl = ref<HTMLFormElement | null>(null);
const lastSelections = new Map<string, {field: "value" | "comment" | "note"; start: number; end: number}>();

function recordFormSelection(scopeKey: string, field: "value" | "comment" | "note", event: Event): void {
    const el = event.target;
    if (!(el instanceof HTMLTextAreaElement)) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    lastSelections.set(scopeKey, {field, start, end});
}

function findFormTextarea(questionId: string | null, field: "value" | "comment" | "note"): HTMLTextAreaElement | null {
    const root = formEl.value;
    if (!root) return null;
    if (questionId === null || field === "note") {
        return root.querySelector<HTMLTextAreaElement>('[data-form-note="true"] textarea');
    }
    const scope = root.querySelector<HTMLElement>(`[data-form-question="${questionId}"]`);
    if (!scope) return null;
    if (field === "value") return scope.querySelector<HTMLTextAreaElement>('[data-form-control="true"] textarea');
    return scope.querySelector<HTMLTextAreaElement>('[data-form-comment="true"] textarea, [data-form-control="true"] textarea');
}

function onFormAttach(questionId: string | null, state: QuestionState | null, files: File[], source: ImageAttachSource): void {
    if (props.disabledReason !== null || props.pending) return;
    const scopeKey = questionId ?? "__note__";
    let field: "value" | "comment" | "note" = questionId === null ? "note" : state?.question.type === "text" ? "value" : "comment";
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;

    if (source.target instanceof HTMLTextAreaElement) {
        if (questionId === null) field = "note";
        else if (state?.question.type === "text" && source.target.closest('[data-form-comment="true"]') === null) field = "value";
        else field = "comment";
        selectionStart = source.target.selectionStart ?? source.target.value.length;
        selectionEnd = source.target.selectionEnd ?? selectionStart;
    } else {
        const remembered = lastSelections.get(scopeKey);
        if (remembered && (questionId === null || remembered.field === "comment" || (remembered.field === "value" && state?.question.type === "text"))) {
            field = remembered.field;
            selectionStart = remembered.start;
            selectionEnd = remembered.end;
        }
    }

    const plannedSeqs = planAttachmentSeqs(draft.value.attachments, props.uploads ?? [], files);
    const validSeqs = plannedSeqs.filter((seq): seq is number => seq !== null);
    if (validSeqs.length > 0) {
        const inserted = insertDraftImagePlaceholders(draft.value, {
            questionId,
            field,
            seqs: validSeqs,
            selectionStart,
            selectionEnd,
        });
        draft.value = inserted.draft;
        lastSelections.set(scopeKey, {field, start: inserted.caret, end: inserted.caret});
        const liveEl = source.target instanceof HTMLTextAreaElement ? source.target : findFormTextarea(questionId, field);
        if (liveEl) {
            liveEl.value = inserted.text;
            liveEl.setSelectionRange(inserted.caret, inserted.caret);
        }
        void nextTick(() => {
            const el = findFormTextarea(questionId, field);
            if (!el) return;
            el.focus();
            const clamped = Math.max(0, Math.min(el.value.length, inserted.caret));
            el.setSelectionRange(clamped, clamped);
        });
    }
    emit("attach", questionId, files, plannedSeqs);
}
const uploading = computed(() => (props.uploads ?? []).some((job) => job.state === "uploading"));
const evaluation = computed(() => evaluateAnswerDraft(props.questions, draft.value, uploading.value));
const groups = computed(() => evaluation.value.groups);
const values = computed(() => draft.value.values);
const touched = computed(() => draft.value.touched);
const comments = computed(() => draft.value.comments);
const commenting = computed(() => draft.value.commenting);
/** 已答的题里点了“改答”的。 */
const editing = computed(() => draft.value.editing);
const note = computed({get: () => draft.value.note, set: (text: string) => (draft.value = {...draft.value, note: text})});
const annotations = computed(() => draft.value.annotations);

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

/** 一道题（或备注，null）的缩略图：按草稿序号升序排列，失败项留末尾。 */
function tilesFor(questionId: string | null): AttachmentTile[] {
    const seqByAtt = resolveDraftAttachmentSeqs(draft.value.attachments);
    const ready = draft.value.attachments.filter((attachment) => attachment.questionId === questionId).map((attachment) => {
        const seq = seqByAtt.get(attachment) ?? 1;
        const tile: AttachmentTile = {
            key: draftAttachmentKey(attachment), name: attachment.name, src: draftAttachmentUrl(attachment.uploadId), state: "ready", error: null,
            width: attachment.width, height: attachment.height, size: attachment.size, badge: imageBadgeLabel(seq),
        };
        return {seq: seq as number | null, tile};
    });
    const jobs = (props.uploads ?? []).filter((job) => job.questionId === questionId).map((job) => {
        const tile: AttachmentTile = {
            key: job.key, name: job.name, src: job.preview, state: job.state, error: job.error, width: null, height: null, size: null,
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
/** 已提交的答复里附在这道题上的图（只读）。 */
function answeredTiles(attachments: readonly AnswerAttachment[] | undefined): AttachmentTile[] {
    const base = props.attachmentBase;
    if (!base || !attachments) return [];
    return attachments.map((attachment, index) => {
        const seq = attachmentKeySeq(attachment.key, index + 1);
        return {
            key: attachment.key, name: attachment.name, src: answerAttachmentUrl(base, attachment.key), state: "ready", error: null, missingText: ATTACHMENT_MISSING_TEXT,
            width: attachment.width, height: attachment.height, size: attachment.size,
            badge: seq === null ? null : imageBadgeLabel(seq),
        };
    });
}
const imageCount = computed(() => evaluation.value.imageCount);

/** 侧栏里改了取值：清空了的不算改过、不交；去掉“页面里填的”标记。 */
function set(id: string, value: unknown): void {
    draft.value = setDraftValue(draft.value, id, value, false);
}
function setComment(id: string, text: string): void {
    draft.value = {...draft.value, comments: {...comments.value, [id]: text}};
}
function openComment(id: string): void {
    draft.value = {...draft.value, commenting: {...commenting.value, [id]: true}};
}
/** 选中「其他」时由 QuestionControl 紧贴选项展示自由输入框，不重复展示独立说明框。 */
const otherSelected = (state: QuestionState) => includesOtherValue(state.question, ownValue(values.value, state.question.id));
/** 是否展示独立说明框：手动点开或已有非空说明，且当前没用「其他」内置输入区承接它。 */
const showCommentField = (state: QuestionState) => !otherSelected(state) && (ownFlag(commenting.value, state.question.id) || ownString(comments.value, state.question.id).trim() !== "");
/** 任意待答题只要改过取值、写了说明或附了图，都可以一键清空回到跳过状态。 */
const canClear = (state: QuestionState) => ownFlag(touched.value, state.question.id) || ownValue(values.value, state.question.id) !== undefined || ownString(comments.value, state.question.id).trim() !== "" || draft.value.attachments.some((attachment) => attachment.questionId === state.question.id);
const questionError = (id: string) => ownString(problems.value, id) || ownString(props.errors, id);
function clearQuestion(id: string): void {
    draft.value = clearDraftQuestion(draft.value, id);
}
function startEdit(state: QuestionState): void {
    draft.value = startEditDraftQuestion(draft.value, state);
}
/** 取消改答：取值回到已答的那份，说明也丢掉，这道题不再交。 */
function cancelEdit(state: QuestionState): void {
    draft.value = cancelEditDraftQuestion(draft.value, state.question.id);
}

const editable = computed(() => evaluation.value.editable);
const chosen = computed(() => evaluation.value.chosen);
const problems = computed(() => evaluation.value.problems);
const noteProblem = computed(() => evaluation.value.noteProblem);
const annotationCount = computed(() => evaluation.value.annotationCount);
const requiredLeft = computed(() => evaluation.value.requiredLeft);
const hasControls = computed(() => editable.value.length > 0 || props.annotatable === true || annotationCount.value > 0);
const pendingRequired = computed(() => evaluation.value.pendingRequired);
const ready = computed(() => evaluation.value.ready);
const submitLabel = computed(() => formatSubmitLabel(evaluation.value, note.value, props.questions.length));

function submit(): void {
    if (!ready.value || props.pending || props.disabledReason) return;
    emit("submit", buildAnswerSubmission(props.questions, draft.value));
}
</script>

<template>
    <form ref="formEl" class="flex flex-col gap-4" @submit.prevent="submit">
        <p v-if="disabledReason" class="nbdev-hint">{{ disabledReason }}</p>

        <AnnotationList
            v-if="annotations.length > 0"
            title="标注"
            :annotations="annotations"
            :missing-ids="missingAnnotationIds"
            :editable="disabledReason === null"
            :disabled="pending"
            @reveal="(ann) => emit('revealAnnotation', ann)"
            @update="updateAnnotation"
            @remove="removeAnnotation"
        />
        <section v-else-if="questions.length === 0 && annotatable && disabledReason === null" class="flex items-center justify-between gap-2 py-1" aria-label="标注">
            <span class="nbdev-empty">还没有标注</span>
            <Button size="sm" variant="secondary" icon-class="i-lucide-highlighter" @click="emit('startAnnotate')">开始标注</Button>
        </section>

        <section v-if="questions.length > 0" class="nbdev-stack" aria-label="待答">
            <!-- 题缺省是选答，能只答一部分就提交；只有标了必答的单独数出来。 -->
            <h2 class="nbdev-card-title">待答 <span class="nbdev-secondary nbdev-num font-normal">{{ groups.pending.length }}<template v-if="pendingRequired > 0"> · 必答 {{ pendingRequired }}</template></span></h2>
            <p v-if="groups.pending.length === 0" class="nbdev-empty">没有待答的题</p>
            <fieldset v-for="state in groups.pending" :key="state.question.id" :data-form-question="state.question.id" class="nbdev-stack border-b pb-3 last:border-b-0 nbdev-divider" :disabled="disabledReason !== null || pending">
                <legend class="flex flex-wrap items-center gap-1.5 pb-1">
                    <span class="font-medium">{{ state.question.label }}</span>
                    <Badge v-if="isNewQuestion(state.question, latestVersion)" tone="accent" variant="soft" size="sm">新</Badge>
                    <Badge v-if="state.question.required" tone="warning" variant="soft" size="sm">必答</Badge>
                    <Badge v-if="fromPage(state)" tone="accent" variant="outline" size="sm" icon-class="i-lucide-mouse-pointer-click">页面里填的</Badge>
                    <IconButton v-if="onPage(state)" size="xs" icon-class="i-lucide-locate" :aria-label="`在页面里看：${state.question.label}`" title="在页面里看这道题" @click="emit('reveal', state.question.id)" />
                </legend>
                <!-- 整道题都是贴图区：焦点在这道题的任何控件上时粘贴、或把图拖到这道题上，图就附在这道题上。 -->
                <ImageDropArea v-slot="{pick}" class="nbdev-stack" :disabled="disabledReason !== null || pending" @files="(files, source) => onFormAttach(state.question.id, state, files, source)">
                    <p v-if="state.question.about" class="nbdev-note">关于 {{ state.question.about }}</p>
                    <p v-if="state.stale" class="nbdev-hint nbdev-hint-warn">{{ staleText(state) }}</p>
                    <div data-form-control="true" @focusin="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)" @keyup="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)" @mouseup="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)">
                        <QuestionControl :question="state.question" :model-value="ownValue(values, state.question.id)" :other-text="ownString(comments, state.question.id)" @update:model-value="(value) => set(state.question.id, value)" @update:other-text="(value) => setComment(state.question.id, value)" />
                    </div>
                    <div v-if="showCommentField(state)" data-form-comment="true" @focusin="recordFormSelection(state.question.id, 'comment', $event)" @keyup="recordFormSelection(state.question.id, 'comment', $event)" @mouseup="recordFormSelection(state.question.id, 'comment', $event)">
                        <Field label="说明（可选）">
                            <Textarea :model-value="ownString(comments, state.question.id)" :rows="2" @update:model-value="(value: string) => setComment(state.question.id, value)" />
                        </Field>
                    </div>
                    <AttachmentStrip :items="tilesFor(state.question.id)" :removable="disabledReason === null" :label="`${state.question.label}附的图片`" @remove="removeTile" />
                    <!-- 与“改答”同一种小按钮：原来是 12px 的灰字，看不出能点、点击区只有 36×18（t22）。 -->
                    <div class="flex flex-wrap items-center gap-1">
                        <Button v-if="!otherSelected(state) && !showCommentField(state)" size="sm" variant="ghost" icon-class="i-lucide-message-square-plus" @click="openComment(state.question.id)">加说明</Button>
                        <Button size="sm" variant="ghost" icon-class="i-lucide-image-plus" @click="pick">附图片</Button>
                        <Button v-if="canClear(state)" size="sm" variant="ghost" icon-class="i-lucide-eraser" @click="clearQuestion(state.question.id)">清除 / 跳过</Button>
                        <span v-else-if="!state.question.required" class="nbdev-note">选答，留空即跳过</span>
                    </div>
                    <p v-if="questionError(state.question.id)" class="nbdev-danger nbdev-small" role="alert">{{ questionError(state.question.id) }}</p>
                </ImageDropArea>
            </fieldset>
        </section>
        <section v-if="groups.answered.length > 0" class="nbdev-stack" aria-label="已答">
            <h2 class="nbdev-card-title">已答 <span class="nbdev-secondary nbdev-num font-normal">{{ groups.answered.length }}</span></h2>
            <!-- 没在改答的已答题不整块停用：产物关了也要点得开答复里的图。 -->
            <fieldset v-for="state in groups.answered" :key="state.question.id" :data-form-question="state.question.id" class="nbdev-stack border-b pb-3 last:border-b-0 nbdev-divider" :disabled="ownFlag(editing, state.question.id) && (disabledReason !== null || pending)">
                <legend class="flex flex-wrap items-center gap-1.5 pb-1">
                    <span class="font-medium">{{ state.question.label }}</span>
                    <Badge v-if="isNewQuestion(state.question, latestVersion)" tone="accent" variant="soft" size="sm">新</Badge>
                    <IconButton v-if="onPage(state)" size="xs" icon-class="i-lucide-locate" :aria-label="`在页面里看：${state.question.label}`" title="在页面里看这道题" @click="emit('reveal', state.question.id)" />
                </legend>
                <ImageDropArea v-if="ownFlag(editing, state.question.id)" v-slot="{pick}" class="nbdev-stack" :disabled="disabledReason !== null || pending" @files="(files, source) => onFormAttach(state.question.id, state, files, source)">
                    <div data-form-control="true" @focusin="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)" @keyup="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)" @mouseup="recordFormSelection(state.question.id, state.question.type === 'text' ? 'value' : 'comment', $event)">
                        <QuestionControl :question="state.question" :model-value="ownValue(values, state.question.id)" :other-text="ownString(comments, state.question.id)" @update:model-value="(value) => set(state.question.id, value)" @update:other-text="(value) => setComment(state.question.id, value)" />
                    </div>
                    <div v-if="showCommentField(state)" data-form-comment="true" @focusin="recordFormSelection(state.question.id, 'comment', $event)" @keyup="recordFormSelection(state.question.id, 'comment', $event)" @mouseup="recordFormSelection(state.question.id, 'comment', $event)">
                        <Field label="说明（可选）">
                            <Textarea :model-value="ownString(comments, state.question.id)" :rows="2" @update:model-value="(value: string) => setComment(state.question.id, value)" />
                        </Field>
                    </div>
                    <AttachmentStrip :items="tilesFor(state.question.id)" :removable="disabledReason === null" :label="`${state.question.label}附的图片`" @remove="removeTile" />
                    <div class="flex flex-wrap items-center gap-1">
                        <Button v-if="!showCommentField(state) && !otherSelected(state)" size="sm" variant="ghost" icon-class="i-lucide-message-square-plus" @click="openComment(state.question.id)">加说明</Button>
                        <Button size="sm" variant="ghost" icon-class="i-lucide-image-plus" @click="pick">附图片</Button>
                        <Button size="sm" variant="ghost" icon-class="i-lucide-undo-2" @click="cancelEdit(state)">取消改答</Button>
                    </div>
                    <p v-if="questionError(state.question.id)" class="nbdev-danger nbdev-small" role="alert">{{ questionError(state.question.id) }}</p>
                </ImageDropArea>
                <template v-else>
                    <p class="break-words">{{ answerText(state.question, state.answer?.value) }}</p>
                    <p class="nbdev-note">v{{ state.answer?.artifactVersion }} 答 · {{ state.answer ? relativeTime(state.answer.submittedAt) : "" }}<template v-if="state.answer?.comment"> · {{ state.answer.comment }}</template></p>
                    <AttachmentStrip :items="answeredTiles(state.answer?.attachments)" :label="`${state.question.label}的答复附的图片`" />
                    <p v-if="ownString(errors, state.question.id)" class="nbdev-danger nbdev-small" role="alert">{{ ownString(errors, state.question.id) }}</p>
                    <Button v-if="!disabledReason" class="self-start" size="sm" variant="ghost" icon-class="i-lucide-pencil" :disabled="pending" @click="startEdit(state)">改答</Button>
                </template>
            </fieldset>
        </section>
        <slot name="readonly" />
        <!-- 备注也是贴图区：附在整份答复上的图（不属于哪道题，例如整体的参考图）。 -->
        <fieldset v-if="hasControls" class="m-0 min-w-0 border-0 p-0" :disabled="disabledReason !== null || pending">
            <ImageDropArea v-slot="{pick}" class="nbdev-stack" :disabled="disabledReason !== null || pending" @files="(files, source) => onFormAttach(null, null, files, source)">
                <div data-form-note="true" @focusin="recordFormSelection('__note__', 'note', $event)" @keyup="recordFormSelection('__note__', 'note', $event)" @mouseup="recordFormSelection('__note__', 'note', $event)">
                    <Field label="整份答复的备注（可选）" :error="noteProblem ?? ''">
                        <Textarea v-model="note" :rows="2" />
                    </Field>
                </div>
                <AttachmentStrip :items="tilesFor(null)" :removable="disabledReason === null" label="备注附的图片" @remove="removeTile" />
                <Button class="self-start" size="sm" variant="ghost" icon-class="i-lucide-image-plus" @click="pick">附图片</Button>
            </ImageDropArea>
        </fieldset>
        <!-- 提交栏贴在侧栏底部：题多时人在下面填，按钮与结果都要看得到。 -->
        <div v-if="hasControls || $slots.result" class="nbdev-submit-bar nbdev-divider sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t px-4 py-3">
            <!-- 结果与这次答复的通知可能很长：限高、自己滚，按钮总在栏里。 -->
            <div v-if="$slots.result" class="relative flex max-h-[40vh] flex-col gap-2 overflow-y-auto">
                <slot name="result" />
            </div>
            <div v-if="hasControls" class="flex flex-wrap items-center gap-2">
                <Button variant="primary" type="submit" :loading="pending" :disabled="!ready || disabledReason !== null">{{ submitLabel }}</Button>
                <span v-if="slowText" class="nbdev-note">{{ slowText }}</span>
                <span v-else-if="uploading" class="nbdev-note" role="status">图片还在上传</span>
                <span v-else class="nbdev-note nbdev-num">
                    <template v-if="questions.length > 0">已改 {{ chosen.length }} 题</template>
                    <template v-if="annotationCount > 0"><template v-if="questions.length > 0"> · </template>{{ annotationCount }} 条标注</template>
                    <template v-if="note.trim() !== ''"><template v-if="questions.length > 0 || annotationCount > 0"> · </template>含备注</template>
                    <template v-if="imageCount > 0"><template v-if="questions.length > 0 || annotationCount > 0 || note.trim() !== ''"> · </template>{{ imageCount }} 张图</template>
                    <template v-if="requiredLeft > 0"> · 还有 {{ requiredLeft }} 道必答没答</template>
                </span>
            </div>
        </div>
    </form>
</template>

<style scoped>
.nbdev-submit-bar {
    background: var(--panel-surface);
}
</style>
