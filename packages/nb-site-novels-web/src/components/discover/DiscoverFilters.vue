<script setup lang="ts">
import {Badge, Button, ChoiceGroup, Drawer, Popover, Select, Separator, Tooltip} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, ChoiceGroupValue, SelectOption} from "@notnotype/nb-ui/components";
import {AI_DISCLOSURES, SERIAL_STATUSES, type AiDisclosure, type SerialStatus} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref} from "vue";

import {useNovelsText} from "../../text";
import {ALL_FILTER_VALUE, DISCOVER_SORTS, isAiDisclosure, isDiscoverSort, isSerialStatus, SORT_TEXT_KEY, type DiscoverSort} from "./model";

const props = defineProps<{
    readonly sort: DiscoverSort;
    /** null 是“全部”。 */
    readonly serialStatus: SerialStatus | null;
    readonly aiDisclosure: AiDisclosure | null;
    /** 收在面板里的三项里偏离默认的个数，显示在入口按钮上。 */
    readonly activeCount: number;
    /** 当前匹配的作品总数，手机抽屉底部的按钮上写。 */
    readonly total: number;
    /** 窄屏：用底部抽屉，否则用锚在按钮上的浮层。 */
    readonly compact: boolean;
}>();

const emit = defineEmits<{
    (event: "update:sort", value: DiscoverSort): void;
    (event: "update:serialStatus", value: SerialStatus | null): void;
    (event: "update:aiDisclosure", value: AiDisclosure | null): void;
    (event: "reset"): void;
}>();

const t = useNovelsText();
const open = ref(false);

const sortOptions = computed<SelectOption[]>(() =>
    DISCOVER_SORTS.map((sort) => ({value: sort, label: t(SORT_TEXT_KEY[sort])})),
);
/** 窄屏抽屉里五项等宽并排，“暂停更新”放不下会被截成“暂停…”，选块里用短名；摘要行的条件芯片仍写全名。 */
const serialOptions = computed<ChoiceGroupOption[]>(() => [
    {value: ALL_FILTER_VALUE, label: t("library.filterAll"), testId: `discover-serial-${ALL_FILTER_VALUE}`},
    ...SERIAL_STATUSES.map((status) => ({value: status, label: status === "hiatus" ? t("library.filterHiatus") : t(`serialStatus.${status}` as const), testId: `discover-serial-${status}`})),
]);
const aiOptions = computed<ChoiceGroupOption[]>(() => [
    {value: ALL_FILTER_VALUE, label: t("library.filterAll"), testId: `discover-ai-${ALL_FILTER_VALUE}`},
    ...AI_DISCLOSURES.map((ai) => ({value: ai, label: t(`aiDisclosure.${ai}` as const), testId: `discover-ai-${ai}`})),
]);

const canReset = computed(() => props.activeCount > 0);

function onSort(value: string): void {
    if (isDiscoverSort(value)) emit("update:sort", value);
}

function onSerial(value: ChoiceGroupValue): void {
    if (value === ALL_FILTER_VALUE) emit("update:serialStatus", null);
    else if (isSerialStatus(value)) emit("update:serialStatus", value);
}

function onAi(value: ChoiceGroupValue): void {
    if (value === ALL_FILTER_VALUE) emit("update:aiDisclosure", null);
    else if (isAiDisclosure(value)) emit("update:aiDisclosure", value);
}

/** 抽屉与浮层只是同一份内容的两个容器，各自要的属性不同。 */
const shell = computed(() =>
    props.compact
        ? {is: Drawer, props: {direction: "bottom" as const, title: t("library.filterTitle"), handle: true}}
        : {is: Popover, props: {side: "bottom" as const, align: "end" as const, sideOffset: 8, label: t("library.filterTitle")}},
);
</script>

<template>
    <component :is="shell.is" v-bind="shell.props" :open="open" @update:open="open = $event">
        <template #trigger>
            <Button
                :variant="activeCount > 0 || open ? 'secondary' : 'subtle'"
                size="sm"
                icon-class="i-lucide-sliders-horizontal"
                class="dc-filter__trigger"
                data-discover-filter-trigger
            >
                <span>{{ t("library.filterButton") }}</span>
                <Badge v-if="activeCount > 0" size="sm" tone="accent" variant="soft" data-discover-filter-count>{{ activeCount }}</Badge>
                <span class="i-lucide-chevron-down dc-filter__chevron" :class="{'is-open': open}" aria-hidden="true" />
            </Button>
        </template>

        <div class="dc-filter__panel" :class="{'dc-filter__panel--sheet': compact}" data-discover-filter-panel>
            <div class="dc-filter__fields">
                <div class="dc-filter__group">
                    <span class="dc-filter__label">{{ t("library.filterSort") }}</span>
                    <Select :model-value="sort" :options="sortOptions" size="sm" :aria-label="t('library.filterSort')" data-discover-sort @update:model-value="onSort" />
                </div>
                <div class="dc-filter__group">
                    <span class="dc-filter__label">{{ t("library.filterSerial") }}</span>
                    <ChoiceGroup :model-value="serialStatus ?? ALL_FILTER_VALUE" :options="serialOptions" size="sm" full-width item-class="px-2" :aria-label="t('library.filterSerial')" @update:model-value="onSerial" />
                </div>
                <div class="dc-filter__group">
                    <span class="dc-filter__label">{{ t("library.filterAi") }}</span>
                    <ChoiceGroup :model-value="aiDisclosure ?? ALL_FILTER_VALUE" :options="aiOptions" size="sm" full-width item-class="px-2" :aria-label="t('library.filterAi')" @update:model-value="onAi" />
                </div>
            </div>

            <template v-if="!compact">
                <Separator />
                <div class="dc-filter__foot">
                    <Tooltip :text="t('library.filterIsDefault')" side="top" :disabled="canReset">
                        <span class="dc-filter__reset-wrap">
                            <Button variant="ghost" size="xs" :disabled="!canReset" data-discover-filter-reset @click="emit('reset')">{{ t("library.filterReset") }}</Button>
                        </span>
                    </Tooltip>
                </div>
            </template>
        </div>

        <template v-if="compact" #footer>
            <div class="dc-filter__sheet-foot">
                <Button variant="secondary" size="md" :disabled="!canReset" data-discover-filter-reset @click="emit('reset')">{{ t("library.filterReset") }}</Button>
                <Button variant="primary" size="md" data-discover-filter-done @click="open = false">{{ t("library.filterShow", {total}) }}</Button>
            </div>
        </template>
    </component>
</template>

<style scoped>
.dc-filter__trigger {
    gap: var(--space-3);
}

.dc-filter__chevron {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.dc-filter__chevron.is-open {
    transform: rotate(180deg);
}

/* 浮层的宽度够五项“连载状态”各放下三个字：选块等宽排开，桌面与 390 抽屉皆利落对齐。 */
.dc-filter__panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 392px;
    max-width: 100%;
    padding: var(--space-2);
    user-select: none;
}

.dc-filter__fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

/* 抽屉里占满面板宽度，底部的按钮条在抽屉自己的页脚里。 */
.dc-filter__panel--sheet {
    width: auto;
    padding: 0 0 var(--space-4);
}

.dc-filter__group {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.dc-filter__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 16px;
}

.dc-filter__foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.dc-filter__reset-wrap {
    display: inline-flex;
}

.dc-filter__sheet-foot {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-4);
    width: 100%;
    font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
    .dc-filter__chevron {
        transition: none;
    }
}
</style>
