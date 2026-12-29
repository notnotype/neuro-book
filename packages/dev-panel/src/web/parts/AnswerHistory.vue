<script setup lang="ts">
import {Button, Collapsible} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import type {AnswerAnnotation} from "../../core/annotations.js";
import {ATTACHMENT_MISSING_TEXT, answerAttachmentUrl} from "../host/answers.js";
import {attachmentKeySeq, imageBadgeLabel} from "../host/attachment-placeholders.js";
import {relativeTime} from "../host/format.js";
import type {AnswerRecord, QuestionState} from "../host/types.js";
import AnnotationList from "./AnnotationList.vue";
import AttachmentStrip, {type AttachmentTile} from "./AttachmentStrip.vue";

/** 产物页侧栏里的答复记录：每份答复的时间、来源、备注、标注与全部图片，只读。契约见同名 .md。 */
const props = defineProps<{answers: AnswerRecord[]; questions: QuestionState[]; attachmentBase: string | null}>();
const emit = defineEmits<{revealAnnotation: [annotation: AnswerAnnotation]}>();

const RECENT = 3;
const open = ref(true);
const showAll = ref(false);
const ordered = computed(() => [...props.answers].sort((left, right) => right.answerId.localeCompare(left.answerId)));
const shown = computed(() => (showAll.value ? ordered.value : ordered.value.slice(0, RECENT)));
const labels = computed(() => new Map(props.questions.map((state) => [state.question.id, state.question.label])));

function tiles(answer: AnswerRecord): AttachmentTile[] {
    const base = props.attachmentBase;
    if (!base) return [];
    return (answer.attachments ?? []).map((attachment, index) => {
        const seq = attachmentKeySeq(attachment.key, index + 1);
        return {
            key: attachment.key, name: attachment.name, src: answerAttachmentUrl(base, attachment.key), state: "ready", error: null, missingText: ATTACHMENT_MISSING_TEXT,
            width: attachment.width, height: attachment.height, size: attachment.size,
            badge: seq === null ? null : imageBadgeLabel(seq),
            caption: attachment.questionId === null ? "备注" : labels.value.get(attachment.questionId) ?? attachment.questionId,
        };
    });
}
function meta(answer: AnswerRecord): string {
    const by = answer.submittedBy.kind === "developer" ? "面板" : "代录";
    const count = Object.keys(answer.values).length;
    const annCount = (answer.annotations ?? []).length;
    const summary: string[] = [];
    if (count > 0) summary.push(`答了 ${count} 题`);
    if (annCount > 0) summary.push(`${annCount} 条标注`);
    if (summary.length === 0) summary.push("没有改答案");
    return [relativeTime(answer.submittedAt), by, ...summary, `v${answer.artifactVersion}`].join(" · ");
}
</script>

<template>
    <Collapsible v-if="answers.length > 0" v-model:open="open">
        <template #trigger>
            <button type="button" class="nbdev-card-title flex items-center gap-1" :aria-expanded="open">
                <span :class="open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-4" aria-hidden="true" />答复记录 <span class="nbdev-secondary nbdev-num font-normal">{{ answers.length }}</span>
            </button>
        </template>
        <ol class="mt-2 flex flex-col gap-3">
            <li v-for="answer in shown" :key="answer.answerId" class="nbdev-stack-tight">
                <p class="nbdev-note nbdev-num">{{ meta(answer) }}</p>
                <p v-if="answer.note && answer.note.trim() !== ''" class="whitespace-pre-wrap break-words">{{ answer.note }}</p>
                <AnnotationList
                    v-if="(answer.annotations ?? []).length > 0"
                    :annotations="answer.annotations!"
                    :editable="false"
                    @reveal="(ann) => emit('revealAnnotation', ann)"
                />
                <AttachmentStrip :items="tiles(answer)" label="这份答复附的图片" />
            </li>
        </ol>
        <Button v-if="!showAll && ordered.length > RECENT" class="mt-2" size="sm" variant="ghost" icon-class="i-lucide-history" @click="showAll = true">更早的 {{ ordered.length - RECENT }} 份</Button>
    </Collapsible>
</template>
