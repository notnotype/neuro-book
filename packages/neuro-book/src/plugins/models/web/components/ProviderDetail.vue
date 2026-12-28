<script setup lang="ts">
import type {ModelRow as ModelRowData, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {Button, IconButton, Input, Tooltip} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {fullTime} from "nbook/shared/short-time";

import {
    activeFilterCount,
    EMPTY_MODEL_FILTERS,
    filterModelRows,
    groupByBrand,
    MODEL_AUTO_OPEN_LIMIT,
    MODEL_FLAT_LIMIT,
    MODEL_RENDER_LIMIT,
    MODEL_SEARCH_THRESHOLD,
    presentBrandsOf,
} from "../model-brands";
import type {ModelBrand, ModelFilters} from "../model-brands";
import type {CheckRun, CheckState} from "../models-store";
import {checkKey} from "../models-store";
import {isProviderKeyReady} from "../provider-status";
import {useModelsText} from "../text";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import ModelRow from "./ModelRow.vue";
import ModelsFilterPopover from "./ModelsFilterPopover.vue";
import ProviderConnection from "./ProviderConnection.vue";
import type {ProviderPatch} from "./ProviderConnection.vue";

/**
 * 一家服务商的右侧详情工作区（同名 .md，docs/specs/models/settings-pages.md 输出 4 到 8、20 到 23）：
 * 顶部是粘性头部（#identity 插槽），下面依次是健康折叠/故障自动展开的连接区、1 排模型工具条、可选的已选筛选芯片条，
 * 以及独立滚动的单行模型表（>12 个时按 6 大粗品牌分组，≤200 默认展开，>200 默认收起，搜索自动平铺）。
 */
const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    rows?: readonly ModelRowData[];
    rowsLoading?: boolean;
    rowsFailure?: string;
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    roleUsage?: ReadonlyMap<string, readonly string[]>;
    disabled?: boolean;
    resetToken?: number;
    checkError?: string;
    sourceError?: string;
    detect?: ApiDetectState;
    checkRun?: CheckRun | null;
    loginLink?: string;
    loginNotice?: string;
    loginBusy?: "login" | "logout" | null;
}>(), {
    rows: () => [],
    rowsLoading: false,
    rowsFailure: "",
    template: null,
    checks: () => new Map(),
    roleUsage: () => new Map(),
    disabled: false,
    resetToken: 0,
    checkError: "",
    sourceError: "",
    detect: () => ({status: "idle"}),
    checkRun: null,
    loginLink: "",
    loginNotice: "",
    loginBusy: null,
});

const emit = defineEmits<{
    (e: "set-key", value: string): void;
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;
    (e: "toggle-model", id: string, enabled: boolean): void;
    (e: "check", id: string): void;
    (e: "check-all"): void;
    (e: "cancel-checks"): void;
    (e: "cancel-check", id: string): void;
    (e: "edit-model", id: string): void;
    (e: "add-model"): void;
    (e: "manage"): void;
    (e: "reload-rows"): void;
    (e: "refresh-source"): void;
    (e: "detect", model?: string): void;
    (e: "cancel-detect"): void;
    (e: "adopt", api: NonNullable<ProviderPatch["api"]>, connection: string): void;
    (e: "remove"): void;
    (e: "login"): void;
    (e: "cancel-login"): void;
    (e: "logout"): void;
}>();

defineSlots<{
    /** 粘性头部（`ProviderHeader`）。 */
    identity?(): unknown;
}>();

const text = useModelsText();
const port = useText();
const connection = ref<InstanceType<typeof ProviderConnection> | null>(null);

async function focusKey(): Promise<void> {
    await connection.value?.focusKey();
}

async function openAdvanced(): Promise<void> {
    await connection.value?.openAdvanced();
}

defineExpose({focusKey, openAdvanced});

const login = computed(() => (props.provider.key.kind === "login" ? props.provider.key : null));
const keyReady = computed(() => isProviderKeyReady(props.provider));

const refreshTooltip = computed(() => {
    if (!keyReady.value) return login.value === null ? text("models.source.needsKey") : text("models.source.needsLogin");
    const state = props.provider.source;
    if (state.refreshing) return text("models.source.refreshing");
    if (state.checkedAt !== null) return text("models.source.ok", {time: fullTime(state.checkedAt, port.locale.value)});
    return text("models.source.refresh");
});

