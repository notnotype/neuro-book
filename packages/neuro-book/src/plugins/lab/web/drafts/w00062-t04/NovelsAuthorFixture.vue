<script setup lang="ts">
/**
 * w00062 t04 小说站“作者公开主页”原型的 Component Lab 台子。
 * 将 NovelsAuthorPage 铺满画布，并在控制条暴露身份、公开作品数、有无简介、
 * 用户名不存在切换、加载态、模拟延迟、重置与最近一次模拟跳转目标。
 */
import {Badge, Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef, watch} from "vue";

import {LabFixtureControls, useLabSubject, type LabFixtureProps} from "../../scene-kit";
import NovelsAuthorPage from "./NovelsAuthorPage.vue";
import {
    formatAuthorNavTarget,
    type AuthorLoadState,
    type AuthorNavTarget,
    type AuthorPageLatencyMs,
    type AuthorViewerRole,
    type AuthorWorkCountPreset,
} from "./model";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsAuthorPage>(() => props.input, []);
const pageRef = useTemplateRef<InstanceType<typeof NovelsAuthorPage>>("pageRef");
const resetKey = ref(0);
const lastTarget = ref<AuthorNavTarget | null>(null);

const viewerOptions: SegmentedControlOption[] = [
    {value: "guest", label: "访客"},
    {value: "owner", label: "作者本人"},
];

const countOptions: SegmentedControlOption[] = [
    {value: 12, label: "12 部"},
    {value: 6, label: "6 部"},
    {value: 1, label: "1 部"},
    {value: 0, label: "0 部"},
];

const bioOptions: SegmentedControlOption[] = [
    {value: true, label: "有简介"},
    {value: false, label: "无简介"},
];

const loadStateOptions: SegmentedControlOption[] = [
    {value: "ready", label: "正常"},
    {value: "loading", label: "加载中"},
    {value: "error", label: "失败"},
];

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
];

const lastTargetLabel = computed(() => formatAuthorNavTarget(lastTarget.value));

function updateViewer(value: SegmentedControlValue): void {
    if (value === "guest" || value === "owner") {
        pageRef.value?.setViewer(value satisfies AuthorViewerRole);
    }
}

function updateWorkCount(value: SegmentedControlValue): void {
    if (value === 12 || value === 6 || value === 1 || value === 0) {
        pageRef.value?.setWorkCountPreset(value satisfies AuthorWorkCountPreset);
    }
}

function updateHasBio(value: SegmentedControlValue): void {
    if (typeof value === "boolean") {
        pageRef.value?.setHasBio(value);
    }
}

function updateLoadState(value: SegmentedControlValue): void {
    if (value === "ready" || value === "loading" || value === "error") {
        pageRef.value?.setLoadState(value satisfies AuthorLoadState);
    }
}

function updateLatency(value: SegmentedControlValue): void {
    if (!pageRef.value) return;
    if (value === 0 || value === 400) {
        pageRef.value.latencyMs = value satisfies AuthorPageLatencyMs;
    }
}

function toggleUnknownAuthor(): void {
    if (!pageRef.value) return;
    pageRef.value.setUnknownAuthor(!pageRef.value.unknownAuthor);
}

function handleNavigate(target: AuthorNavTarget): void {
    lastTarget.value = target;
}

function handleReset(): void {
    lastTarget.value = null;
    resetKey.value += 1;
}

watch(
    () => props.scene,
    () => {
        handleReset();
    },
);
</script>

<template>
    <div class="h-full w-full" data-lab-subject>
        <NovelsAuthorPage
            ref="pageRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
            @navigate="handleNavigate"
        />
    </div>
    <LabFixtureControls>
        <div class="na-ctrl-row">
            <SegmentedControl
                :model-value="pageRef?.viewer ?? 'guest'"
                :options="viewerOptions"
                size="xs"
                aria-label="查看身份"
                data-lab-ctrl="viewer"
                @update:model-value="updateViewer"
            />
            <SegmentedControl
                :model-value="pageRef?.unknownAuthor ? null : (pageRef?.workCountPreset ?? 12)"
                :options="countOptions"
                size="xs"
                aria-label="公开作品数"
                data-lab-ctrl="work-count"
                @update:model-value="updateWorkCount"
            />
            <SegmentedControl
                :model-value="pageRef?.hasBio ?? true"
                :options="bioOptions"
                size="xs"
                aria-label="作者简介"
                data-lab-ctrl="bio"
                @update:model-value="updateHasBio"
            />
            <SegmentedControl
                :model-value="pageRef?.loadState ?? 'ready'"
                :options="loadStateOptions"
                size="xs"
                aria-label="加载状态"
                data-lab-ctrl="load-state"
                @update:model-value="updateLoadState"
            />
            <SegmentedControl
                :model-value="pageRef?.latencyMs ?? 0"
                :options="latencyOptions"
                size="xs"
                aria-label="模拟延迟"
                data-lab-ctrl="latency"
                @update:model-value="updateLatency"
            />
            <Button
                :variant="pageRef?.unknownAuthor ? 'accent' : 'subtle'"
                size="xs"
                :aria-pressed="pageRef?.unknownAuthor ?? false"
                data-lab-ctrl="unknown-author"
                @click="toggleUnknownAuthor"
            >
                无此用户
            </Button>
            <Button variant="ghost" size="xs" data-lab-ctrl="reset" @click="handleReset">
                重置
            </Button>
            <Badge tone="neutral" variant="outline" size="sm" data-lab-last-nav>
                {{ lastTargetLabel }}
            </Badge>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.na-ctrl-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
