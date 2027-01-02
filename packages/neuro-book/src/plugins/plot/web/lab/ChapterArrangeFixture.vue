<script setup lang="ts">
/**
 * 章节编排整页带上跨章伏笔与字数：拍来自 `beat-sample.ts`，伏笔来自 `foreshadow-sample.ts`。场景只决定窗口在不在编排景里，
 * 也就是伏笔贴画布底边（`scene`）还是贴章列上边（`ide`）。写入一律被拒，能看到拒绝的原因。
 */
import {computed, onUnmounted, reactive} from "vue";

import type {ChapterWordCount} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import type {PlotAuthorClient} from "../author";
import {createArrangeIsland} from "../beats/arrange-island";
import {memoryArrangeStrands} from "../beats/arrange-strands-record";
import ChapterArrangePage from "../components/beats/ChapterArrangePage.vue";
import type {ChapterArrangePageState} from "../pages";
import {SAMPLE_CALENDAR_ANSWER, sampleBeatsStore, sampleReads} from "./beat-sample";
import {arrangeSample} from "./foreshadow-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const sample = arrangeSample();
const stamp = {version: 1, inputDigest: "lab", line: "main"};
const settled = (data: unknown) => ({data, error: null, loading: false, stale: false});
const extra = {
    usePosition: () => computed(() => ({position: {kind: "chapter", chapter: `c${String(sample.now)}`}, line: "main"})),
    // 共享 store 要历法，伏笔账本要章表。
    useRead: (method: string, input: () => unknown) =>
        computed(() => (input() === null ? null : settled(method === "time" ? {...stamp, answer: SAMPLE_CALENDAR_ANSWER} : {...stamp, items: sample.chapters, groups: sample.binder}))),
    useExternalList: () => ({
        state: computed(() => ({...settled({...stamp, names: sample.names, items: sample.rows}), items: sample.rows, more: false, pages: [{names: sample.names}]})),
        more: () => undefined,
    }),
} as unknown as Partial<CanonReads>;
const {reads} = sampleReads("online", null, extra);
const store = sampleBeatsStore("sample", reads);
onUnmounted(() => store.dispose());
const refused = async () => ({ok: false as const, failure: {code: "read-only"}});
const client: PlotAuthorClient = {call: refused, canonRead: refused, beats: refused};
const counts = new Map<string, ChapterWordCount>([["c1", {kind: "ready", words: 3520}], ["c2", {kind: "ready", words: 3420}], ["c3", {kind: "ready", words: 2890}]]);
const chapterWords = {counts: () => counts, want: () => undefined, addressOf: async () => null};
const island = createArrangeIsland({hosted: () => props.scene.startsWith("scene"), visible: () => false, toggle: () => undefined});
const strands = memoryArrangeStrands({open: true});
const state = reactive<ChapterArrangePageState>({direction: "auto", layout: "single", sideOpen: false, rhythm: true});
</script>

<template>
    <div class="h-full w-full" style="min-height: 560px">
        <ChapterArrangePage data-lab-subject class="h-full w-full" :reads="reads" :beats-store="store" :state="state" :client="client" :chapter-words="chapterWords" :island="island" :strands="strands" />
    </div>
</template>
