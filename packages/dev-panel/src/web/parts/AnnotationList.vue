<script setup lang="ts">
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {nextTick, ref, watch} from "vue";
import {formatAnnotationLocation, MAX_ANNOTATION_NOTE_LENGTH, type AnswerAnnotation} from "../../core/annotations.js";

/**
 * 产物页侧栏的标注列表（t27）：展示草稿或已提交答复里的全部结构化标注。
 * 点击滚到画布对应位置；草稿态支持就地改字和删除；元素不在了仍保留条目并标明“原来的位置没了”。
 * 契约见同名 .md。
 */
const props = withDefaults(
    defineProps<{
        annotations: readonly AnswerAnnotation[];
        missingIds?: ReadonlySet<string>;
        editable?: boolean;
        disabled?: boolean;
        title?: string;
    }>(),
    {
        editable: true,
        disabled: false,
    },
);

const emit = defineEmits<{
    reveal: [annotation: AnswerAnnotation];
    update: [id: string, note: string];
    remove: [id: string];
}>();

const editingId = ref<string | null>(null);
const editingNote = ref("");
const editWrap = ref<HTMLElement | null>(null);

watch(() => props.annotations, (list) => {
    if (editingId.value !== null && !list.some((item) => item.id === editingId.value)) {
        editingId.value = null;
        editingNote.value = "";
    }
});

const isMissing = (id: string) => props.missingIds?.has(id) === true;

/** 徽标已显示 Agent 标注编号（如“红7”）时，旁边文字直接显示短标签/摘录，避免重复写两遍编号。 */
function rowLocation(ann: AnswerAnnotation): string {
    if (ann.target.mark) {
        const prefix = ann.target.page ? `[${ann.target.page}] ` : "";
        return ann.target.excerpt !== "" ? `${prefix}${ann.target.excerpt}` : `${prefix}${ann.target.mark}`;
    }
    return formatAnnotationLocation(ann.target);
}

function startEdit(ann: AnswerAnnotation): void {
    if (!props.editable || props.disabled) return;
    editingId.value = ann.id;
    editingNote.value = ann.note;
    void nextTick(() => editWrap.value?.querySelector("textarea")?.focus());
}

function cancelEdit(): void {
    editingId.value = null;
    editingNote.value = "";
}

function saveEdit(id: string): void {
    const trimmed = editingNote.value.trim();
    if (trimmed === "") return;
    emit("update", id, trimmed);
    editingId.value = null;
    editingNote.value = "";
}

function onEditKeydown(event: KeyboardEvent, id: string): void {
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelEdit();
        return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        saveEdit(id);
    }
}
</script>

<template>
    <section v-if="annotations.length > 0" class="nbdev-stack-tight" :aria-label="title ?? '标注列表'">
        <h2 v-if="title" class="nbdev-card-title">
            {{ title }} <span class="nbdev-secondary nbdev-num font-normal">{{ annotations.length }}</span>
        </h2>
        <ol class="flex flex-col">
            <li
                v-for="(ann, index) in annotations"
                :key="ann.id"
                class="nbdev-divider flex flex-col gap-1.5 border-b py-2.5 first:pt-1 last:border-b-0 last:pb-0"
                :data-annotation-item="ann.id"
            >
                <div class="flex items-start gap-1.5">
                    <span
                        class="nbdev-num mt-0.5 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-semibold leading-none"
                        :class="ann.target.mark ? 'bg-[var(--accent-bg)] text-[var(--accent-text,var(--accent-main))]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'"
                    >
                        {{ ann.target.mark ?? index + 1 }}
                    </span>
                    <button
                        type="button"
                        class="nbdev-ann-loc min-w-0 flex-1 text-left text-[length:var(--text-xs)] font-medium leading-snug"
                        :class="isMissing(ann.id) ? 'cursor-default text-[var(--text-muted)]' : 'cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-main)]'"
                        :disabled="isMissing(ann.id)"
                        :title="isMissing(ann.id) ? '原来的位置没了' : `定位到：${rowLocation(ann)}`"
                        @click="emit('reveal', ann)"
                    >
                        <span class="break-words">{{ rowLocation(ann) }}</span>
                    </button>
                    <div class="flex shrink-0 items-center gap-0.5">
                        <IconButton
                            size="xs"
                            icon-class="i-lucide-locate"
                            :disabled="isMissing(ann.id)"
                            :aria-label="`定位标注 ${ann.target.mark ?? index + 1}`"
                            :title="isMissing(ann.id) ? '原来的位置没了' : '滚到这一处'"
                            @click="emit('reveal', ann)"
                        />
                        <IconButton
                            v-if="editable"
                            size="xs"
                            icon-class="i-lucide-pencil"
                            :disabled="disabled"
                            :aria-label="`编辑标注 ${ann.target.mark ?? index + 1}`"
                            title="改字"
                            @click="startEdit(ann)"
                        />
                        <IconButton
                            v-if="editable"
                            size="xs"
                            variant="danger"
                            icon-class="i-lucide-trash-2"
                            :disabled="disabled"
                            :aria-label="`删除标注 ${ann.target.mark ?? index + 1}`"
                            title="删除"
                            @click="emit('remove', ann.id)"
                        />
                    </div>
                </div>

                <p v-if="isMissing(ann.id)" class="nbdev-warn text-[length:var(--text-2xs)]" data-annotation-missing="true">
                    原来的位置没了
                </p>

                <div v-if="editingId === ann.id" ref="editWrap" class="flex flex-col gap-1.5">
                    <Textarea
                        v-model="editingNote"
                        :rows="2"
                        :maxlength="MAX_ANNOTATION_NOTE_LENGTH"
                        aria-label="修改标注文字"
                        @keydown="onEditKeydown($event, ann.id)"
                    />
                    <div class="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" @click="cancelEdit">取消</Button>
                        <Button size="sm" variant="primary" :disabled="editingNote.trim() === ''" @click="saveEdit(ann.id)">保存</Button>
                    </div>
                </div>
                <p
                    v-else
                    class="whitespace-pre-wrap break-words text-[length:var(--text-sm)] text-[var(--text-main)]"
                    :class="!isMissing(ann.id) ? 'cursor-pointer' : undefined"
                    @click="!isMissing(ann.id) && emit('reveal', ann)"
                >
                    {{ ann.note }}
                </p>
            </li>
        </ol>
    </section>
</template>

<style scoped>
.nbdev-ann-loc {
    background: transparent;
    border: 0;
    padding: 0;
    transition: color var(--motion-fast) ease;
}
</style>
