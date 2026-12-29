<script setup lang="ts">
/** 枢纽的岛头：工具由各页放进插槽，这里放一组单行浮纸筛选与一颗主按钮。 */
import {Button, FilterBar} from "@notnotype/nb-ui/components";
import type {FilterBarOption} from "@notnotype/nb-ui/components";

import HubBar from "nbook/plugins/plot/web/components/HubBar.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {computed, shallowRef} from "vue";

import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const subject = useLabSubject<typeof HubBar>(() => props.input, []);
const english = computed(() => props.scene.endsWith("-english"));
const segment = shallowRef("all");
const options = computed<FilterBarOption[]>(() => [
    {value: "all", label: english.value ? "All" : "全部", iconClass: "i-lucide-layout-grid", count: 5},
    {value: "only", label: english.value ? "Only the reader knows" : "只有读者知道", iconClass: "i-lucide-eye", count: 2},
    {value: "unaware", label: english.value ? "Reader doesn't know yet" : "读者还不知道", iconClass: "i-lucide-eye-off", count: 2},
]);
</script>

<template>
    <HubBar data-lab-subject class="w-full" v-bind="subject.bindings.value">
        <template #toolbar>
            <FilterBar v-model="segment" class="min-w-0 flex-1" size="sm" hide-empty :aria-label="english ? 'Filter' : '筛选'" :options="options" />
            <Button class="shrink-0" size="sm" variant="primary" icon-class="i-lucide-plus">{{ english ? "New secret" : "新建秘密" }}</Button>
        </template>
    </HubBar>
</template>
