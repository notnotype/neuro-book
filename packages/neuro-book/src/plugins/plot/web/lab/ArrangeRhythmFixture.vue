<script setup lang="ts">
/** 节奏带：横滚停在场景给的章；字数、拍数与伏笔数是函数，由夹具按场景给。 */
import {useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import ArrangeRhythm from "../components/beats/ArrangeRhythm.vue";
import {sampleWords} from "./arrange-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const dense = props.scene.startsWith("dense") || props.scene.endsWith("-english");
const beats = (chapter: string): number => (dense ? 26 : Number(chapter.slice(3)) % 9);
const written = (chapter: string): number => Math.floor(beats(chapter) / 2);
const nodes = (chapter: string): number => (dense ? 2 : Number(chapter.slice(3)) % 3);
const subject = useLabSubject<typeof ArrangeRhythm>(() => props.input, []);
</script>

<template>
    <div>
        <ArrangeRhythm data-lab-subject v-bind="subject.bindings.value" :words="sampleWords" :beats="beats" :written="written" :nodes="nodes" />
    </div>
</template>
