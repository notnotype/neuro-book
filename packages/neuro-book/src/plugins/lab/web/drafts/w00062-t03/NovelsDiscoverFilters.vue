<script setup lang="ts">
/**
 * 发现页统一“筛选”入口。
 * 桌面（> 720px）走非模态 `Popover` 锚定在按钮右下方，窄屏（<= 720px）走底部 `Drawer`。
 * 两者共用三组 `SegmentedControl`（排序、连载状态、创作标注），展开/收起不推动下方书目列表。
 */
import {Badge, Button, Drawer, Popover, SegmentedControl, Separator, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import {
    ALL_FILTER_VALUE,
    FILTER_AI_OPTIONS,
    FILTER_SERIAL_OPTIONS,
    FILTER_SORT_OPTIONS,
    type AiDisclosure,
    type DiscoverSort,
    type SerialStatus,
} from "./model";

const props = withDefaults(
    defineProps<{
        readonly sort: DiscoverSort;
        readonly serialStatus: SerialStatus | null;
        readonly aiDisclosure: AiDisclosure | null;
        readonly activeCount: number;
        readonly total: number;
        readonly open: boolean;
        readonly compact?: boolean;
    }>(),
    {
        compact: false,
    },
);

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "update:sort", value: DiscoverSort): void;
    (event: "update:serialStatus", value: SerialStatus | null): void;
    (event: "update:aiDisclosure", value: AiDisclosure | null): void;
    (event: "reset"): void;
}>();

const resetHintId = useId();
const canReset = computed(() => props.activeCount > 0);
const triggerVariant = computed(() => (props.activeCount > 0 || props.open ? "secondary" : "subtle"));

const sortOptions: SegmentedControlOption[] = FILTER_SORT_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `filter-sort-${item.value}`,
}));

const serialOptions: SegmentedControlOption[] = FILTER_SERIAL_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `filter-serial-${item.value}`,
}));

const aiOptions: SegmentedControlOption[] = FILTER_AI_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `filter-ai-${item.value}`,
}));

function handleSortChange(value: SegmentedControlValue): void {
    if (value === "updated" || value === "newest" || value === "words") {
        emit("update:sort", value);
    }
}

function handleSerialChange(value: SegmentedControlValue): void {
    if (value === ALL_FILTER_VALUE) emit("update:serialStatus", null);
    else if (value === "ongoing" || value === "completed" || value === "hiatus" || value === "dropped") {
        emit("update:serialStatus", value);
    }
}

function handleAiChange(value: SegmentedControlValue): void {
    if (value === ALL_FILTER_VALUE) emit("update:aiDisclosure", null);
    else if (value === "human" || value === "ai_assisted" || value === "ai_generated") {
        emit("update:aiDisclosure", value);
    }
}
</script>

