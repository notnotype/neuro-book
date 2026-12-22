<script setup lang="ts">
/** “还没有模型”第一屏的 Lab 夹具：给它一块聊天区大小的地方（`-narrow` 结尾 390px 宽），“接上模型”记进事件栏。 */
import ModelDoor from "nbook/plugins/agent/web/components/ModelDoor.vue";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const name = (props.input?.props as {name?: string} | undefined)?.name ?? "";
</script>

<template>
    <div :class="props.scene.endsWith('-narrow') ? 'w-[min(390px,100%)]' : 'w-[min(560px,100%)]'" class="flex h-[480px]">
        <ModelDoor :name="name" @connect="record('connect')" />
    </div>
</template>
