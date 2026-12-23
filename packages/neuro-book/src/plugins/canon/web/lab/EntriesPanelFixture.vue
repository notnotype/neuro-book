<script setup lang="ts">
/** 设定目录的外框：看法、搜索词与条件是场景的双向绑定；默认插槽放一段占位的树。 */
import EntriesPanel from "nbook/plugins/canon/web/components/entries/EntriesPanel.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof EntriesPanel>(() => props.input, ["create", "open-first", "open-gallery"]);
</script>

<template>
    <EntriesPanel data-lab-subject class="h-96 w-[min(20rem,100%)]" v-bind="subject.bindings.value">
        <div class="flex-1 px-4 py-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">人物、地点、物品</div>
    </EntriesPanel>
</template>