// ---- 搜索、筛选与 6 大粗品牌分组 ----
const search = ref("");
const filters = ref<ModelFilters>({...EMPTY_MODEL_FILTERS});
/** 用户手动折叠/展开过的品牌组（按服务商清空）。 */
const brandOpenOverride = ref(new Map<ModelBrand, boolean>());

watch(() => props.provider.id, () => {
    search.value = "";
    filters.value = {...EMPTY_MODEL_FILTERS};
    brandOpenOverride.value = new Map();
});

const needle = computed(() => search.value.trim().toLowerCase());
const filterCount = computed(() => activeFilterCount(filters.value));
const presentBrands = computed(() => presentBrandsOf(props.rows));
const filtered = computed(() => filterModelRows(props.rows, search.value, filters.value));
const showSearch = computed(() => props.rows.length > MODEL_SEARCH_THRESHOLD);

const brandLabel = (brand: ModelBrand): string => (brand === "other" ? text("models.filter.otherBrand") : brand);

/** 当前是否按 6 大粗品牌分组：模型超过 12 个、未搜索且未启用任何筛选条件（输出 6：搜索或筛选后平铺显示）。 */
const grouped = computed(() => props.rows.length > MODEL_FLAT_LIMIT && needle.value === "" && filterCount.value === 0);
const defaultBrandOpen = computed(() => props.rows.length <= MODEL_AUTO_OPEN_LIMIT);

function isBrandOpen(brand: ModelBrand): boolean {
    return brandOpenOverride.value.get(brand) ?? defaultBrandOpen.value;
}

function toggleBrand(brand: ModelBrand): void {
    brandOpenOverride.value = new Map([...brandOpenOverride.value, [brand, !isBrandOpen(brand)]]);
}

const brandGroups = computed(() => {
    if (!grouped.value) return [];
    return groupByBrand(filtered.value).map((group) => {
        const open = isBrandOpen(group.brand);
        const rows = open ? group.models.slice(0, MODEL_RENDER_LIMIT) : [];
        return {
            ...group,
            open,
            rows,
            hidden: open ? Math.max(0, group.models.length - MODEL_RENDER_LIMIT) : 0,
        };
    });
});

const flatRows = computed(() => (grouped.value ? [] : filtered.value.slice(0, MODEL_RENDER_LIMIT)));
const hiddenCount = computed(() => {
    if (grouped.value) return brandGroups.value.reduce((sum, group) => sum + group.hidden, 0);
    return Math.max(0, filtered.value.length - MODEL_RENDER_LIMIT);
});

const enabledCount = computed(() => props.provider.enabledCount);
const totalCount = computed(() => (props.rows.length > 0 ? props.rows.length : props.provider.modelCount));

// ---- 已选筛选芯片条 ----
interface ActiveChip {
    readonly key: "brand" | "enabled" | "vision" | "reasoning" | "missingCtx";
    readonly label: string;
}
const activeChips = computed<readonly ActiveChip[]>(() => {
    const list: ActiveChip[] = [];
    if (filters.value.brand !== "all") list.push({key: "brand", label: text("models.filter.brandChip", {brand: brandLabel(filters.value.brand)})});
    if (filters.value.enabled) list.push({key: "enabled", label: text("models.filter.enabled")});
    if (filters.value.vision) list.push({key: "vision", label: text("models.filter.vision")});
    if (filters.value.reasoning) list.push({key: "reasoning", label: text("models.filter.reasoning")});
    if (filters.value.missingCtx) list.push({key: "missingCtx", label: text("models.filter.missingCtx")});
    return list;
});

function removeFilterChip(key: ActiveChip["key"]): void {
    if (key === "brand") filters.value = {...filters.value, brand: "all"};
    else filters.value = {...filters.value, [key]: false};
}

function resetFilters(): void {
    search.value = "";
    filters.value = {...EMPTY_MODEL_FILTERS};
}

// ---- 检测全部播报 ----
const checkAnnouncement = ref("");
watch(() => props.checkRun?.total ?? null, (total, before) => {
    if (total !== null && before === null) checkAnnouncement.value = text("models.checkStarted", {total: String(total)});
    else if (total === null && before !== null) checkAnnouncement.value = text("models.checkFinished");
});
const checking = computed(() => props.checkRun !== null || props.rows.some((model) => props.checks.get(checkKey(props.provider.id, model.id))?.status === "running"));
</script>

