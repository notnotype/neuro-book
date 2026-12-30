<script setup lang="ts">
/** 文件视图里按名称找到的文件：结果替换树时的样子；点一行记成事件。 */
import FileMatches from "nbook/plugins/explorer/web/components/FileMatches.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideExplorerText} from "./explorer-text";

const props = defineProps<LabFixtureProps>();
provideExplorerText(props.scene);

const subject = useLabSubject<typeof FileMatches>(() => props.input, ["open"]);
</script>

<template>
    <div class="flex h-80 w-full flex-col bg-[var(--bg-sidebar)] pt-2">
        <FileMatches data-lab-subject v-bind="subject.bindings.value" class="min-h-0 flex-1" />
    </div>
</template>
