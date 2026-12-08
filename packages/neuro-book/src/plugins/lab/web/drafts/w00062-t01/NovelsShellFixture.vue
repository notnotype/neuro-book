<script setup lang="ts">
/**
 * w00062 t01 小说站外壳原型 Lab 台子。
 * 将 NovelsShell 铺满画布，并把原型演示开关（身份、移动端导航、切换动效、模拟延迟、快捷跳 404）投送到 Lab 顶栏控制区。
 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption} from "@notnotype/nb-ui/components";
import {ref, useTemplateRef, watch} from "vue";

import LabFixtureControls from "../../LabFixtureControls.vue";
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import NovelsShell from "./NovelsShell.vue";
import type {ShellLatencyMs, ShellMobileNav, ShellProfileVariant, ShellRole, ShellTransitionMode} from "./samples";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsShell>(() => props.input, []);
const shellRef = useTemplateRef<InstanceType<typeof NovelsShell>>("shellRef");
const resetKey = ref(0);

const roleOptions: SegmentedControlOption[] = [
    {value: "guest", label: "访客"},
    {value: "user", label: "用户"},
    {value: "admin", label: "管理"},
];

const mobileNavOptions: SegmentedControlOption[] = [
    {value: "tabs", label: "底栏"},
    {value: "drawer", label: "抽屉"},
];

const transitionOptions: SegmentedControlOption[] = [
    {value: "slide-full", label: "整页推入"},
    {value: "slide-short", label: "短横移"},
    {value: "fade", label: "淡入淡出"},
    {value: "slide", label: "r1短移"},
];

const profileVariantOptions: SegmentedControlOption[] = [
    {value: "a", label: "资料A"},
    {value: "b", label: "资料B"},
];

const meEmptyOptions: SegmentedControlOption[] = [
    {value: "filled", label: "有数据"},
    {value: "empty", label: "空态"},
];

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
    {value: 1500, label: "1500ms"},
];

function updateRole(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "guest" || val === "user" || val === "admin") {
        shellRef.value.role = val satisfies ShellRole;
    }
}

function updateMobileNav(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "tabs" || val === "drawer") {
        shellRef.value.activeMobileNav = val satisfies ShellMobileNav;
    }
}

function updateTransition(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "fade" || val === "slide" || val === "slide-short" || val === "slide-full") {
        shellRef.value.activeTransition = val satisfies ShellTransitionMode;
    }
}

function updateLatency(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === 0 || val === 400 || val === 1500) {
        shellRef.value.latencyMs = val satisfies ShellLatencyMs;
    }
}

function updateProfileVariant(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "a" || val === "b") {
        shellRef.value.activeProfileVariant = val satisfies ShellProfileVariant;
    }
}

function updateMeEmpty(val: string | number | boolean | null): void {
    if (shellRef.value === null) return;
    if (val === "filled" || val === "empty") {
        shellRef.value.isMeEmpty = val === "empty";
    }
}

function jumpNotFound(): void {
    shellRef.value?.navigate({kind: "not-found", missingPath: "/works/missing-demo"});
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
        <NovelsShell
            ref="shellRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
        />
    </div>
    <LabFixtureControls>
        <div class="ns-fixture-controls">
            <SegmentedControl
                :model-value="shellRef?.role ?? 'admin'"
                :options="roleOptions"
                size="xs"
                aria-label="身份"
                @update:model-value="updateRole"
            />
            <SegmentedControl
                :model-value="shellRef?.activeMobileNav ?? 'tabs'"
                :options="mobileNavOptions"
                size="xs"
                aria-label="移动端导航"
                @update:model-value="updateMobileNav"
            />
            <SegmentedControl
                :model-value="shellRef?.activeTransition ?? 'slide-full'"
                :options="transitionOptions"
                size="xs"
                aria-label="切换动效"
                @update:model-value="updateTransition"
            />
            <SegmentedControl
                :model-value="shellRef?.activeProfileVariant ?? 'a'"
                :options="profileVariantOptions"
                size="xs"
                aria-label="资料页版式"
                @update:model-value="updateProfileVariant"
            />
            <SegmentedControl
                :model-value="shellRef?.isMeEmpty ? 'empty' : 'filled'"
                :options="meEmptyOptions"
                size="xs"
                aria-label="用户中心数据状态"
                @update:model-value="updateMeEmpty"
            />
            <SegmentedControl
                :model-value="shellRef?.latencyMs ?? 0"
                :options="latencyOptions"
                size="xs"
                aria-label="模拟延迟"
                @update:model-value="updateLatency"
            />
            <Button variant="ghost" size="sm" @click="jumpNotFound">404</Button>
            <Button variant="ghost" size="sm" @click="resetKey += 1">重置</Button>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.ns-fixture-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
