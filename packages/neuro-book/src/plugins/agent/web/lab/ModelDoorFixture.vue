<script setup lang="ts">
/** “还没有模型”第一屏的 Lab 夹具：给它一块聊天区大小的地方（`-narrow` 结尾 390px 宽，`-page` 结尾为编辑区整页宽），“接上模型”记进事件栏。 */
import ModelDoor from "nbook/plugins/agent/web/components/ModelDoor.vue";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const input = props.input?.props as {name?: string; avatar?: string | null} | undefined;
const name = input?.name ?? "";
const avatar = input?.avatar ?? null;
</script>

<template>
    <div
        :class="props.scene.endsWith('-narrow')
            ? 'h-[480px] w-[min(390px,100%)]'
            : props.scene.endsWith('-page')
                ? 'h-[560px] w-[min(860px,100%)] rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--panel-surface)]'
                : 'h-[480px] w-[min(560px,100%)]'"
        class="flex"
    >
        <ModelDoor :name="name" :avatar="avatar" @connect="record('connect')" />
    </div>
</template>
