<script setup lang="ts">
import type {Ref} from "vue";

import type {
    FeedCardItem,
    FeedLayoutRegistration,
    WatchdogStatus,
} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import CosmosWorkbenchShell from "./CosmosWorkbenchShell.vue";

export interface CosmosShellController {
    readonly layouts: Ref<ReadonlyArray<FeedLayoutRegistration>>;
    readonly watchdog: Ref<WatchdogStatus>;
    readonly items: Ref<ReadonlyArray<FeedCardItem>>;
    readonly mode: Ref<"sample" | "empty">;
    readonly appearance: Ref<SafeHtmlAppearance>;
    readonly connectionState: Ref<"online" | "offline">;
    toggleAppearance(): void;
    changeMode(mode: "sample" | "empty"): Promise<void>;
}

const props = defineProps<{
    controller: CosmosShellController;
}>();
</script>

<template>
    <CosmosWorkbenchShell
        :layouts="props.controller.layouts.value"
        :watchdog="props.controller.watchdog.value"
        :items="props.controller.items.value"
        :mode="props.controller.mode.value"
        :appearance="props.controller.appearance.value"
        :connection-state="props.controller.connectionState.value"
        @toggle-appearance="props.controller.toggleAppearance()"
        @change-mode="(next) => void props.controller.changeMode(next)"
    />
</template>