<template>
    <Drawer
        v-if="props.compact"
        :open="props.open"
        direction="bottom"
        title="筛选与排序"
        handle
        @update:open="emit('update:open', $event)"
    >
        <template #trigger>
            <Button
                :variant="triggerVariant"
                size="sm"
                icon-class="i-lucide-sliders-horizontal"
                class="nd-filter-trigger"
                :aria-expanded="props.open"
                data-discover-action="toggle-filters"
            >
                <span>筛选</span>
                <Badge
                    v-if="props.activeCount > 0"
                    size="sm"
                    tone="accent"
                    variant="soft"
                    data-discover-filter-count
                >
                    {{ props.activeCount }}
                </Badge>
                <span
                    class="i-lucide-chevron-down nd-filter-trigger__chevron"
                    :class="{'is-open': props.open}"
                    aria-hidden="true"
                />
            </Button>
        </template>

        <div class="nd-filter-fields nd-filter-fields--drawer select-none" data-discover-filter-panel="drawer">
            <div class="nd-filter-group">
                <span class="nd-filter-group__label">排序</span>
                <SegmentedControl
                    :model-value="props.sort"
                    :options="sortOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="排序"
                    @update:model-value="handleSortChange"
                />
            </div>

            <div class="nd-filter-group">
                <span class="nd-filter-group__label">连载状态</span>
                <SegmentedControl
                    :model-value="props.serialStatus ?? ALL_FILTER_VALUE"
                    :options="serialOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="连载状态"
                    @update:model-value="handleSerialChange"
                />
            </div>

            <div class="nd-filter-group">
                <span class="nd-filter-group__label">创作标注</span>
                <SegmentedControl
                    :model-value="props.aiDisclosure ?? ALL_FILTER_VALUE"
                    :options="aiOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="创作标注"
                    @update:model-value="handleAiChange"
                />
            </div>
        </div>

        <template #footer>
            <div class="nd-filter-drawer-foot">
                <span :id="resetHintId" class="sr-only">当前为默认筛选</span>
                <Button
                    variant="secondary"
                    size="md"
                    class="nd-filter-drawer-foot__btn"
                    :disabled="!canReset"
                    :aria-describedby="!canReset ? resetHintId : undefined"
                    data-discover-action="reset-panel-filters"
                    @click="emit('reset')"
                >
                    重置
                </Button>
                <Button
                    variant="primary"
                    size="md"
                    class="nd-filter-drawer-foot__btn tabular-nums"
                    data-discover-action="close-filters"
                    @click="emit('update:open', false)"
                >
                    查看 {{ props.total }} 部
                </Button>
            </div>
        </template>
    </Drawer>

    <Popover
        v-else
        :open="props.open"
        side="bottom"
        align="end"
        :side-offset="8"
        label="筛选与排序"
        content-class="nd-filter-popover"
        @update:open="emit('update:open', $event)"
    >
        <template #trigger>
            <Button
                :variant="triggerVariant"
                size="sm"
                icon-class="i-lucide-sliders-horizontal"
                class="nd-filter-trigger"
                :aria-expanded="props.open"
                data-discover-action="toggle-filters"
            >
                <span>筛选</span>
                <Badge
                    v-if="props.activeCount > 0"
                    size="sm"
                    tone="accent"
                    variant="soft"
                    data-discover-filter-count
                >
                    {{ props.activeCount }}
                </Badge>
                <span
                    class="i-lucide-chevron-down nd-filter-trigger__chevron"
                    :class="{'is-open': props.open}"
                    aria-hidden="true"
                />
            </Button>
        </template>

        <div class="nd-filter-panel select-none" data-discover-filter-panel="popover">
            <div class="nd-filter-fields">
                <div class="nd-filter-group">
                    <span class="nd-filter-group__label">排序</span>
                    <SegmentedControl
                        :model-value="props.sort"
                        :options="sortOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        aria-label="排序"
                        @update:model-value="handleSortChange"
                    />
                </div>

                <div class="nd-filter-group">
                    <span class="nd-filter-group__label">连载状态</span>
                    <SegmentedControl
                        :model-value="props.serialStatus ?? ALL_FILTER_VALUE"
                        :options="serialOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        aria-label="连载状态"
                        @update:model-value="handleSerialChange"
                    />
                </div>

                <div class="nd-filter-group">
                    <span class="nd-filter-group__label">创作标注</span>
                    <SegmentedControl
                        :model-value="props.aiDisclosure ?? ALL_FILTER_VALUE"
                        :options="aiOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        aria-label="创作标注"
                        @update:model-value="handleAiChange"
                    />
                </div>
            </div>

            <Separator />

            <div class="nd-filter-foot">
                <span :id="resetHintId" class="sr-only">当前为默认筛选</span>
                <Tooltip text="当前为默认筛选" side="top" :disabled="canReset">
                    <span class="nd-filter-reset-wrap">
                        <Button
                            variant="ghost"
                            size="xs"
                            :disabled="!canReset"
                            :aria-describedby="!canReset ? resetHintId : undefined"
                            data-discover-action="reset-panel-filters"
                            @click="emit('reset')"
                        >
                            重置
                        </Button>
                    </span>
                </Tooltip>
            </div>
        </div>
    </Popover>
</template>

<style scoped>
.nd-filter-trigger {
    gap: var(--space-3);
}

.nd-filter-trigger__chevron {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transform: rotate(0deg);
    transition: transform var(--motion-move) var(--ease-layout);
}

.nd-filter-trigger__chevron.is-open {
    transform: rotate(180deg);
}

.nd-filter-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 312px;
    max-width: 100%;
    padding: var(--space-2);
}

.nd-filter-fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.nd-filter-fields--drawer {
    padding-bottom: var(--space-4);
}

.nd-filter-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nd-filter-group__label {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 16px;
}

.nd-filter-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.nd-filter-reset-wrap {
    display: inline-flex;
}

.nd-filter-drawer-foot {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-4);
    width: 100%;
}

.nd-filter-drawer-foot__btn {
    width: 100%;
}

@media (prefers-reduced-motion: reduce) {
    .nd-filter-trigger__chevron {
        transition: none;
    }
}
</style>
