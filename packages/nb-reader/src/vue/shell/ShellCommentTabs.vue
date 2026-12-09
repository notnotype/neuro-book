<script setup lang="ts">
/** 评论面板顶上的范围切换：段评与章评，标签上带各自的条数。 */
import {SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useReaderText} from "../text";
import type {ReaderCommentsKind} from "./types";

const props = defineProps<{
    readonly kind: ReaderCommentsKind;
    readonly paragraphCount: number;
    readonly chapterCount: number;
    /** 有没有选中的段落；没有时“段评”不可选，免得切过去是个没有对象的空面板。 */
    readonly paragraphSelectable: boolean;
}>();

const emit = defineEmits<{
    (event: "update:kind", kind: ReaderCommentsKind): void;
}>();

const {t} = useReaderText();

const options = computed<SegmentedControlOption[]>(() => [
    {value: "paragraph", label: t("shell.commentsTab.paragraph", {value: props.paragraphCount}), disabled: !props.paragraphSelectable},
    {value: "chapter", label: t("shell.commentsTab.chapter", {value: props.chapterCount})},
]);

function select(value: SegmentedControlValue): void {
    if (value === "paragraph" || value === "chapter") emit("update:kind", value);
}
</script>

<template>
    <SegmentedControl :model-value="kind" :options="options" size="sm" full-width :aria-label="t('shell.commentsScope')" data-reader-comments-tabs @update:model-value="select" />
</template>
