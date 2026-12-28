<script setup lang="ts">
import type {ModelRow, SnapshotProvider} from "@notnotype/nb-models/contract";
import {IconButton, Input, Tooltip} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {CheckState} from "../models-store";
import {checkKey} from "../models-store";
import {tokensText, useModelsText} from "../text";
import CapabilityIcons from "./CapabilityIcons.vue";
import ProviderIcon from "./ProviderIcon.vue";

/**
 * “全部模型”（docs/specs/models/settings-pages.md 输出 11）：每家服务商一节，默认收起、收起的不渲染；展开才读这家的行，每行可打开
 * 编辑对话框。每节至多画 200 行；搜索时读全部服务商的行，命中的节展开，一共至多画 200 行。
 */
const props = withDefaults(defineProps<{
    providers: readonly SnapshotProvider[];
    /** 各家已读到的模型行（`ModelsStore.rowsOf`），按服务商 id；没读到的没有键。 */
    rows?: Readonly<Record<string, readonly ModelRow[]>>;
    /** 正在读行的服务商 id。 */
    loading?: ReadonlySet<string>;
    /** 读行失败的服务商 id → 原因。 */
    failures?: Readonly<Record<string, string>>;
    checks?: ReadonlyMap<string, CheckState>;
    layout?: "a" | "b";
    disabled?: boolean;
}>(), {rows: () => ({}), loading: () => new Set(), failures: () => ({}), checks: () => new Map(), layout: "b", disabled: false});

const emit = defineEmits<{
    (e: "edit", provider: string, model: string): void;
    /** 要这家的行（展开、搜索时）；父组件读完行经 `rows` 交回。 */
    (e: "load", provider: string): void;
}>();

const LIMIT = 200;
const text = useModelsText();
const query = ref("");
const needle = computed(() => query.value.trim().toLowerCase());
const expanded = ref(new Set<string>());
function toggle(id: string): void {
    const next = new Set(expanded.value);
    if (!next.delete(id)) {
        next.add(id);
        emit("load", id);
    }
    expanded.value = next;
}
// 开始搜索：读全部服务商的行。
watch(needle, (value, previous) => {
    if (value !== "" && previous === "") for (const provider of props.providers) emit("load", provider.id);
});

const totalEnabled = computed(() => props.providers.reduce((sum, provider) => sum + provider.enabledCount, 0));

/** 不搜索时每节各自封顶（展开一家几百个的不挤掉别家）；搜索时所有命中一共封顶。 */
const sections = computed(() => {
    const searching = needle.value !== "";
    let budget = LIMIT;
    return props.providers.map((provider) => {
        const enabled = (props.rows[provider.id] ?? []).filter((row) => row.enabled);
        const matched = searching ? enabled.filter((row) => row.name.toLowerCase().includes(needle.value) || row.id.toLowerCase().includes(needle.value)) : enabled;
        const open = searching ? matched.length > 0 : expanded.value.has(provider.id);
        const rows = open ? matched.slice(0, searching ? Math.max(0, budget) : LIMIT) : [];
        if (searching) budget -= rows.length;
        const state = props.failures[provider.id] !== undefined ? "failed" : props.loading.has(provider.id) && enabled.length === 0 ? "loading" : "ready";
        return {provider, open, rows, hidden: open ? matched.length - rows.length : 0, state};
    }).filter((section) => !searching || section.open);
});
/** 搜索时还有服务商的行没读到：先写“读取中”，不急着说没有匹配。 */
const searchPending = computed(() => needle.value !== "" && props.providers.some((provider) => props.loading.has(provider.id)));
const hiddenTotal = computed(() => sections.value.reduce((sum, section) => sum + section.hidden, 0));
const nothing = computed(() => props.providers.every((provider) => provider.enabledCount === 0));
</script>

