<script setup lang="ts">
/**
 * 故事编排 SVG 因果画布夹具（Component Lab）。
 */
import CausalCanvasView from "nbook/plugins/plot/web/components/workshop/CausalCanvasView.vue";
import type {PlotLineSummary} from "nbook/plugins/plot/core/author/lines";
import type {WorkshopBeat} from "nbook/plugins/plot/core/author/workshop";
import type {ChapterIndex} from "nbook/plugins/plot/web/labels";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const CHAPTERS: ChapterIndex = new Map([["1", 1], ["2", 2], ["3", 3]]);
const LINES = new Map<string, PlotLineSummary>([
    ["line1", {id: "line1", name: "做个好哥哥", tier: "main", status: "active", theme: null, coreCharacters: [], brief: null, beatCount: 3, writtenCount: 2, planCount: 1}],
    ["line2", {id: "line2", name: "兄妹的心结", tier: "side", status: "active", theme: null, coreCharacters: [], brief: null, beatCount: 2, writtenCount: 1, planCount: 1}],
]);
const subject = useLabSubject<typeof CausalCanvasView>(() => props.input, []);
const byId = (beats: readonly WorkshopBeat[]) => new Map(beats.map((b) => [b.id, b]));
</script>

<template>
    <CausalCanvasView
        data-lab-subject
        class="w-full"
        v-bind="subject.bindings.value"
        :all-beats-by-id="byId((subject.bindings.value.beats as readonly WorkshopBeat[] | undefined) ?? [])"
        :plot-lines-by-id="LINES"
        :chapters="CHAPTERS"
    />
</template>
