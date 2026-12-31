<script setup lang="ts">
/** 运行页上“粗纲拆成节拍”的产物（同名 .md）：拆的哪一章、用了多久、拆出了哪几条。 */
import {computed, shallowRef, watch} from "vue";

import {formatDuration} from "@notnotype/nb-workflow-ui";

import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";
import {useSecondClock} from "nbook/ui/second-clock";

import {answerLines} from "../../../core/split/answer";
import {chapterOfSplit} from "../../../shared/split";
import {splitFailureWords} from "../../beats/split-words";
import {usePlotText} from "../../text";

defineOptions({name: "SplitRunArtifact"});

const props = defineProps<{
    handle: WorkflowRunHandle;
    /** 章的叫法；不在了为 null。 */
    chapterName: (chapter: string) => string | null;
    /** 拆出了哪几条；还没拆完、读不到为 null。 */
    read: (run: string) => Promise<readonly string[] | null>;
}>();

const text = usePlotText();
const summary = computed(() => props.handle.summary.value);
const running = computed(() => summary.value?.state === "running");
const now = useSecondClock(() => running.value);
const chapter = computed(() => {
    const id = summary.value === null ? null : chapterOfSplit(summary.value);
    return id === null ? null : props.chapterName(id) ?? id;
});
/** 到拆好为止：之后等作者打开那一章的时间不算。 */
const took = computed(() => {
    const run = summary.value;
    if (run === null) return "";
    const ends = (props.handle.graph.value?.nodes ?? []).flatMap((node) => (node.kind === "human_gate" || node.endedAt === undefined ? [] : [node.endedAt]));
    const end = running.value ? now.value : ends.length > 0 ? Math.max(...ends) : run.endedAt ?? run.updatedAt;
    return formatDuration(running.value ? Math.floor((end - run.createdAt) / 1000) * 1000 : end - run.createdAt);
});

const read = shallowRef<readonly string[] | null>(null);
let request = 0;
watch(() => summary.value?.state, async (state) => {
    const mine = ++request;
    if (state === undefined || state === "running") {
        read.value = null;
        return;
    }
    const lines = await props.read(props.handle.run);
    if (mine === request) read.value = lines;
}, {immediate: true});
const live = computed(() => answerLines([...props.handle.live.value.values()].at(-1)?.text ?? "").beats.map((line) => String(line.text)));
const lines = computed(() => read.value ?? live.value);
const said = computed(() => {
    const run = summary.value;
    if (run === null) return "";
    if (run.state === "failed") return splitFailureWords(run.error ?? "", text).title;
    if (lines.value.length > 0) return text("cheat.split.runBeats", {count: lines.value.length});
    return text(running.value ? "cheat.split.runRunning" : "cheat.split.runEmpty");
});
</script>

<template>
    <section v-if="summary !== null" class="sra" data-split-run>
        <p class="sra-head"><b v-if="chapter !== null">{{ text("cheat.split.runHeading", {chapter}) }}</b><span data-split-run-said>{{ said }}</span><span data-split-run-took>{{ text("cheat.split.runTook", {time: took}) }}</span></p>
        <ol v-if="lines.length > 0" class="sra-lines"><li v-for="(line, at) in lines" :key="at" data-split-run-line>{{ line }}</li></ol>
    </section>
</template>

<style scoped>
.sra {
    max-width: 68ch;
    padding: 10px 14px 14px;
    font-size: 13px;
    line-height: 1.6;
}

.sra-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    margin: 0;
    color: var(--text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    gap: 2px 12px;
}

.sra-head b {
    color: var(--text-main);
    font-size: 13px;
    font-weight: 600;
}

.sra-lines {
    margin: 6px 0 0;
    padding: 0 0 0 22px;
    color: var(--text-secondary);
    list-style: decimal;
}

.sra-lines li {
    padding: 2px 0;
}

.sra-lines li::marker {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}
</style>
