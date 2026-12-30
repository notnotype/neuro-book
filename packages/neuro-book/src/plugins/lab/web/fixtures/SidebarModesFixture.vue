<script setup lang="ts">
/** 侧栏分节头里的看法切换：换选中时旁边的字不挪。 */
import SidebarModes from "nbook/ui/sidebar/SidebarModes.vue";
import {useLabSubject, type LabFixtureProps} from "../lab-subject";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SidebarModes>(() => props.input);
</script>

<template>
    <div class="flex h-9 w-full items-center gap-1 bg-[var(--bg-sidebar)] px-3 text-sm">
        <span>设定</span>
        <SidebarModes data-lab-subject v-bind="subject.bindings.value" />
        <span class="text-xs text-[var(--text-muted)]">旁边的字</span>
    </div>
</template>
