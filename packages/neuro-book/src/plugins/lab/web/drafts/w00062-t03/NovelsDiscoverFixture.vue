<script setup lang="ts">
/**
 * w00062 t03 小说站发现页原型的 Component Lab 台子。
 * 将 NovelsDiscover 铺满画布，并把视图态、本地阅读记录模式、模拟延迟、快捷搜索词提交、
 * 最近一次模拟跳转目标与重置投送到 Lab 控制条。
 */
import {Badge, Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef, watch} from "vue";

import {LabFixtureControls, useLabSubject, type LabFixtureProps} from "../../scene-kit";
import NovelsDiscover from "./NovelsDiscover.vue";
import {
    formatNavTarget,
    type DiscoverLatencyMs,
    type DiscoverNavTarget,
    type DiscoverViewState,
    type ResumeViewMode,
} from "./model";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsDiscover>(() => props.input, []);
const discoverRef = useTemplateRef<InstanceType<typeof NovelsDiscover>>("discoverRef");
const resetKey = ref(0);
const lastTarget = ref<DiscoverNavTarget | null>(null);

const stateOptions: SegmentedControlOption[] = [
    {value: "ready", label: "正常"},
    {value: "loading", label: "加载中"},
    {value: "error", label: "加载失败"},
    {value: "empty-catalog", label: "空书库"},
];

const resumeOptions: SegmentedControlOption[] = [
    {value: "multi", label: "3 条记录"},
    {value: "single", label: "1 条记录"},
    {value: "hydrating", label: "水合中"},
    {value: "none", label: "无记录"},
];

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
];

const lastTargetLabel = computed(() => formatNavTarget(lastTarget.value));

function updateState(value: SegmentedControlValue): void {
    if (!discoverRef.value) return;
    if (value === "ready" || value === "loading" || value === "error" || value === "empty-catalog") {
        discoverRef.value.setViewState(value satisfies DiscoverViewState);
    }
}

function updateResume(value: SegmentedControlValue): void {
    if (!discoverRef.value) return;
    if (value === "multi" || value === "single" || value === "hydrating" || value === "none") {
        discoverRef.value.setResumeMode(value satisfies ResumeViewMode);
    }
}

function updateLatency(value: SegmentedControlValue): void {
    if (!discoverRef.value) return;
    if (value === 0 || value === 400) {
        discoverRef.value.latencyMs = value satisfies DiscoverLatencyMs;
    }
}

function triggerSearch(term: string): void {
    discoverRef.value?.applyQuickSearch(term);
}

function handleNavigate(target: DiscoverNavTarget): void {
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
        <NovelsDiscover
            ref="discoverRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
            @navigate="handleNavigate"
        />
    </div>
    <LabFixtureControls>
        <div class="nd-ctrl-row">
            <SegmentedControl
                :model-value="discoverRef?.viewState ?? 'ready'"
                :options="stateOptions"
                size="xs"
                aria-label="页面状态"
                data-lab-ctrl="view-state"
                @update:model-value="updateState"
            />
            <SegmentedControl
                :model-value="discoverRef?.resumeMode ?? 'multi'"
                :options="resumeOptions"
                size="xs"
                aria-label="阅读记录"
                data-lab-ctrl="resume-mode"
                @update:model-value="updateResume"
            />
            <SegmentedControl
                :model-value="discoverRef?.latencyMs ?? 0"
                :options="latencyOptions"
                size="xs"
                aria-label="模拟延迟"
                data-lab-ctrl="latency"
                @update:model-value="updateLatency"
            />
            <Button variant="subtle" size="xs" data-lab-ctrl="search-wugang" @click="triggerSearch('雾港')">
                搜“雾港”
            </Button>
            <Button variant="subtle" size="xs" data-lab-ctrl="search-empty" @click="triggerSearch('不存在的孤岛')">
                搜空结果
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
.nd-ctrl-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
