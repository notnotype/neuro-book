<script setup lang="ts">
/** 热力图的场景：今天、读屏名字与图例来自场景输入；一年的字数由夹具按场景从样本算（`sparse` 刚装上，其余常写），档位与提示同统计页的写作热力图。 */
import {computed} from "vue";

import {useLabSubject, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import StatsHeatmap from "nbook/plugins/stats/web/components/StatsHeatmap.vue";

import type {LocalDay} from "../../shared/contracts";
import {dayWords, formatDay, levelOf} from "../dashboard";
import {hintLines} from "../hint";
import {useStatsText} from "../text";
import {sampleDays} from "./samples";
import {provideStatsLabText} from "./stats-lab-text";

const props = defineProps<LabFixtureProps>();
provideStatsLabText(props.scene);
const text = useStatsText();
const subject = useLabSubject<typeof StatsHeatmap>(() => props.input);
const locale = props.scene.endsWith("english") ? "en-US" : "zh-CN";
const words = computed(() => dayWords(sampleDays(371, props.scene === "sparse" ? "sparse" : "typical")));
const level = (day: LocalDay) => levelOf(words.value.get(day));
const hint = (day: LocalDay): string[] => hintLines(text, formatDay(day, locale), words.value.get(day) ?? null);
</script>

<template>
    <StatsHeatmap data-lab-subject v-bind="subject.bindings.value" :level="level" :hint="hint" />
</template>
