<script setup lang="ts">
/** 输入框上方独立悬停的模型故障轻浮暖纸签（同名 .md）：极简单层卡片，直白写明原因与一步修复/解除动作，不焊进输入框、不堆冗余模型芯片。 */
import {computed} from "vue";

import type {ComposerModelFaultView} from "../../types";
import AgentSlipCard from "./AgentSlipCard.vue";
import type {SlipAction} from "./slip";

defineOptions({name: "AgentNoticeCard"});

const props = defineProps<{
    notice: ComposerModelFaultView;
}>();

const emit = defineEmits<{
    (e: "act", action: string): void;
}>();

const tone = computed(() => props.notice.tone ?? "warning");
const actions = computed(() => props.notice.actions.map(({id, label}, index): SlipAction => ({
    id, label, look: index === 0 ? "primary" : "secondary", attrs: {"data-availability-action": id},
})));
</script>

<template>
    <AgentSlipCard
        :tone="tone"
        :title="props.notice.title"
        :message="props.notice.message"
        :actions="actions"
        :data-fault-tone="tone"
        role="alert"
        data-composer-availability
        data-notice-card
        @act="emit('act', $event)"
    >
        <template #icon>
            <span :class="[props.notice.icon ?? (tone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'), 'acv-notice-card__icon']" />
        </template>
    </AgentSlipCard>
</template>

<style scoped>
.acv-notice-card__icon {
    width: 15px;
    height: 15px;
}
</style>
