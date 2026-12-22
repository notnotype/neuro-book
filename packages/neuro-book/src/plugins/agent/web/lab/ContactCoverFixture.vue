<script setup lang="ts">
/** 聊天区盖层的 Lab 夹具：给盖层一块定位的聊天区（它铺满父元素），按场景的输入画，事件记进事件栏。场景 id 以 `-narrow` 结尾的聊天区 390px 宽。 */
import ContactCover from "nbook/plugins/agent/web/components/ContactCover.vue";
import type {ContactCoverState} from "nbook/plugins/agent/web/components/ContactCover.vue";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const input = props.input?.props as {cover: ContactCoverState; closable?: boolean} | undefined;
const cover = input?.cover ?? {kind: "pick-bot"};
</script>

<template>
    <div :class="props.scene.endsWith('-narrow') ? 'w-[min(390px,100%)]' : 'w-[min(360px,100%)]'" class="relative h-[360px]">
        <ContactCover :cover="cover" :closable="input?.closable" @connect="record('connect')" @leave-connect="record('leave-connect')" @retry="(key: string) => record('retry', key)" @show-bots="record('show-bots')" @close="record('close')" />
    </div>
</template>
