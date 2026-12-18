<script setup lang="ts">
import {onMounted, onUnmounted, provide} from "vue";
import type {Ref} from "vue";

import {layoutCatalogTranslate, LAYOUT_TEXT_KEY} from "@notnotype/nb-layout/text";

import type {FeedLayoutRegistration} from "cosmos/plugins/workbench-shell/shared/contracts";

import type {Workbench} from "../state/workbench";
import {provideCosmosText} from "../text";
import type {CosmosLocale} from "../text";
import CosmosWorkbenchShell from "./CosmosWorkbenchShell.vue";

const props = defineProps<{
    workbench: Workbench;
    layouts: Readonly<Ref<ReadonlyArray<FeedLayoutRegistration>>>;
    locale: CosmosLocale;
}>();

provideCosmosText(props.locale);
provide(LAYOUT_TEXT_KEY, layoutCatalogTranslate(props.locale));

function onBeforeUnload(event: BeforeUnloadEvent): void {
    // 没保存的记忆草稿只在页面里：让浏览器问一声。
    if (props.workbench.memoryEditor.dirty.value) event.preventDefault();
}

onMounted(() => {
    window.addEventListener("beforeunload", onBeforeUnload);
    void props.workbench.start();
});

onUnmounted(() => {
    window.removeEventListener("beforeunload", onBeforeUnload);
});
</script>

<template>
    <CosmosWorkbenchShell :workbench="props.workbench" :layouts="props.layouts.value" />
</template>