<template>
    <div class="provider-detail" :data-provider-detail="provider.id">
        <slot name="identity" />

        <div class="provider-detail__body">
            <ProviderConnection
                ref="connection"
                :provider="provider"
                :template="template"
                :checks="checks"
                :disabled="disabled"
                :reset-token="resetToken"
                :source-error="sourceError"
                :detect="detect"
                :login-link="loginLink"
                :login-notice="loginNotice"
                :login-busy="loginBusy"
                @set-key="(value) => emit('set-key', value)"
                @clear-key="emit('clear-key')"
                @update="(patch) => emit('update', patch)"
                @refresh-source="emit('refresh-source')"
                @detect="(model) => emit('detect', model)"
                @cancel-detect="emit('cancel-detect')"
                @adopt="(api, conn) => emit('adopt', api, conn)"
                @login="emit('login')"
                @cancel-login="emit('cancel-login')"
                @logout="emit('logout')"
            />

            <!-- 1 排模型工具条：计数与刷新 + 行内搜索 + 单枚筛选弹层 + 挑模型/手动加/测全部 -->
            <section class="provider-detail__models" :aria-label="text('models.title')">
                <div class="provider-detail__toolbar">
                    <div class="provider-detail__count-box">
                        <h4 class="provider-detail__models-title">{{ text("models.title") }}</h4>
                        <span class="provider-detail__ratio" data-models-ratio>{{ enabledCount }}/{{ totalCount }}</span>
                        <Tooltip :text="refreshTooltip">
                            <span class="provider-detail__refresh-wrap">
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-refresh-cw"
                                    :aria-label="text('models.source.refresh')"
                                    :disabled="disabled || !keyReady"
                                    data-models-refresh
                                    @click="emit('refresh-source')"
                                />
                            </span>
                        </Tooltip>
                    </div>

                    <Input
                        v-if="showSearch"
                        v-model="search"
                        class="provider-detail__search"
                        size="sm"
                        icon-class="i-lucide-search"
                        clearable
                        :placeholder="text('models.search')"
                        :aria-label="text('models.search')"
                        data-models-search
                        @keydown.esc="search !== '' && ($event.stopPropagation(), (search = ''))"
                    />

                    <ModelsFilterPopover
                        :filters="filters"
                        :brands="presentBrands"
                        :show-brands="rows.length > MODEL_FLAT_LIMIT"
                        :follow-source="provider.followSource"
                        :disabled="disabled"
                        @update:filters="(next) => (filters = next)"
                        @update:follow-source="(value) => emit('update', {followSource: value})"
                        @reset="filters = {...EMPTY_MODEL_FILTERS}"
                    />

                    <div class="provider-detail__actions">
                        <span class="sr-only" role="status" data-models-check-announce>{{ checkAnnouncement }}</span>
                        <span v-if="checkRun !== null" class="provider-detail__progress" data-models-check-progress>{{ text("models.checkProgress", {done: String(checkRun.done), total: String(checkRun.total)}) }}</span>
                        <Button size="sm" variant="secondary" :disabled="disabled" data-models-manage @click="emit('manage')">{{ text("models.manage") }}</Button>
                        <Button size="sm" variant="secondary" :disabled="disabled" data-models-add @click="emit('add-model')">{{ text("models.add") }}</Button>
                        <Button v-if="checking" size="sm" variant="secondary" data-models-cancel @click="emit('cancel-checks')">{{ text("models.cancelChecks") }}</Button>
                        <Button v-else size="sm" variant="secondary" :disabled="disabled || enabledCount === 0" data-models-check-all @click="emit('check-all')">{{ text("models.checkAll") }}</Button>
                    </div>
                </div>

                <!-- 仅在有筛选生效时显示已选芯片条，平时 0px 高度 -->
                <div v-if="activeChips.length > 0" class="provider-detail__chips" data-models-active-filters>
                    <span class="provider-detail__chips-label">{{ text("models.filter.active") }}</span>
                    <button
                        v-for="chip in activeChips"
                        :key="chip.key"
                        type="button"
                        class="provider-detail__chip nb-ui-focus-ring"
                        :aria-label="text('models.filter.removeChip', {label: chip.label})"
                        :data-remove-filter="chip.key"
                        @click="removeFilterChip(chip.key)"
                    >
                        <span>{{ chip.label }}</span>
                        <span class="i-lucide-x provider-detail__chip-x" aria-hidden="true" />
                    </button>
                    <Button size="xs" variant="ghost" @click="resetFilters">{{ text("models.filter.reset") }}</Button>
                    <span class="provider-detail__chips-count">{{ text("models.filter.matched", {count: filtered.length}) }}</span>
                </div>

                <p v-if="checkError !== ''" class="provider-detail__notice provider-detail__notice--error" role="alert" data-check-error>{{ checkError }}</p>
                <p v-if="rowsFailure !== ''" class="provider-detail__notice provider-detail__notice--error" role="alert" data-rows-failure>
                    {{ text("models.loadFailed", {reason: rowsFailure}) }}
                    <button type="button" class="provider-detail__link nb-ui-focus-ring" @click="emit('reload-rows')">{{ text("models.retry") }}</button>
                </p>

                <!-- 列表容器：26px 轻量列头 + 独立滚动单行模型表 -->
                <div class="provider-detail__table" data-models-table>
                    <div v-if="rows.length > 0" class="provider-detail__col-head" aria-hidden="true">
                        <span>{{ text("models.columns.enable") }}</span>
                        <span>{{ text("models.columns.model") }}</span>
                        <span class="provider-detail__col-num provider-detail__col-caps">{{ text("models.columns.capabilities") }}</span>
                        <span class="provider-detail__col-num provider-detail__col-window">{{ text("models.columns.window") }}</span>
                        <span class="provider-detail__col-num provider-detail__col-price">{{ text("models.columns.price") }}</span>
                        <span class="provider-detail__col-num">{{ text("models.columns.actions") }}</span>
                    </div>

                    <div class="provider-detail__scroll" data-models-scroll>
                        <p v-if="rowsLoading && rows.length === 0" class="provider-detail__empty">{{ text("models.loading") }}</p>
                        <p v-else-if="rows.length === 0 && rowsFailure === ''" class="provider-detail__empty">{{ login === null ? text("models.empty") : text("models.emptyLogin") }}</p>
                        <div v-else-if="filtered.length === 0" class="provider-detail__empty">
                            <span>{{ text("models.noMatch") }}</span>
                            <Button v-if="needle !== '' || filterCount > 0" size="xs" variant="ghost" @click="resetFilters">{{ text("models.filter.reset") }}</Button>
                        </div>

                        <template v-else-if="grouped">
                            <section v-for="group in brandGroups" :key="group.brand" class="provider-detail__series" :data-model-brand-group="group.brand">
                                <button
                                    type="button"
                                    class="provider-detail__series-title nb-ui-focus-ring-inset"
                                    :aria-expanded="group.open"
                                    @click="toggleBrand(group.brand)"
                                >
                                    <span :class="group.open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="provider-detail__series-arrow" aria-hidden="true" />
                                    <span>{{ brandLabel(group.brand) }}</span>
                                    <span class="provider-detail__series-count">{{ group.enabledCount }}/{{ group.models.length }}</span>
                                </button>
                                <ul v-if="group.open" class="provider-detail__list">
                                    <ModelRow
                                        v-for="model in group.rows"
                                        :key="`${provider.id}/${model.id}`"
                                        :model="model"
                                        :check="checks.get(checkKey(provider.id, model.id))"
                                        :roles="roleUsage.get(model.id) ?? []"
                                        :included-in-plan="login !== null"
                                        :is-login="login !== null"
                                        :disabled="disabled"
                                        @toggle="(enabled) => emit('toggle-model', model.id, enabled)"
                                        @check="emit('check', model.id)"
                                        @cancel="emit('cancel-check', model.id)"
                                        @edit="emit('edit-model', model.id)"
                                        @replace-key="focusKey"
                                    />
                                </ul>
                            </section>
                        </template>

                        <ul v-else class="provider-detail__list">
                            <ModelRow
                                v-for="model in flatRows"
                                :key="`${provider.id}/${model.id}`"
                                :model="model"
                                :check="checks.get(checkKey(provider.id, model.id))"
                                :roles="roleUsage.get(model.id) ?? []"
                                :included-in-plan="login !== null"
                                :is-login="login !== null"
                                :disabled="disabled"
                                @toggle="(enabled) => emit('toggle-model', model.id, enabled)"
                                @check="emit('check', model.id)"
                                @cancel="emit('cancel-check', model.id)"
                                @edit="emit('edit-model', model.id)"
                                @replace-key="focusKey"
                            />
                        </ul>

                        <p v-if="hiddenCount > 0" class="provider-detail__more" data-models-more>{{ text("models.more", {count: hiddenCount}) }}</p>
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>

