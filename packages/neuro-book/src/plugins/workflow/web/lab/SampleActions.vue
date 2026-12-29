<script setup lang="ts">
/** 三次样本运行的动作：左边一句现在停在哪，右边至多一颗主按钮。 */
import {Button} from "@notnotype/nb-ui/components";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

import type {WorkflowRunHandle} from "../../shared/contracts";

defineProps<{handle: WorkflowRunHandle}>();
const record = useLabEventSink();
</script>

<template>
    <template v-if="handle.run === 'run-writing'">
        <p>停在精修版本 v1，留住 2 处护体句</p>
        <Button size="sm" variant="ghost" @click="record('revert')">撤回至 v0</Button>
        <Button size="sm" @click="record('refine')">再精修一轮</Button>
        <Button size="sm" variant="primary" @click="record('adopt')">采用 v1</Button>
    </template>
    <template v-else-if="handle.run === 'run-agents'">
        <p>选定方案后放行下游步骤</p>
        <Button size="sm" @click="record('choose', 'b')">拍板方案 B</Button>
        <Button size="sm" variant="primary" @click="record('choose', 'a')">拍板方案 A 并继续</Button>
    </template>
    <template v-else>
        <p>2 条群像冲突待裁</p>
        <Button size="sm" @click="record('branch', 'b')">沿用 B 线</Button>
        <Button size="sm" variant="primary" @click="record('branch', 'a')">沿用 A 线</Button>
    </template>
</template>

<style scoped>
p {
    margin: 0;
    margin-inline-end: auto;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
</style>
