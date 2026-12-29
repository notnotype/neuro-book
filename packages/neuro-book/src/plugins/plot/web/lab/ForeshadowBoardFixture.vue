<script setup lang="ts">
/**
 * 伏笔脉络轴整块（`ForeshadowBoard`）。样本数据在场景的 props 里（`foreshadow-sample.ts`），看法、需留心、搜索、卷是场景的模型；
 * 写入换成等 0.6 秒就成功的替身（不是 JSON 数据，由夹具给），抽屉、待排、新建窗口都点得动，数据不随写入变。抽屉、待排浮笺与新建
 * 窗口的场景在挂上后由夹具打开。注入剧情的翻译端口（`plot-text.ts`）。
 */
import {nextTick, shallowRef, watch} from "vue";

import ForeshadowBoard from "nbook/plugins/plot/web/components/ForeshadowBoard.vue";
import type {EntryOption, ForeshadowWriter} from "nbook/plugins/plot/web/foreshadow-writes";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const subject = useLabSubject<typeof ForeshadowBoard>(() => props.input, ["update:lens", "update:attention", "update:query", "update:volume", "open-entry", "open-chapter", "retry"]);

const settle = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 600));
const ok = () => settle({ok: true as const, value: null});
const writer: ForeshadowWriter = {
    create: async () => settle({ok: true as const, value: {id: "fs-new", version: 2}}),
    edit: ok,
    remove: ok,
    addNode: ok,
    editNode: ok,
    removeNode: ok,
    beats: async () => [],
};
const loadEntries = async (): Promise<readonly EntryOption[]> => {
    const names = (props.input?.props?.names ?? {}) as Record<string, {name: string; type: string}>;
    return Object.entries(names).map(([id, name]) => ({id, name: name.name, kind: name.type}));
};

const board = shallowRef<InstanceType<typeof ForeshadowBoard> | null>(null);
watch(board, async (instance) => {
    if (instance === null) return;
    await nextTick();
    if (props.scene.startsWith("drawer-add-node")) {
        instance.select("fs-bell", "fs-bell:38");
        await nextTick();
        document.querySelector<HTMLElement>("[data-fs-node-add]")?.click();
    } else if (props.scene.startsWith("drawer-node")) instance.select("fs-bell", "fs-bell:38");
    else if (props.scene.startsWith("drawer")) instance.select("fs-bell", null);
    else if (props.scene.startsWith("create")) instance.openCreate(false);
    else if (props.scene === "unplaced") document.querySelector<HTMLElement>("[data-fs-unplaced-fab]")?.click();
});
</script>

<template>
    <ForeshadowBoard ref="board" data-lab-subject class="h-full" v-bind="subject.bindings.value" :writer="writer" :load-entries="loadEntries" />
</template>
