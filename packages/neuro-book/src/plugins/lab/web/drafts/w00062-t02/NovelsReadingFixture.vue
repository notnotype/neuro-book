<script setup lang="ts">
/**
 * w00062 t02 小说站阅读页原型的 Component Lab 台子。
 * 将 NovelsReading 铺满画布，并把演示开关（详情页版式 A/B、手机阅读器操作 A/B、身份、模拟延迟、重置）投送到 Lab 顶栏控制区。
 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {ref, useTemplateRef, watch} from "vue";

import {LabFixtureControls, useLabSubject, type LabFixtureProps} from "../../scene-kit";
import NovelsReading from "./NovelsReading.vue";
import type {MobileBarMode, ReaderRole, ReadingLatencyMs, ReadingViewKind, WorkLayoutVariant} from "./model";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsReading>(() => props.input, []);
const readingRef = useTemplateRef<InstanceType<typeof NovelsReading>>("readingRef");
const resetKey = ref(0);

const viewOptions: SegmentedControlOption[] = [
    {value: "work", label: "详情页"},
    {value: "reader", label: "阅读器"},
];

const layoutOptions: SegmentedControlOption[] = [
    {value: "a", label: "版式 A"},
    {value: "b", label: "版式 B"},
];

const mobileBarOptions: SegmentedControlOption[] = [
    {value: "bar", label: "手机 A 常驻"},
    {value: "immersive", label: "手机 B 沉浸"},
];

const roleOptions: SegmentedControlOption[] = [
    {value: "user", label: "已登录"},
    {value: "guest", label: "游客"},
];

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
    {value: 1500, label: "1500ms"},
];

function updateView(v: SegmentedControlValue): void {
    if (!readingRef.value) return;
    if (v === "work" || v === "reader") {
        readingRef.value.currentView = v satisfies ReadingViewKind;
    }
}

function updateLayout(v: SegmentedControlValue): void {
    if (!readingRef.value) return;
    if (v === "a" || v === "b") {
        readingRef.value.activeWorkLayout = v satisfies WorkLayoutVariant;
    }
}

function updateMobileBar(v: SegmentedControlValue): void {
    if (!readingRef.value) return;
    if (v === "bar" || v === "immersive") {
        readingRef.value.activeMobileBarMode = v satisfies MobileBarMode;
    }
}

function updateRole(v: SegmentedControlValue): void {
    if (!readingRef.value) return;
    if (v === "user" || v === "guest") {
        readingRef.value.role = v satisfies ReaderRole;
    }
}

function updateLatency(v: SegmentedControlValue): void {
    if (!readingRef.value) return;
    if (v === 0 || v === 400 || v === 1500) {
        readingRef.value.latencyMs = v satisfies ReadingLatencyMs;
    }
}

watch(
    () => props.scene,
    () => {
        resetKey.value += 1;
    },
);
</script>

<template>
    <div class="h-full w-full" data-lab-subject>
        <NovelsReading
            ref="readingRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
        />
    </div>
    <LabFixtureControls>
        <div class="nr-ctrl-row">
            <SegmentedControl
                :model-value="readingRef?.currentView ?? 'work'"
                :options="viewOptions"
                size="xs"
                aria-label="视图"
                data-lab-ctrl="view"
                @update:model-value="updateView"
            />
            <SegmentedControl
                :model-value="readingRef?.activeWorkLayout ?? 'a'"
                :options="layoutOptions"
                size="xs"
                aria-label="详情页版式"
                data-lab-ctrl="work-layout"
                @update:model-value="updateLayout"
            />
            <SegmentedControl
                :model-value="readingRef?.activeMobileBarMode ?? 'bar'"
                :options="mobileBarOptions"
                size="xs"
                aria-label="阅读器手机操作"
                data-lab-ctrl="mobile-bar"
                @update:model-value="updateMobileBar"
            />
            <SegmentedControl
                :model-value="readingRef?.role ?? 'user'"
                :options="roleOptions"
                size="xs"
                aria-label="读者身份"
                data-lab-ctrl="role"
                @update:model-value="updateRole"
            />
            <SegmentedControl
                :model-value="readingRef?.latencyMs ?? 0"
                :options="latencyOptions"
                size="xs"
                aria-label="切章模拟延迟"
                data-lab-ctrl="latency"
                @update:model-value="updateLatency"
            />
            <Button variant="ghost" size="sm" @click="resetKey += 1">重置</Button>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.nr-ctrl-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
