<script setup lang="ts">
/**
 * 伏笔脉络轴的画布。行怎么摆由场景给（`fixtures.ts` 用 `foreshadow-timeline.ts` 从样本算好）；每行的状态文字与种类的说法是函数，
 * 由夹具按丝弦的状态色写一句。注入剧情的翻译端口（`plot-text.ts`）。
 */
import ForeshadowTimeline from "nbook/plugins/plot/web/components/ForeshadowTimeline.vue";
import type {TimelineLane} from "nbook/plugins/plot/web/foreshadow-timeline";
import {usePlotText} from "nbook/plugins/plot/web/text";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const text = usePlotText();

const subject = useLabSubject<typeof ForeshadowTimeline>(() => props.input, ["select"]);
const status = (lane: TimelineLane) => {
    if (lane.tone === "dropped") return {text: text("timeline.status.dropped"), warning: false, success: false};
    if (lane.tone === "paid") return {text: text("timeline.status.paidUnknown"), warning: false, success: true};
    if (lane.tone === "stale") return {text: text("timeline.status.stale", {count: lane.row.silence?.chapters ?? 0}), warning: true, success: false};
    const last = lane.beads.filter((bead) => bead.written).at(-1);
    return {text: last === undefined ? text("timeline.status.unplanted") : text("timeline.status.recent", {index: last.index}), warning: false, success: false};
};
const kindLabel = (kind: string | null) => (kind === null ? "" : text(`ledger.kind.${kind as "mystery"}`));
</script>

<template>
    <div class="h-full">
        <ForeshadowTimeline data-lab-subject v-bind="subject.bindings.value" :status="status" :kind-label="kindLabel" />
    </div>
</template>
