<script setup lang="ts">
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {RecoveryPhase} from "../state/workbench";
import {useCosmosText} from "../text";

const props = defineProps<{
    phase: RecoveryPhase;
    reason: string;
}>();

const emit = defineEmits<{
    reconnect: [];
    dismiss: [];
}>();

const text = useCosmosText();

const message = computed(() => {
    switch (props.phase) {
        case "reconnecting":
            return text.t("recovery.reconnecting");
        case "recovered":
            return text.t("recovery.recovered");
        case "failed":
            return text.t("recovery.failed", {reason: props.reason});
        default:
            return text.t("recovery.down");
    }
});
</script>

<template>
    <div class="cosmos-collapse" :data-open="props.phase !== 'hidden'" :data-cosmos-recovery="props.phase">
        <div :inert="props.phase === 'hidden'">
            <div
                class="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--cosmos-radius-card)] px-5 py-3 text-sm transition-colors duration-[var(--motion-move)]"
                :style="props.phase === 'recovered' ? {background: 'var(--status-success-bg)', color: 'var(--status-success)'} : {background: 'var(--cosmos-clay-bg)', color: 'var(--cosmos-clay)'}"
            >
                <span class="size-4 shrink-0" :class="props.phase === 'recovered' ? 'i-lucide-plug-zap' : props.phase === 'reconnecting' ? 'i-lucide-loader-circle animate-spin motion-reduce:animate-none' : 'i-lucide-unplug'" />
                <span role="status" class="min-w-0 flex-1 font-medium">{{ message }}</span>
                <Button v-if="props.phase === 'down' || props.phase === 'failed'" size="sm" variant="primary" data-cosmos-reconnect @click="emit('reconnect')">{{ text.t("recovery.reconnect") }}</Button>
                <Button size="sm" variant="ghost" data-cosmos-recovery-dismiss @click="emit('dismiss')">{{ text.t("recovery.dismiss") }}</Button>
            </div>
        </div>
    </div>
</template>
