<script setup lang="ts">
import {onMounted, provide} from "vue";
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

onMounted(() => void props.workbench.start());
</script>

<template>
    <CosmosWorkbenchShell :workbench="props.workbench" :layouts="props.layouts.value" />
</template>
