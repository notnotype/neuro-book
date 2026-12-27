<script setup lang="ts">
/** “本章剧情”：读取与共享 store 接在编排的样本上，跟着场景给的章走；伏笔与知情在样本里是空的。开别的界面的几个入口不做事。 */
import {onUnmounted, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import {sampleBeatsStore, sampleClient, sampleReads} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";
import {sampleLoop} from "./loop-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const kind: BeatSampleKind = props.scene === "loading" ? "pending" : props.scene === "failed" ? "failed" : "sample";
const {reads} = sampleReads();
const client = {...sampleClient(kind), ...sampleLoop("findings")};
const store = sampleBeatsStore(kind, reads);
onUnmounted(() => store.dispose());
const chapter = shallowRef<string | null>(props.scene === "pick" ? null : "c1");
const nothing = (): void => undefined;
</script>

<template>
    <div class="h-full w-full">
        <ChapterCheatView
            data-lab-subject
            :reads="reads"
            :client="client"
            :beats-store="store"
            :active-document="shallowRef('')"
            :follow="() => chapter"
            :on-open-chapter="(id: string) => (chapter = id)"
            :on-open-causal-net="nothing"
            :on-open-arrange="nothing"
            :on-open-arrange-split="nothing"
            :on-open-ledger="nothing"
            :on-open-decisions="nothing"
            :on-open-secrets="nothing"
            :on-open-models="nothing"
        />
    </div>
</template>