<style scoped>
.provider-detail {
    display: flex;
    height: 100%;
    min-height: 0;
    min-width: 0;
    flex-direction: column;
    overflow: hidden;
}

.provider-detail__body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-5);
    padding-top: var(--space-4);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
    container-type: inline-size;
}

/* 健康折叠时模型区填满剩余视口、仅内部列表滚动；连接区展开变高（如协议检测/高级项）时保底高度，由外层 body 平滑滚动，避免工具条被压扁或遮挡。 */
.provider-detail__models {
    display: flex;
    min-height: min(300px, 100%);
    flex: 1 0 300px;
    flex-direction: column;
    gap: var(--space-4);
    overflow: hidden;
}

.provider-detail__toolbar {
    display: flex;
    min-height: 30px;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4) var(--space-3);
}

.provider-detail__count-box {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    user-select: none;
}

.provider-detail__models-title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.provider-detail__ratio {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.provider-detail__refresh-wrap {
    display: inline-flex;
}

.provider-detail__search {
    min-width: 140px;
    max-width: 240px;
    flex: 1 1 160px;
}

.provider-detail__actions {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
}

.provider-detail__progress {
    margin-right: var(--space-1);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.provider-detail__chips {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.provider-detail__chips-label {
    user-select: none;
}

.provider-detail__chip {
    display: inline-flex;
    height: 22px;
    align-items: center;
    gap: var(--space-1);
    padding: 0 6px 0 8px;
    border: 0;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--accent-text);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.provider-detail__chip:hover {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.provider-detail__chip-x {
    width: 12px;
    height: 12px;
}

.provider-detail__chips-count {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
}

.provider-detail__notice {
    margin: 0;
    flex: none;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    user-select: text;
}

.provider-detail__notice--error {
    color: var(--status-danger);
}

.provider-detail__link {
    padding: 0;
    border: 0;
    background: none;
    font-size: var(--text-xs);
    color: var(--accent-text);
    cursor: pointer;
}

.provider-detail__table {
    --model-cols: 36px minmax(0, 1fr) 44px 54px 88px 56px;

    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    overflow: hidden;
    border-top: var(--border-w) solid var(--divider);
    container-type: inline-size;
}

.provider-detail__col-head {
    display: grid;
    height: 26px;
    flex: none;
    grid-template-columns: var(--model-cols);
    align-items: center;
    gap: var(--space-3);
    padding-inline: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
    user-select: none;
}

.provider-detail__col-num {
    text-align: right;
}

.provider-detail__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding-bottom: var(--space-4);
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

.provider-detail__series {
    min-width: 0;
}

.provider-detail__series-title {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    width: 100%;
    height: 28px;
    align-items: center;
    gap: var(--space-2);
    padding-inline: var(--space-2);
    border: 0;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
    background: var(--settings-window-surface, var(--bg-sidebar));
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    text-align: left;
    cursor: pointer;
    user-select: none;
    transition: color var(--motion-fast) var(--ease-layout);
}

.provider-detail__series-title:hover {
    color: var(--text-main);
}

.provider-detail__series-arrow {
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    flex: none;
}

.provider-detail__series-count {
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.provider-detail__list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.provider-detail__empty {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-8) var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-align: center;
}

.provider-detail__more {
    margin: 0;
    padding: var(--space-3) var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

/* 与 ModelRow 同步收窄列轨道，保证 1100 / 720 / 390 宽下零截断、零横向溢出。 */
@container (max-width: 580px) {
    .provider-detail__table {
        --model-cols: 36px minmax(0, 1fr) 40px 50px 56px;
    }

    .provider-detail__col-price {
        display: none;
    }
}

@container (max-width: 400px) {
    .provider-detail__table {
        --model-cols: 36px minmax(0, 1fr) 56px;
    }

    .provider-detail__col-caps,
    .provider-detail__col-window {
        display: none;
    }
}
</style>
