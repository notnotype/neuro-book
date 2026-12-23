<script setup lang="ts">
/**
 * 编辑与溯源抽屉的夹具：抽屉里放宿主会放的两样（`ConfirmBar` 的抽屉排法与 `OriginList`），场景只给标题与几样开关；“关闭”记成事件、
 * 由夹具当宿主收起，控件条里能再打开。
 */
import {shallowRef} from "vue";

import ConfirmBar from "nbook/plugins/canon/web/components/editing/ConfirmBar.vue";
import EditDrawer from "nbook/plugins/canon/web/components/editing/EditDrawer.vue";
import OriginList from "nbook/plugins/canon/web/components/groups/OriginList.vue";

import {LabFixtureControls, type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof EditDrawer>(() => props.input, ["close"]);
const open = shallowRef(true);
const editing = props.scene !== "origin-only";
const value = shallowRef("南城旧钟楼顶层钟亭暗室");
const intent = shallowRef<"creative" | "story">("story");
const note = shallowRef("");
const rows = [
    {key: "c28", where: "第 28 章", what: "拆穿假印泥后暴露行踪，由守钟人接引暂避三层阁楼", basis: {text: "原文：“先上三层，别点灯。”", estimate: false, kind: "quote", label: "原文引用", quote: "先上三层，别点灯。"}, result: "南城旧钟楼", change: "c28"},
    {key: "c8", where: "第 8 章", what: "旧钟楼突发停摆并遭封锁，为避巡夜搜查暂迁灰巷", basis: {text: "估计：大概当晚就搬了", estimate: true, kind: "estimate", label: "估计", note: "大概当晚就搬了"}, result: "灰巷修表铺", change: "c8"},
    {key: "init", where: "", what: "初值", result: "城西老钟铺"},
];
</script>

<template>
    <div class="h-full w-full">
        <EditDrawer data-lab-subject v-bind="subject.bindings.value" :open="open" :dirty="editing" @close="open = false">
            <ConfirmBar
                v-if="editing"
                variant="drawer"
                label="现在在哪"
                kind="text"
                :value="value"
                :intents="['creative', 'story']"
                :intent="intent"
                :intent-labels="{creative: '从最初起', story: '从第 42 章起'}"
                :note="note"
                note-fallback="现在在哪变了"
                :change="{before: '灰巷修表铺', after: value}"
                :preview="{route: '在第 42 章末尾记一条变更', impact: props.scene === 'impact' ? ['少了 1 条待处理', '“在这里的人”跟着变'] : []}"
                @update:value="(next: unknown) => (value = String(next))"
                @update:intent="(next) => (intent = next)"
                @update:note="(next: string) => (note = next)"
                @cancel="open = false"
            />
            <div v-else class="flex flex-col items-start gap-3">
                <p class="m-0 text-[length:var(--text-lg)]">南城旧钟楼</p>
            </div>
            <template #ledger>
                <OriginList :rows="rows" />
            </template>
        </EditDrawer>
        <LabFixtureControls>
            <button type="button" class="rounded-[var(--radius-control)] px-2 py-1 text-[length:var(--text-xs)] hover:bg-[var(--bg-hover)]" @click="open = true">打开抽屉</button>
        </LabFixtureControls>
    </div>
</template>
