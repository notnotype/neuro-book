<script setup lang="ts">
/**
 * w00062 t05 小说站作者工作台“写作”视图原型的 Component Lab 台子。
 * 暴露工具栏候选 A/B、保存状态、正文长度预设、专注态、加载骨架、只读态、
 * 方言/批注浮层直达以及重置与最近事件反馈。
 */
import {Badge, Button, SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, ref, useTemplateRef} from "vue";

import {LabFixtureControls, useLabSubject, type LabFixtureProps} from "../../scene-kit";
import type {ContentPreset, DemoOverlayState, SaveState, ToolbarMode} from "./model";
import NovelsStudioEditor from "./NovelsStudioEditor.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsStudioEditor>(() => props.input, []);
const editorRef = useTemplateRef<InstanceType<typeof NovelsStudioEditor>>("editorRef");
const resetKey = ref(0);
const eventText = ref("就绪");

const toolbarOptions: SegmentedControlOption[] = [
    {value: "fixed", label: "候选 A 固定条"},
    {value: "floating", label: "候选 B 浮动/斜杠"},
];

const saveOptions: SegmentedControlOption[] = [
    {value: "saved", label: "已保存"},
    {value: "dirty", label: "未保存"},
    {value: "saving", label: "保存中"},
    {value: "error", label: "失败"},
    {value: "unwritable", label: "写不出"},
    {value: "conflict", label: "冲突"},
];

const presetOptions: SegmentedControlOption[] = [
    {value: "rich", label: "含方言"},
    {value: "empty", label: "空章"},
    {value: "near-limit", label: "84% 上限"},
    {value: "over-limit", label: "超限"},
];

const dialectDemoButtons: ReadonlyArray<{readonly id: DemoOverlayState; readonly label: string}> = [
    {id: "selection", label: "选区条"},
    {id: "slash", label: "斜杠菜单"},
    {id: "comment", label: "批注卡"},
    {id: "callout", label: "提示块态"},
    {id: "bilingual", label: "双语态"},
    {id: "align", label: "对齐态"},
    {id: "ruby", label: "注音态"},
    {id: "link", label: "链接卡"},
];

const summaryBadge = computed(() => {
    const notice = editorRef.value?.lastNotice;
    return notice && notice !== "" ? notice : eventText.value;
});

function handleToolbarMode(value: SegmentedControlValue): void {
    if (value === "fixed" || value === "floating") editorRef.value?.setToolbarMode(value as ToolbarMode);
}

function handleSaveState(value: SegmentedControlValue): void {
    if (typeof value === "string") editorRef.value?.setSaveState(value as SaveState);
}

function handlePreset(value: SegmentedControlValue): void {
    if (typeof value === "string") editorRef.value?.applyContentPreset(value as ContentPreset);
}

function handleReset(): void {
    resetKey.value += 1;
    eventText.value = "已重置";
}
</script>

<template>
    <div class="h-full w-full" data-lab-subject>
        <NovelsStudioEditor
            ref="editorRef"
            :key="`${props.scene}-${resetKey}`"
            v-bind="subject.bindings.value"
            @navigate="eventText = `跳转：${$event}`"
            @save="eventText = $event.force ? '覆盖保存远端' : '保存草稿'"
            @publish="eventText = `发布：${$event.chapterId}`"
        />
    </div>

    <LabFixtureControls>
        <div class="nse-ctrl-row">
            <SegmentedControl
                :model-value="editorRef?.toolbarMode ?? 'fixed'"
                :options="toolbarOptions"
                size="xs"
                aria-label="工具栏候选"
                data-lab-ctrl="toolbar-mode"
                @update:model-value="handleToolbarMode"
            />
            <SegmentedControl
                :model-value="editorRef?.saveState ?? 'saved'"
                :options="saveOptions"
                size="xs"
                aria-label="保存状态"
                data-lab-ctrl="save-state"
                @update:model-value="handleSaveState"
            />
            <SegmentedControl
                :model-value="editorRef?.contentPreset ?? 'rich'"
                :options="presetOptions"
                size="xs"
                aria-label="正文样本"
                data-lab-ctrl="content-preset"
                @update:model-value="handlePreset"
            />
            <Button
                :variant="editorRef?.focusMode ? 'accent' : 'secondary'"
                size="xs"
                data-lab-ctrl="focus"
                @click="editorRef?.setFocusMode(!editorRef.focusMode)"
            >
                专注态
            </Button>
            <Button
                :variant="editorRef?.loading ? 'accent' : 'secondary'"
                size="xs"
                data-lab-ctrl="loading"
                @click="editorRef?.setLoading(!editorRef.loading)"
            >
                加载骨架
            </Button>
            <Button
                :variant="editorRef?.readonly ? 'danger-ghost' : 'secondary'"
                size="xs"
                data-lab-ctrl="readonly"
                @click="editorRef?.setReadonly(!editorRef.readonly)"
            >
                只读
            </Button>
            <div class="nse-ctrl-demos">
                <Button
                    v-for="demo in dialectDemoButtons"
                    :key="demo.id"
                    variant="ghost"
                    size="xs"
                    :data-lab-demo="demo.id"
                    @click="editorRef?.triggerDemoState(demo.id)"
                >
                    {{ demo.label }}
                </Button>
            </div>
            <Button variant="ghost" size="xs" data-lab-ctrl="reset" @click="handleReset">
                重置
            </Button>
            <Badge tone="neutral" variant="outline" size="sm" data-lab-last-event>
                {{ summaryBadge }}
            </Badge>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
.nse-ctrl-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.nse-ctrl-demos {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
}
</style>
