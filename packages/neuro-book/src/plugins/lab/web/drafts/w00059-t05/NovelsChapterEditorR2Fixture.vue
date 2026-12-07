<script setup lang="ts">
/** w00059 t05 第 2 轮：卷章目录与章节编辑器静态稿台子。 */
import {computed} from "vue";

import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsChapterEditorR2 from "./NovelsChapterEditorR2.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsChapterEditorR2>(() => props.input, []);
const isTocFlow = computed(() => subject.bindings.value.mode === "a2-toc");
</script>

<template>
    <div
        class="h-full w-full bg-[var(--bg-main)]"
        :class="isTocFlow ? 'overflow-auto' : 'overflow-hidden'"
        data-lab-subject
    >
        <NovelsChapterEditorR2 v-bind="subject.bindings.value" />
    </div>
</template>
