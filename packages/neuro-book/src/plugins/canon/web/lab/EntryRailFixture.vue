<script setup lang="ts">
/** 模块轻轨的夹具：选中的分页与看法是场景的双向绑定，面板只放一行占位。 */
import EntryRail from "nbook/plugins/canon/web/components/entry-page/EntryRail.vue";
import "nbook/plugins/canon/web/sheet-tone.css";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
const tabId = (value: string): string => `lab-rail-${value}`;

const subject = useLabSubject<typeof EntryRail>(() => props.input, ["manage", "menu", "context"]);
</script>

<template>
    <div class="canon-sheet-tone w-full">
        <EntryRail data-lab-subject v-bind="subject.bindings.value" :tab-id="tabId" />
        <div id="lab-panel" role="tabpanel" :aria-labelledby="tabId(String(subject.bindings.value.modelValue))" class="mt-3 text-[length:var(--text-sm)] text-[var(--text-muted)]">（分页内容由条目页画）</div>
    </div>
</template>
