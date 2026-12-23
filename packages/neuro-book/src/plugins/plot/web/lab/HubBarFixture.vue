<script setup lang="ts">
/** 枢纽的岛头：工具由各页放进插槽，这里放一组筛选与一颗主按钮。 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";

import HubBar from "nbook/plugins/plot/web/components/HubBar.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {computed, shallowRef} from "vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof HubBar>(() => props.input, []);
const english = computed(() => props.scene.endsWith("-english"));
const segment = shallowRef("all");
const options = computed(() => (english.value ? ["All", "Reader only", "Reader unaware"] : ["全部", "只有读者知道", "读者还不知道"]).map((label, index) => ({label, value: ["all", "only", "unaware"][index]!})));
</script>

<template>
    <HubBar data-lab-subject class="w-full" v-bind="subject.bindings.value">
        <template #toolbar>
            <SegmentedControl v-model="segment" size="sm" :aria-label="english ? 'Filter' : '筛选'" :options="options" />
            <Button class="ml-auto" size="sm" variant="primary">{{ english ? "New secret" : "记一个秘密" }}</Button>
        </template>
    </HubBar>
</template>
