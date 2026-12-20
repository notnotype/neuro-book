<script setup lang="ts">
/** 单独挂载一条插进来的消息：消息来自场景输入，服务由夹具补齐（与 AgentConversationView 夹具一致）。 */
import {AgentInsertedEntry} from "@notnotype/nb-agent-ui/lab";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {labAgentServices, provideLabAgentHost} from "./host";

const props = defineProps<LabFixtureProps>();
provideLabAgentHost();
const subject = useLabSubject<typeof AgentInsertedEntry>(() => props.input, ["action"]);
const services = labAgentServices();
</script>

<template>
    <!-- 悬停底色左右各伸出 4px，消息流的留白接着它。 -->
    <div class="w-full px-2">
        <AgentInsertedEntry data-lab-subject class="w-full" v-bind="subject.bindings.value" :services="services" />
    </div>
</template>
