<script setup lang="ts">
/**
 * w00062 t01 账号站两种外壳对比原型 Lab 台子。
 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption} from "@notnotype/nb-ui/components";
import {ref, useTemplateRef, watch} from "vue";

import LabFixtureControls from "../../LabFixtureControls.vue";
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SiteAccountShell from "./SiteAccountShell.vue";
import type {AccountShellLayout, ShellLatencyMs, ShellTransitionMode} from "./samples";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SiteAccountShell>(() => props.input, []);
const shellRef = useTemplateRef<InstanceType<typeof SiteAccountShell>>("shellRef");
const resetKey = ref(0);

const layoutOptions: SegmentedControlOption[] = [
    {value: "sidebar", label: "全高侧栏"},
    {value: "header", label: "顶栏+左导航"},
];

const roleOptions: SegmentedControlOption[] = [
    {value: "user", label: "用户"},
    {value: "admin", label: "管理"},
];

const transitionOptions: SegmentedControlOption[] = [
    {value: "crossfade", label: "淡入淡出"},
    {value: "fade-through", label: "先淡出再淡入"},
    {value: "slide-full", label: "整页推入"},
    {value: "slide-short", label: "短横移"},
    {value: "fade", label: "旧淡出"},
    {value: "slide", label: "r1短移"},
];

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
    {value: 1500, label: "1500ms"},
];

function updateLayout(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "sidebar" || val === "header") {
        shellRef.value.activeLayout = val satisfies AccountShellLayout;
    }
}

function updateRole(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "user" || val === "admin") {
        shellRef.value.role = val;
    }
}

function updateTransition(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "crossfade" || val === "fade-through" || val === "fade" || val === "slide" || val === "slide-short" || val === "slide-full") {
        shellRef.value.activeTransition = val satisfies ShellTransitionMode;
    }
}

function updateLatency(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === 0 || val === 400 || val === 1500) {
        shellRef.value.latencyMs = val satisfies ShellLatencyMs;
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
        <SiteAccountShell
            ref="shellRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
        />
    </div>
    <LabFixtureControls>
        <div class="sa-fixture-controls">
            <SegmentedControl
                :model-value="shellRef?.activeLayout ?? 'sidebar'"
                :options="layoutOptions"
                size="xs"
                aria-label="外壳形态"
                @update:model-value="updateLayout"
            />
            <SegmentedControl
                :model-value="shellRef?.role ?? 'user'"
                :options="roleOptions"
                size="xs"
                aria-label="身份"
                @update:model-value="updateRole"
            />
            <SegmentedControl
                :model-value="shellRef?.activeTransition ?? 'fade-through'"
                :options="transitionOptions"
                size="xs"
                aria-label="切换动效"
                @update:model-value="updateTransition"
            />
            <SegmentedControl
                :model-value="shellRef?.latencyMs ?? 0"
                :options="latencyOptions"
                size="xs"
                aria-label="模拟延迟"
                @update:model-value="updateLatency"
            />
            <Button variant="ghost" size="sm" @click="resetKey += 1">重置</Button>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.sa-fixture-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
