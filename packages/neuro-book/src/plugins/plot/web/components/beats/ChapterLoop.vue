<script setup lang="ts">
/** 写之前与写之后（同名 .md）：一章的写前简报与章节体检，“本章剧情”与页边的写作提醒都放它。读取与运行见 `beats/chapter-loop.ts`。 */
import {computed, ref, toRef, watch} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../../author";
import {useChapterBrief, useChapterCheck} from "../../beats/chapter-loop";
import type {NameOf} from "../../beats/chapter-loop";
import ChapterBrief from "./ChapterBrief.vue";
import ChapterCheck from "./ChapterCheck.vue";

defineOptions({name: "ChapterLoop"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    chapterId: string;
    /** 从这一章的拍归纳的细纲，一行一拍；作者没改过时用它拼简报。 */
    outline: readonly string[];
    nameOf: NameOf;
    onOpenModels: () => void;
    /** 作者给这一章定的目标字数；没定时用缺省的。 */
    plannedWords?: number | null;
}>(), {plannedWords: null});

const chapterId = toRef(props, "chapterId");
const brief = useChapterBrief({reads: props.reads, client: props.client, chapterId, derivedOutline: computed(() => props.outline.join("\n")), nameOf: (target) => props.nameOf(target), plannedWords: toRef(props, "plannedWords")});
const check = useChapterCheck({reads: props.reads, client: props.client, chapterId});

const briefOpen = ref(false);
const checkOpen = ref(false);
/** 在这里点了体检的那一章：结果到了替作者展开。 */
const asked = ref<string | null>(null);
watch(chapterId, () => {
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
