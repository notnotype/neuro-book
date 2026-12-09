<script setup lang="ts">
/** w00032 t49 第 1 轮：单独挂一条插进对话的消息；Markdown 与服务由 Lab 的 Agent 宿主补齐。 */
import InsertedEntryDraft from "./InsertedEntryDraft.vue";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {labAgentServices, provideLabAgentHost} from "../../fixtures/nb-agent-ui/host";

const props = defineProps<LabFixtureProps>();
provideLabAgentHost();
const services = labAgentServices();
const subject = useLabSubject<typeof InsertedEntryDraft>(() => props.input, []);
</script>

<template>
    <div class="w-full p-4" data-lab-subject>
        <InsertedEntryDraft :key="props.scene" v-bind="subject.bindings.value" :services="services" />
    </div>
</template>
