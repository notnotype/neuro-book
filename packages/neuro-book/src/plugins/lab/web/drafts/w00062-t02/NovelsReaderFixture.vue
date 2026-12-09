<script setup lang="ts">
/**
 * w00062 t02 第 2 轮小说站阅读器原型的 Component Lab 台子。
 * 将 NovelsReaderApp 铺满画布，并在 Lab 控制区提供听书态（预留/演示）、
 * 调研报告中标“推断”的手势与热区预设切换、读者身份、章节边界、评论开关、
 * 超高块分页样本与不支持内容源等演示开关。
 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef, watch} from "vue";

import {LabFixtureControls, useLabSubject, type LabFixtureProps} from "../../scene-kit";
import NovelsReaderApp from "./NovelsReaderApp.vue";
import type {ReaderRole} from "./model";
import type {QuoteStyle} from "./reader/NovelsReaderBlockHtml.vue";
import {GESTURE_ZONE_PRESETS, type GestureZonePresetId, type ListenBarMode} from "./reader/reader-core";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsReaderApp>(() => props.input, []);
const appRef = useTemplateRef<InstanceType<typeof NovelsReaderApp>>("appRef");
const resetKey = ref(0);

const quoteStyleOptions: SegmentedControlOption[] = [
    {value: "a", label: "引用 A · 版刻"},
    {value: "b", label: "引用 B · 夹页"},
];

const listenOptions: SegmentedControlOption[] = [
    {value: "reserved", label: "听书: 预留"},
    {value: "demo", label: "听书: 演示"},
];

const zoneOptions: SegmentedControlOption[] = (Object.keys(GESTURE_ZONE_PRESETS) as GestureZonePresetId[]).map((id) => ({
    value: id,
    label: GESTURE_ZONE_PRESETS[id].label,
}));

const roleOptions: SegmentedControlOption[] = [
    {value: "user", label: "已登录"},
    {value: "guest", label: "游客"},
];

const commentsOptions: SegmentedControlOption[] = [
    {value: "on", label: "评论开"},
    {value: "off", label: "评论关"},
];

const chapterBoundaryOptions = computed<SegmentedControlOption[]>(() => [
    {value: appRef.value?.firstChapterId ?? "ch-01", label: "首章"},
    {value: "ch-38", label: "第 38 章"},
    {value: appRef.value?.lastChapterId ?? "ch-60", label: "末章"},
    {value: "ch-quote-showcase", label: "引文展章"},
]);

const sourceOptions: SegmentedControlOption[] = [
    {value: "normal", label: "方言章"},
    {value: "oversized", label: "含超高块"},
    {value: "unsupported", label: "不支持源"},
];

const activeSourceMode = computed(() => {
    if (appRef.value?.unsupportedSource) return "unsupported";
    if (appRef.value?.oversizedBlock) return "oversized";
    return "normal";
});

function updateQuoteStyle(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    if (v === "a" || v === "b") {
        appRef.value.quoteStyle = v satisfies QuoteStyle;
    }
}

function updateListen(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    if (v === "reserved" || v === "demo") {
        appRef.value.listenMode = v satisfies ListenBarMode;
    }
}

function updateZone(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    if (v === "balanced" || v === "wide-center" || v === "one-hand-right") {
        appRef.value.zonePreset = v satisfies GestureZonePresetId;
    }
}

function updateRole(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    if (v === "user" || v === "guest") {
        appRef.value.role = v satisfies ReaderRole;
    }
}

function updateComments(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    appRef.value.commentsDisabled = v === "off";
}

function updateChapter(v: SegmentedControlValue): void {
    if (!appRef.value || typeof v !== "string") return;
    appRef.value.navigateToChapter(v);
}

function updateSource(v: SegmentedControlValue): void {
    if (!appRef.value) return;
    appRef.value.unsupportedSource = v === "unsupported";
    appRef.value.oversizedBlock = v === "oversized";
}

function toggleSwipe(): void {
    if (!appRef.value) return;
    appRef.value.swipeEnabled = !appRef.value.swipeEnabled;
}

function toggleScrollTap(): void {
    if (!appRef.value) return;
    appRef.value.tapToToggleInScroll = !appRef.value.tapToToggleInScroll;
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
        <NovelsReaderApp
            ref="appRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
        />
    </div>
    <LabFixtureControls>
        <div class="nr2-ctrl-row">
            <SegmentedControl
                :model-value="appRef?.quoteStyle ?? 'a'"
                :options="quoteStyleOptions"
                size="xs"
                aria-label="引用与标注样式"
                data-lab-ctrl="quote-style"
                @update:model-value="updateQuoteStyle"
            />
            <SegmentedControl
                :model-value="appRef?.listenMode ?? 'reserved'"
                :options="listenOptions"
                size="xs"
                aria-label="听书入口状态"
                data-lab-ctrl="listen"
                @update:model-value="updateListen"
            />
            <SegmentedControl
                :model-value="appRef?.zonePreset ?? 'balanced'"
                :options="zoneOptions"
                size="xs"
                aria-label="分页点击热区比例"
                data-lab-ctrl="zone-preset"
                @update:model-value="updateZone"
            />
            <Button
                variant="subtle"
                size="sm"
                :aria-pressed="appRef?.swipeEnabled ?? true"
                data-lab-ctrl="swipe-toggle"
                @click="toggleSwipe"
            >
                {{ (appRef?.swipeEnabled ?? true) ? "横滑: 开" : "横滑: 关" }}
            </Button>
            <Button
                variant="subtle"
                size="sm"
                :aria-pressed="appRef?.tapToToggleInScroll ?? true"
                data-lab-ctrl="scroll-tap-toggle"
                @click="toggleScrollTap"
            >
                {{ (appRef?.tapToToggleInScroll ?? true) ? "滚动轻点: 开" : "滚动轻点: 关" }}
            </Button>
            <SegmentedControl
                :model-value="appRef?.role ?? 'user'"
                :options="roleOptions"
                size="xs"
                aria-label="读者身份"
                data-lab-ctrl="role"
                @update:model-value="updateRole"
            />
            <SegmentedControl
                :model-value="appRef?.commentsDisabled ? 'off' : 'on'"
                :options="commentsOptions"
                size="xs"
                aria-label="评论开关"
                data-lab-ctrl="comments"
                @update:model-value="updateComments"
            />
            <SegmentedControl
                :model-value="appRef?.chapterId ?? 'ch-38'"
                :options="chapterBoundaryOptions"
                size="xs"
                aria-label="章节边界"
                data-lab-ctrl="chapter"
                @update:model-value="updateChapter"
            />
            <SegmentedControl
                :model-value="activeSourceMode"
                :options="sourceOptions"
                size="xs"
                aria-label="内容源形态"
                data-lab-ctrl="source"
                @update:model-value="updateSource"
            />
            <Button variant="ghost" size="sm" data-lab-ctrl="reset" @click="resetKey += 1">重置</Button>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.nr2-ctrl-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