<template>
    <div class="all-models" :class="`all-models--${layout}`" data-all-models>
        <header class="all-models__head">
            <h3 class="all-models__heading">{{ text("list.all") }}</h3>
            <span class="all-models__total">{{ totalEnabled }}</span>
            <Input
                v-if="!nothing"
                v-model="query"
                class="all-models__search"
                size="sm"
                icon-class="i-lucide-search"
                clearable
                :placeholder="text('models.search')"
                :aria-label="text('models.search')"
                data-all-models-search
                @keydown.esc="query !== '' && ($event.stopPropagation(), (query = ''))"
            />
        </header>
        <p v-if="nothing" class="all-models__empty">{{ text("all.empty") }}</p>
        <div v-else class="all-models__scroll">
            <section v-for="section in sections" :key="section.provider.id" class="all-models__section" :data-all-models-provider="section.provider.id">
                <button type="button" class="all-models__title nb-ui-focus-ring" :aria-expanded="section.open" :disabled="needle !== ''" @click="toggle(section.provider.id)">
                    <span :class="section.open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                    <ProviderIcon :icon="section.provider.icon" :template="section.provider.template" :name="section.provider.name" :size="16" />
                    <span class="all-models__provider-name">{{ section.provider.name }}</span>
                    <span class="all-models__muted">{{ text("all.collapsed", {count: section.provider.enabledCount}) }}</span>
                </button>
                <p v-if="section.open && section.state === 'loading'" class="all-models__muted all-models__note" data-all-models-loading>{{ text("models.loading") }}</p>
                <p v-else-if="section.open && section.state === 'failed'" class="all-models__muted all-models__failed all-models__note" role="alert" data-all-models-failure>{{ text("models.loadFailed", {reason: failures[section.provider.id] ?? ""}) }}</p>
                <table v-if="section.open && section.rows.length > 0" class="all-models__table">
                    <thead>
                        <tr>
                            <th scope="col">{{ text("all.model") }}</th>
                            <th scope="col"><span class="sr-only">{{ text("all.capabilities") }}</span></th>
                            <th scope="col"><span class="sr-only">{{ text("edit.contextWindow") }}</span></th>
                            <th scope="col"><span class="sr-only">{{ text("check.ok") }}</span></th>
                            <th scope="col"><span class="sr-only">{{ text("models.editTip") }}</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="row in section.rows" :key="row.id" :data-all-models-row="`${section.provider.id}/${row.id}`">
                            <td class="all-models__name">{{ row.name }}</td>
                            <td><CapabilityIcons :vision="row.vision" :reasoning="row.reasoning" :efforts="row.efforts" /></td>
                            <td class="all-models__muted all-models__num">{{ row.contextWindow === null ? "" : tokensText(row.contextWindow) }}</td>
                            <td>
                                <template v-for="check in [checks.get(checkKey(section.provider.id, row.id))]" :key="row.id">
                                    <span v-if="check?.status === 'done' && check.result.ok" class="i-lucide-circle-check all-models__ok" role="img" :aria-label="text('check.ok')" />
                                    <span v-else-if="check?.status === 'done'" class="i-lucide-circle-alert all-models__failed" role="img" :aria-label="text('check.failed')" />
                                    <span v-else-if="check?.status === 'unknown'" class="i-lucide-circle-help all-models__unknown" role="img" :aria-label="text('check.unknown')" />
                                </template>
                            </td>
                            <td class="all-models__num">
                                <Tooltip :text="text('models.editTip')">
                                    <IconButton size="xs" icon-class="i-lucide-settings-2" :aria-label="text('models.edit', {name: row.name})" :disabled="disabled" @click="emit('edit', section.provider.id, row.id)" />
                                </Tooltip>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </section>
            <p v-if="needle !== '' && sections.length === 0" class="all-models__muted all-models__note" data-all-models-none>{{ text(searchPending ? "models.loading" : "models.noMatch") }}</p>
            <p v-if="hiddenTotal > 0" class="all-models__muted all-models__note" data-all-models-more>{{ text("models.more", {count: hiddenTotal}) }}</p>
        </div>
    </div>
</template>

<style scoped>
.all-models {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    gap: 10px;
}

.all-models--a {
    margin: 1px;
    padding: 12px 16px 0;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.all-models__head {
    display: flex;
    min-height: 34px;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.all-models--a .all-models__head {
    padding-bottom: 10px;
    border-bottom: var(--border-w) solid var(--divider);
}

.all-models__heading {
    margin: 0;
    font-size: 15px;
    font-weight: var(--weight-strong);
    line-height: 22px;
    color: var(--text-main);
    user-select: none;
}

.all-models__total {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.all-models__search {
    width: 240px;
    max-width: 100%;
    margin-left: auto;
}

.all-models__scroll {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
    padding: 6px 8px 12px;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

.all-models--b .all-models__scroll {
    margin: 1px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.all-models__empty,
.all-models__muted {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.all-models__note {
    padding: var(--space-2) var(--space-2);
}

.all-models__title {
    display: flex;
    width: 100%;
    min-height: 32px;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.all-models__title:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.all-models__provider-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.all-models__table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
}

.all-models__table thead {
    display: none;
}

.all-models__table td {
    padding: 6px 10px;
    border: 0;
    text-align: left;
    vertical-align: middle;
}

.all-models__table tbody tr:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.all-models__name {
    min-width: 0;
    overflow-wrap: anywhere;
}

.all-models__num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.all-models__ok {
    color: var(--status-success);
}

.all-models__failed {
    color: var(--status-danger);
}

.all-models__unknown {
    color: var(--text-muted);
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}
</style>
