<script setup lang="ts">
/**
 * 伏笔脉络轴的一行工具（docs/specs/plot/author-ui.md 输出 11）：左边看法（按卷、按人物、按物件）与卷（两卷以上才出），右边需留心
 * （有久没提的才出）、搜索与“+ 新建伏笔”。受控：值都由宿主给，改了发 `update:*`。页面把它放进 canon 的页头里，和标题、“在看”
 * 合成一块，不另起一条顶栏。
 */
import {computed, shallowRef} from "vue";

import {Button, Input, SegmentedControl, Select} from "@notnotype/nb-ui/components";

import type {TimelineLens, TimelineVolume} from "../foreshadow-timeline";
import {useContainerWidth} from "../page-shell";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    lens: TimelineLens;
    attention: boolean;
    query: string;
    /** 只看第几卷；null 是全书。 */
    volume: number | null;
    volumes: readonly TimelineVolume[];
    /** 章数（全书范围的文字用）。 */
    total: number;
    /** 久没提的条数；0 时不出“需留心”。 */
    attentionCount: number;
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
}>(), {
    blockedReason: "",
});

const emit = defineEmits<{
    (event: "update:lens", value: TimelineLens): void;
    (event: "update:attention", value: boolean): void;
    (event: "update:query", value: string): void;
    (event: "update:volume", value: number | null): void;
    (event: "create"): void;
}>();

const text = usePlotText();
/**
 * 工具条窄到放不下三段视角（IDE 布局里侧栏与活动条挤剩的编辑区）时分段改为换行，标签不截断；
 * 平时不换行，保留滑动的指示块（换行模式没有它，见 nb-ui SegmentedControl.md）。
 */
const root = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(root);
const wrapLens = computed(() => Number.isFinite(width.value) && width.value < 320);
const lensOptions = computed(() => (["volume", "person", "object"] as const).map((value) => ({value, label: text(`timeline.lens.${value}`)})));
const volumeOptions = computed(() => [
    {value: "all", label: text("timeline.range.all", {from: 1, to: Math.max(1, props.total)})},
    ...props.volumes.map((volume, at) => ({value: String(at), label: text("timeline.range.volume", {title: volume.title, from: volume.from, to: volume.to})})),
]);
</script>

<template>
    <!-- 窄于 480px（按工具条自己的宽度，不按窗口）时右半边占满一行，搜索框另起一行铺满，占位文字不被截断。 -->
    <div ref="root" class="@container" role="toolbar" :aria-label="text('editorPages.ledger.title')" data-fs-toolbar>
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
                <SegmentedControl size="sm" :wrap="wrapLens" :aria-label="text('timeline.lens.label')" :options="lensOptions" :model-value="lens" data-fs-lens @update:model-value="(value) => emit('update:lens', value as TimelineLens)" />
                <Select
                    v-if="volumes.length >= 2"
                    size="sm"
                    width="13rem"
                    :aria-label="text('timeline.range.label')"
                    :options="volumeOptions"
                    :model-value="volume === null ? 'all' : String(volume)"
                    data-fs-volume
                    @update:model-value="(value: string) => emit('update:volume', value === 'all' ? null : Number(value))"
                />
            </div>
            <div class="flex min-w-0 grow flex-wrap items-center justify-end gap-2 @max-[480px]:w-full">
                <button
                    v-if="attentionCount > 0"
                    type="button"
                    class="fs-attention nb-ui-focus-ring-offset"
                    :aria-pressed="attention"
                    :title="text('timeline.attentionHint')"
                    data-fs-attention
                    @click="emit('update:attention', !attention)"
                >
                    <span class="fs-attention-dot" aria-hidden="true" />
                    <span>{{ text("timeline.attention") }}</span>
                    <span class="fs-attention-count tabular-nums">{{ attentionCount }}</span>
                </button>
                <Input
                    class="w-40 max-w-52 grow @max-[480px]:order-last @max-[480px]:w-full @max-[480px]:max-w-none @max-[480px]:basis-full"
                    size="sm"
                    icon-class="i-lucide-search"
                    clearable
                    :placeholder="text('timeline.search')"
                    :aria-label="text('timeline.search')"
                    :model-value="query"
                    data-fs-search
                    @update:model-value="(value: string) => emit('update:query', value)"
                />
                <Button class="@max-[480px]:ml-auto" size="sm" variant="primary" :disabled="blockedReason !== ''" :title="blockedReason || undefined" data-ledger-create @click="emit('create')">
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    <span>{{ text("ledger.create") }}</span>
                </Button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.fs-attention {
    display: inline-flex;
    height: var(--control-h-sm);
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.fs-attention:hover,
.fs-attention[aria-pressed="true"] {
    border-color: var(--status-warning-border);
    background: var(--status-warning-bg);
    color: var(--status-warning);
}
.fs-attention-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
}
.fs-attention-count {
    display: inline-flex;
    min-width: 18px;
    height: 18px;
    align-items: center;
    justify-content: center;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font-weight: var(--weight-strong);
}
.fs-attention[aria-pressed="true"] .fs-attention-count {
    background: var(--status-warning);
    color: var(--text-inverse);
}
</style>
