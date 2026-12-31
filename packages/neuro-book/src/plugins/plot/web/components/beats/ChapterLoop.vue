<script setup lang="ts">
/** 写之前与写之后（同名 .md）：一章的写前简报与章节体检，放在“本章剧情”里。读取与运行在 `beats/chapter-loop.ts`，由外面拿着：收起来时外面也要知道过期没有。 */
import {ref, watch} from "vue";

import type {ChapterLoopState} from "../../beats/chapter-loop";
import ChapterBrief from "./ChapterBrief.vue";
import ChapterCheck from "./ChapterCheck.vue";

defineOptions({name: "ChapterLoop"});

const props = defineProps<{
    /** `useChapterLoop` 的结果，跟着同一章走；挂着期间不换。 */
    state: ChapterLoopState;
    chapterId: string;
    onOpenModels: () => void;
}>();

const {brief, check} = props.state;

const briefOpen = ref(false);
const checkOpen = ref(false);
/** 在这里点了体检的那一章：结果到了替作者展开。 */
const asked = ref<string | null>(null);
watch(() => props.chapterId, () => {
    briefOpen.value = false;
    checkOpen.value = false;
    asked.value = null;
});
watch(check.phase, (phase, previous) => {
    if (previous !== "running" || phase === "running" || asked.value !== props.chapterId) return;
    asked.value = null;
    if (phase === "valid" && check.failure.value === null) checkOpen.value = true;
});

async function generate(): Promise<void> {
    const id = props.chapterId;
    await brief.generate();
    if (props.chapterId === id && brief.view.value !== null) briefOpen.value = true;
}
function run(): void {
    asked.value = props.chapterId;
    void check.run();
}
</script>

<template>
    <div class="cl" data-chapter-loop>
        <ChapterBrief
            v-if="brief.available"
            v-model:open="briefOpen"
            :view="brief.view.value"
            :outline="brief.outline.value"
            :target-words="brief.targetWords.value"
            :outdated="brief.outdated.value"
            :busy="brief.busy.value"
            :failure="brief.failure.value"
            @update:outline="brief.setOutline"
            @update:target-words="brief.setTargetWords"
            @generate="generate"
        />
        <ChapterCheck
            v-if="check.available"
            v-model:open="checkOpen"
            :phase="check.phase.value"
            :report="check.report.value"
            :failure="check.failure.value"
            :cancelling="check.cancelling.value"
            @run="run"
            @cancel="check.cancel"
            @open-models="props.onOpenModels()"
        />
    </div>
</template>

<style scoped>
.cl > * + * {
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 80%, transparent);
}
</style>
