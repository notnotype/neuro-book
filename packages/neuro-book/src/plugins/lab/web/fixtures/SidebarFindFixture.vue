<script setup lang="ts">
/** 侧栏查找框：放进一行与面板头同样的头里，看它盖住标题、右边按钮不动。 */
import {IconButton} from "@notnotype/nb-ui/components";

import SidebarFind from "nbook/ui/sidebar/SidebarFind.vue";
import {useLabSubject, type LabFixtureProps} from "../lab-subject";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SidebarFind>(() => props.input, ["close", "submit", "down"]);
</script>

<template>
    <div class="flex h-9 w-full items-center bg-[var(--bg-sidebar)] px-2 [container-type:inline-size]">
        <span class="text-sm">目录</span>
        <span class="flex-1"></span>
        <div class="relative flex gap-0.5">
            <IconButton size="xs" icon-class="i-lucide-list-filter" aria-label="查找" />
            <IconButton size="xs" icon-class="i-lucide-plus" aria-label="新建" />
            <IconButton size="xs" icon-class="i-lucide-ellipsis" aria-label="更多" />
            <SidebarFind data-lab-subject v-bind="subject.bindings.value" />
        </div>
    </div>
</template>
