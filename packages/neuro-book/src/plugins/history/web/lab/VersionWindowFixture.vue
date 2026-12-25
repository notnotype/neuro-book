<script setup lang="ts">
/**
 * 版本历史窗口的 Lab 场景：版本与读写都不在场景输入里（输入只能是 JSON），夹具按场景 id 建一份内存来源（`memory-versions.ts`），
 * 窗口状态是真实的。控件让下一次恢复失败；“重置”整份重建。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {ref, shallowRef} from "vue";

import {LabFixtureControls, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import type {RestoreOutcome} from "../../shared/contracts";
import VersionWindow from "../components/VersionWindow.vue";
import {createVersionsSession} from "../versions";
import type {VersionsSession} from "../versions";
import {memoryVersions} from "./memory-versions";
import type {MemoryVersions} from "./memory-versions";

const props = defineProps<LabFixtureProps>();

const english = /(?:^|-)english$/u.test(props.scene);
const api = shallowRef<MemoryVersions | null>(null);
const session = shallowRef<VersionsSession | null>(null);
const generation = ref(0);
const outcome = ref("ok");

function boot(): void {
    api.value = memoryVersions({english, empty: props.scene === "empty", available: props.scene !== "elsewhere", broken: props.scene === "failed", latency: 300});
    outcome.value = "ok";
    const created = createVersionsSession(api.value);
    session.value = created;
    generation.value += 1;
    void created.show("project://manuscript/001/index.md", english ? "Rainy Night" : "雨夜");
}
boot();

const OUTCOMES: ReadonlyArray<{readonly value: string; readonly label: string; readonly outcome: RestoreOutcome | null}> = [
    {value: "ok", label: "恢复结果：成功", outcome: null},
    {value: "blocked", label: "恢复结果：文稿没存好", outcome: {status: "documents-blocked", documents: []}},
    {value: "conflict", label: "恢复结果：正在别处改动", outcome: {status: "failed", code: "conflict"}},
];
function choose(value: string): void {
    outcome.value = value;
    api.value?.refuse(OUTCOMES.find((item) => item.value === value)?.outcome ?? null);
}
</script>

<template>
    <div class="flex h-full w-full flex-col">
        <LabFixtureControls>
            <Select :model-value="outcome" :options="OUTCOMES.map(({value, label}) => ({value, label}))" size="sm" aria-label="恢复的结果" @update:model-value="choose" />
            <Button size="sm" variant="ghost" @click="boot">重置</Button>
        </LabFixtureControls>
        <VersionWindow v-if="session !== null" :key="generation" :session="session" data-lab-subject />
    </div>
</template>
