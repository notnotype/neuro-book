<script setup lang="ts">
import {Button, InfoTip, Popover, Switch} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {activeFilterCount} from "../model-brands";
import type {ModelBrand, ModelFilters} from "../model-brands";
import {useModelsText} from "../text";

/**
 * 模型工具条的“筛选”弹层（同名 .md，docs/specs/models/settings-pages.md 输出 6）：
 * 收纳粗品牌单选、状态/能力多选与“新出的模型自动加入”开关，把工具条压回 1 排。
 */
const props = withDefaults(defineProps<{
    filters: ModelFilters;
    brands: readonly ModelBrand[];
    showBrands: boolean;
    followSource: boolean;
    disabled?: boolean;
}>(), {disabled: false});

const emit = defineEmits<{
    (e: "update:filters", value: ModelFilters): void;
    (e: "update:follow-source", value: boolean): void;
    (e: "reset"): void;
}>();

const text = useModelsText();
const open = ref(false);
const count = computed(() => activeFilterCount(props.filters));

const brandLabel = (brand: "all" | ModelBrand): string => (brand === "all" ? text("models.filter.allBrands") : brand === "other" ? text("models.filter.otherBrand") : brand);

function selectBrand(brand: "all" | ModelBrand): void {
    emit("update:filters", {...props.filters, brand});
}

type FlagKey = "enabled" | "vision" | "reasoning" | "missingCtx";
const FLAGS: readonly {readonly key: FlagKey; readonly labelKey: "models.filter.enabled" | "models.filter.vision" | "models.filter.reasoning" | "models.filter.missingCtx"}[] = [
    {key: "enabled", labelKey: "models.filter.enabled"},
    {key: "vision", labelKey: "models.filter.vision"},
    {key: "reasoning", labelKey: "models.filter.reasoning"},
    {key: "missingCtx", labelKey: "models.filter.missingCtx"},
];

function toggleFlag(key: FlagKey): void {
    emit("update:filters", {...props.filters, [key]: !props.filters[key]});
}
</script>

<template>
    <Popover v-model:open="open" side="bottom" align="start">
        <template #trigger>
            <Button
                size="sm"
                :variant="count > 0 ? 'accent' : 'secondary'"
                icon-class="i-lucide-list-filter"
                data-models-filter
            >
                {{ text("models.filter.button") }}<span v-if="count > 0" class="models-filter__count">{{ count }}</span>
            </Button>
        </template>
        <div class="models-filter__panel" data-models-filter-panel>
            <div v-if="showBrands && brands.length > 1" class="models-filter__section">
                <p class="models-filter__title">{{ text("models.filter.brands") }}</p>
                <div class="models-filter__pills">
                    <button
                        v-for="brand in (['all', ...brands] as const)"
                        :key="brand"
                        type="button"
                        class="models-filter__pill nb-ui-focus-ring"
                        :class="{'models-filter__pill--active': filters.brand === brand}"
                        :aria-pressed="filters.brand === brand"
                        :data-filter-brand="brand"
                        @click="selectBrand(brand)"
                    >{{ brandLabel(brand) }}</button>
                </div>
            </div>

            <div class="models-filter__section">
                <p class="models-filter__title">{{ text("models.filter.flags") }}</p>
                <div class="models-filter__pills">
                    <button
                        v-for="flag in FLAGS"
                        :key="flag.key"
                        type="button"
                        class="models-filter__pill nb-ui-focus-ring"
                        :class="{'models-filter__pill--active': filters[flag.key]}"
                        :aria-pressed="filters[flag.key]"
                        :data-filter-flag="flag.key"
                        @click="toggleFlag(flag.key)"
                    >{{ text(flag.labelKey) }}</button>
                </div>
            </div>

            <div class="models-filter__follow">
                <span class="models-filter__follow-label">{{ text("models.follow.label") }}<InfoTip :text="text('models.follow.hint')" data-follow-hint /></span>
                <Switch
                    size="sm"
                    :model-value="followSource"
                    :disabled="disabled"
                    :aria-label="text('models.follow.label')"
                    data-follow-source
                    @update:model-value="(value: boolean) => emit('update:follow-source', value)"
                />
            </div>

            <div class="models-filter__foot">
                <Button size="sm" variant="ghost" :disabled="count === 0" data-filter-reset @click="emit('reset')">{{ text("models.filter.reset") }}</Button>
                <Button size="sm" variant="primary" @click="open = false">{{ text("models.filter.done") }}</Button>
            </div>
        </div>
    </Popover>
</template>

<style scoped>
.models-filter__count {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.models-filter__panel {
    display: flex;
    width: 308px;
    max-width: 100%;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-1);
}

.models-filter__section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.models-filter__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-muted);
    user-select: none;
}

.models-filter__pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
}

.models-filter__pill {
    display: inline-flex;
    height: 26px;
    align-items: center;
    padding: 0 var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-tag);
    background: var(--panel-surface);
    font: inherit;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.models-filter__pill:hover {
    border-color: color-mix(in srgb, var(--text-main) 24%, transparent);
    color: var(--text-main);
}

.models-filter__pill--active {
    border-color: color-mix(in srgb, var(--accent-main) 45%, transparent);
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.models-filter__follow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding-top: var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    color: var(--text-main);
}

.models-filter__follow-label {
    display: inline-flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 2px;
}

.models-filter__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: var(--border-w) solid var(--divider);
}
</style>
