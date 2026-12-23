<script setup lang="ts">
/** 跨章伏笔：展开与比例尺可以在这里换；横滚停在场景给的章，状态文字按弦的状态色写一句；章的序号表与名字来自样本。 */
import {useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import ArrangeStrands from "../components/beats/ArrangeStrands.vue";
import type {TimelineLane} from "../foreshadow-timeline";
import {usePlotText} from "../text";
import {sampleLookups} from "./arrange-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const text = usePlotText();
const subject = useLabSubject<typeof ArrangeStrands>(() => props.input, ["update:scale", "update:open", "select", "jump", "create"]);
const {chapters, nameOf} = sampleLookups();
const status = (lane: TimelineLane) => {
    if (lane.tone === "dropped") return {text: text("timeline.status.dropped"), warning: false, success: false};
    if (lane.tone === "paid") return {text: text("timeline.status.paidUnknown"), warning: false, success: true};
    if (lane.tone === "stale") return {text: text("timeline.status.stale", {count: lane.row.silence?.chapters ?? 0}), warning: true, success: false};
    return {text: text("timeline.status.unplanted"), warning: false, success: false};
};
</script>

<template>
    <div class="flex h-full flex-col justify-end" :style="{'--sba-x': `${-subject.bindings.value.axis.scrollX}px`}">
        <ArrangeStrands data-lab-subject v-bind="subject.bindings.value" :status="status" :chapters="chapters" :name-of="nameOf" />
    </div>
</template>
