<script setup lang="ts">
/**
 * 插件页第 2 轮原型右栏“市场”视图：对应 `ProvidersPage` 的 `AllModelsView` 位置。
 *
 * - 顶部大标题 `市场`，下方“市场源”与“浏览”两节，沿用发丝线分隔、无外框卡片写法；
 * - 市场源支持添加（带第三方常驻警告与框内错误态）、刷新、移除（确认框）与官方源停用/启用；
 * - 浏览支持搜索、多可用源时才出现的范围筛选、等高结果行与原地淡入空态，“安装”走统一确认框。
 */
import {Badge, Button, ModalDialog, EmptyState, Field, InfoTip, Input, Select} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {compareVersions, formatContributes} from "./model";
import type {MarketSearchResult, MarketSource} from "./model";

const props = defineProps<{
    markets: readonly MarketSource[];
    results: readonly MarketSearchResult[];
    totalCatalogCount: number;
    searchQuery: string;
    marketScope: string;
    refreshingKeys: readonly string[];
    stagingMarketPluginId: string | null;
    globalBusy: boolean;
    onAddMarket: (url: string) => Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}>;
}>();

const emit = defineEmits<{
    (event: "update:searchQuery", value: string): void;
    (event: "update:marketScope", value: string): void;
    (event: "refresh-market", key: string): void;
    (event: "toggle-official", enabled: boolean): void;
    (event: "remove-market", key: string): void;
    (event: "install-plugin", item: MarketSearchResult): void;
}>();

const addOpen = ref(false);
const addUrl = ref("");
const addError = ref("");
const adding = ref(false);
const addInputRef = ref<HTMLElement | {readonly $el?: HTMLElement} | null>(null);

const removeOpen = ref(false);
const removeTarget = ref<MarketSource | null>(null);

const scopeOptions = computed<SelectOption[]>(() => {
    const enabled = props.markets.filter((item) => item.enabled && item.state !== "unavailable");
    return [
        {label: "全部市场", value: "all"},
        ...enabled.map((item) => ({label: item.displayName, value: item.key})),
    ];
});

watch(scopeOptions, (options) => {
    if (!options.some((opt) => opt.value === props.marketScope)) {
        emit("update:marketScope", "all");
    }
});

const enabledAvailableCount = computed(
    () => props.markets.filter((item) => item.enabled && item.state !== "unavailable").length,
);

type MarketStateView = {
    readonly text: string;
    readonly title: string;
    readonly tone: "muted" | "secondary" | "success" | "warning" | "danger";
};

function marketStateView(market: MarketSource): MarketStateView {
    if (market.state === "unavailable") {
        return {
            text: market.enabled ? "尚未开放" : "已停用（尚未开放）",
            title: market.enabled ? "官方市场尚未开放，上线后自动可用" : "官方市场已停用；最后一份缓存里的封禁照常生效",
            tone: "muted",
        };
    }
    if (!market.enabled) {
        return {text: "已停用", title: "已停用；最后一份缓存里的封禁照常生效", tone: "muted"};
    }
    if (market.state === "fresh") {
        if (market.justRefreshed) return {text: "刚刚更新", title: "刚刚刷新成功", tone: "success"};
        return {text: `更新于 ${market.fetchedAt ?? "未知"}`, title: `上次更新于 ${market.fetchedAt ?? "未知"}`, tone: "secondary"};
    }
    if (market.state === "stale") {
        const reason = market.errorReason ? `${market.errorReason}，` : "";
        return {
            text: `刷新失败 · 用${market.fetchedAt ?? "旧"}副本`,
            title: `刷新失败：${reason}当前使用 ${market.fetchedAt ?? "之前"} 的副本`,
            tone: "warning",
        };
    }
    return {
        text: "刷新失败",
        title: market.errorReason ? `刷新失败：${market.errorReason}` : "从未刷新成功过",
        tone: "danger",
    };
}

function refreshDisabledReason(market: MarketSource): string | undefined {
    if (market.state === "unavailable") return "官方市场尚未开放，暂不可刷新";
    if (!market.enabled) return "市场已停用，启用后可刷新";
    return undefined;
}

type ResultAction =
    | {readonly kind: "install"}
    | {readonly kind: "update"}
    | {readonly kind: "pending"; readonly label: string}
    | {readonly kind: "installed"}
    | {readonly kind: "incompatible"};

function resolveAction(item: MarketSearchResult): ResultAction {
    if (item.latest === null) return {kind: "incompatible"};
    if (item.installed !== null) {
        if (item.installed.pendingInstall) return {kind: "pending", label: "重启后安装"};
        if (item.installed.pendingUpgrade && compareVersions(item.installed.pendingUpgrade, item.latest) >= 0) {
            return {kind: "pending", label: `重启后升级到 ${item.installed.pendingUpgrade}`};
        }
        if (compareVersions(item.latest, item.installed.version) > 0) return {kind: "update"};
        return {kind: "installed"};
    }
    return {kind: "install"};
}

const renderedResults = computed(() => props.results.map((item) => ({item, action: resolveAction(item)})));

function openAddDialog(): void {
    addError.value = "";
    addUrl.value = "";
    addOpen.value = true;
}

async function submitAddMarket(): Promise<void> {
    if (adding.value) return;
    addError.value = "";
    adding.value = true;
    const result = await props.onAddMarket(addUrl.value);
    adding.value = false;
    if (result.ok) {
        addOpen.value = false;
        addUrl.value = "";
        return;
    }
    addError.value = result.reason;
    await nextTick();
    const root = addInputRef.value instanceof HTMLElement ? addInputRef.value : addInputRef.value?.$el;
    const input = root instanceof HTMLInputElement ? root : root?.querySelector("input");
    input?.focus();
}

function openRemoveDialog(market: MarketSource): void {
    removeTarget.value = market;
    removeOpen.value = true;
}

function confirmRemove(): void {
    if (!removeTarget.value) return;
    emit("remove-market", removeTarget.value.key);
    removeOpen.value = false;
}

function clearSearch(): void {
    emit("update:searchQuery", "");
    emit("update:marketScope", "all");
}
</script>

<template>
    <div class="market-view" data-plugin-markets>
        <header class="market-view__head">
            <h3 class="market-view__heading">市场</h3>
            <span class="market-view__summary">
                {{ enabledAvailableCount }} 个可用市场 · {{ totalCatalogCount }} 个插件
            </span>
        </header>

        <section class="market-section" aria-labelledby="r2-markets-heading">
            <div class="market-section__head">
                <h4 id="r2-markets-heading" class="market-section__title">市场源</h4>
                <span class="market-section__count">{{ markets.length }}</span>
                <div class="market-section__side">
                    <Button
                        size="sm"
                        variant="secondary"
                        icon-class="i-lucide-plus"
                        :disabled="globalBusy"
                        data-plugin-market-add
                        @click="openAddDialog"
                    >
                        添加市场…
                    </Button>
                </div>
            </div>

            <ul class="market-list">
                <li
                    v-for="market in markets"
                    :key="market.key"
                    class="market-source-row"
                    :data-plugin-market-row="market.key"
                >
                    <div class="market-source-row__meta">
                        <div class="market-source-row__line1">
                            <span class="market-source-row__name">{{ market.displayName }}</span>
                            <Badge size="sm" :variant="market.official ? 'soft' : 'outline'" tone="neutral">
                                {{ market.official ? "官方" : "第三方" }}
                            </Badge>
                            <span class="market-source-row__count">
                                {{ market.state === "unavailable" ? "—" : `${market.pluginCount} 个插件` }}
                            </span>
                        </div>
                        <p class="market-source-row__url select-text" :title="market.url">{{ market.url }}</p>
                    </div>

                    <div
                        class="market-source-row__state"
                        :class="`market-state--${marketStateView(market).tone}`"
                        :title="marketStateView(market).title"
                        :data-plugin-market-state="market.state"
                    >
                        <span class="market-source-row__state-text">{{ marketStateView(market).text }}</span>
                        <InfoTip
                            v-if="market.problems.length > 0"
                            :text="market.problems.join('；')"
                            label="查看索引跳过问题"
                        />
                    </div>

                    <div class="market-source-row__actions">
                        <span class="market-action-wrap" :title="refreshDisabledReason(market)">
                            <Button
                                size="sm"
                                variant="secondary"
                                class="market-action-btn"
                                :loading="refreshingKeys.includes(market.key)"
                                :disabled="globalBusy || market.state === 'unavailable' || !market.enabled"
                                :aria-label="`刷新 ${market.displayName}`"
                                data-plugin-market-refresh
                                @click="emit('refresh-market', market.key)"
                            >
                                刷新
                            </Button>
                        </span>
                        <Button
                            v-if="market.official"
                            size="sm"
                            variant="ghost"
                            class="market-action-btn"
                            :disabled="globalBusy"
                            data-plugin-market-toggle-official
                            @click="emit('toggle-official', !market.enabled)"
                        >
                            {{ market.enabled ? "停用" : "启用" }}
                        </Button>
                        <Button
                            v-else
                            size="sm"
                            variant="ghost"
                            class="market-action-btn market-action-btn--danger"
                            :disabled="globalBusy"
                            :aria-label="`移除 ${market.displayName}`"
                            data-plugin-market-remove
                            @click="openRemoveDialog(market)"
                        >
                            移除
                        </Button>
                    </div>
                </li>
            </ul>
        </section>

        <section class="market-section" aria-labelledby="r2-browse-heading">
            <div class="market-section__head">
                <h4 id="r2-browse-heading" class="market-section__title">浏览</h4>
                <span class="market-section__count" role="status">共 {{ results.length }} 个插件</span>
            </div>

            <div class="market-search-bar">
                <Input
                    class="market-search-bar__input"
                    size="sm"
                    type="search"
                    clearable
                    icon-class="i-lucide-search"
                    placeholder="按名称、id、关键词或说明搜索"
                    aria-label="搜索市场插件"
                    :model-value="searchQuery"
                    data-plugin-market-search
                    @update:model-value="(val) => emit('update:searchQuery', val)"
                />
                <div v-if="scopeOptions.length > 2" class="market-search-bar__scope">
                    <Select
                        size="sm"
                        aria-label="筛选市场范围"
                        :model-value="marketScope"
                        :options="scopeOptions"
                        data-plugin-market-scope
                        @update:model-value="(val) => emit('update:marketScope', val)"
                    />
                </div>
            </div>

            <div class="market-results-box">
                <Transition name="nb-ui-switch" mode="out-in">
                    <ul v-if="results.length > 0" key="list" class="market-list">
                        <li
                            v-for="{item, action} in renderedResults"
                            :key="`${item.market}:${item.id}`"
                            class="market-result-row"
                            :data-plugin-market-result="item.id"
                        >
                            <div class="market-result-row__meta">
                                <div class="market-result-row__line1">
                                    <span class="market-result-row__name">{{ item.displayName ?? item.id }}</span>
                                    <span class="market-result-row__id select-text">{{ item.id }}</span>
                                    <span class="market-result-row__version">{{ item.latest ?? item.newestIncompatible ?? "" }}</span>
                                    <span class="market-result-row__market">{{ item.marketName }}</span>
                                </div>
                                <p class="market-result-row__desc select-text" :title="item.description">{{ item.description }}</p>
                                <p class="market-result-row__sub" :title="`${item.publisher} · ${formatContributes(item.contributes)}`">
                                    <span>发布者 {{ item.publisher }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span v-if="item.latest !== null">{{ formatContributes(item.contributes) }}</span>
                                    <span v-else class="market-result-row__incompat-note">
                                        {{ item.newestIncompatible }} 要求 NeuroBook {{ item.incompatibleRange ?? "更高版本" }}
                                    </span>
                                </p>
                            </div>

                            <div class="market-result-row__action">
                                <Button
                                    v-if="action.kind === 'install'"
                                    size="sm"
                                    variant="secondary"
                                    class="market-install-btn"
                                    :loading="stagingMarketPluginId === `${item.market}:${item.id}`"
                                    :disabled="globalBusy"
                                    data-plugin-market-install
                                    @click="emit('install-plugin', item)"
                                >
                                    {{ stagingMarketPluginId === `${item.market}:${item.id}` ? "获取中…" : "安装" }}
                                </Button>
                                <Button
                                    v-else-if="action.kind === 'update'"
                                    size="sm"
                                    variant="secondary"
                                    class="market-install-btn"
                                    :loading="stagingMarketPluginId === `${item.market}:${item.id}`"
                                    :disabled="globalBusy"
                                    data-plugin-market-install
                                    @click="emit('install-plugin', item)"
                                >
                                    {{ stagingMarketPluginId === `${item.market}:${item.id}` ? "获取中…" : `更新到 ${item.latest}` }}
                                </Button>
                                <Badge
                                    v-else-if="action.kind === 'pending'"
                                    size="sm"
                                    variant="soft"
                                    tone="warning"
                                >
                                    {{ action.label }}
                                </Badge>
                                <Button
                                    v-else-if="action.kind === 'installed'"
                                    size="sm"
                                    variant="ghost"
                                    disabled
                                    title="已安装当前最新兼容版本"
                                >
                                    已安装
                                </Button>
                                <span v-else class="market-result-row__incompat">需新版应用</span>
                            </div>
                        </li>
                    </ul>

                    <div v-else-if="enabledAvailableCount === 0" key="no-markets" class="market-empty">
                        <EmptyState
                            icon-class="i-lucide-store"
                            title="没有可用的市场源"
                            description="官方市场尚未开放，添加一个第三方市场即可浏览插件。"
                        >
                            <template #action>
                                <Button size="sm" variant="secondary" @click="openAddDialog">添加市场…</Button>
                            </template>
                        </EmptyState>
                    </div>

                    <div v-else key="empty-search" class="market-empty">
                        <EmptyState
                            icon-class="i-lucide-search-x"
                            title="没有匹配的插件"
                            :description="`没有找到与“${searchQuery.trim()}”相符的条目。`"
                        >
                            <template #action>
                                <Button size="sm" variant="secondary" @click="clearSearch">清除搜索</Button>
                            </template>
                        </EmptyState>
                    </div>
                </Transition>
            </div>
        </section>

        <!-- 模态：添加第三方市场需在写入前确认安全警告，并在框内等待远程索引校验结果。 -->
        <ModalDialog :dirty="false"
            :open="addOpen"
            size="md"
            title="添加第三方市场"
            :busy="adding"
            :close-on-overlay="false"
            @update:open="(val) => { if (!adding) addOpen = val; }"
        >
            <form id="r2-add-market-form" class="add-market-form" @submit.prevent="submitAddMarket">
                <p class="add-market-warning" data-plugin-market-warning>
                    <span class="i-lucide-triangle-alert add-market-warning__icon" aria-hidden="true" />
                    <span>第三方市场里的插件没有经过 NeuroBook 审核，插件能访问你的全部作品和这台电脑。只添加你信任的市场。</span>
                </p>

                <Field label="市场索引地址" required :error="addError">
                    <Input
                        ref="addInputRef"
                        v-model="addUrl"
                        autofocus
                        placeholder="https://example.com/nbook-marketplace.json 或 shufang/plugins"
                        spellcheck="false"
                        :disabled="adding"
                        data-plugin-market-url
                        @update:model-value="() => { if (addError) addError = ''; }"
                    />
                </Field>
            </form>

            <template #status>
                <span v-if="adding">正在获取并校验市场索引…</span>
            </template>

            <template #footer="{cancel}">
                <Button variant="secondary" :disabled="adding" @click="cancel">取消</Button>
                <Button
                    type="submit"
                    form="r2-add-market-form"
                    variant="primary"
                    class="add-market-submit"
                    :loading="adding"
                    :disabled="addUrl.trim() === ''"
                    data-plugin-market-submit
                >
                    {{ adding ? "正在获取…" : "添加市场" }}
                </Button>
            </template>
        </ModalDialog>

        <!-- 模态：移除第三方市场会清除缓存与封禁记录，属于不可逆操作。 -->
        <ModalDialog :dirty="false"
            :open="removeOpen"
            size="sm"
            title="移除市场"
            @update:open="(val) => { removeOpen = val; }"
        >
            <p class="remove-market-body">
                移除「{{ removeTarget?.displayName }}」？从它装的插件保留，但不再检查更新；这个市场的封禁不再生效。
            </p>
            <template #footer="{cancel}">
                <Button class="flex-1" variant="secondary" @click="cancel">取消</Button>
                <Button class="flex-1" variant="danger" data-plugin-market-remove-confirm @click="confirmRemove">移除市场</Button>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.market-view {
    display: flex;
    max-width: 720px;
    flex-direction: column;
    gap: var(--space-5);
    user-select: none;
}

.market-view__head {
    display: flex;
    min-height: 40px;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3);
}

.market-view__heading {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.market-view__summary {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-section {
    display: flex;
    flex-direction: column;
}

.market-section__head {
    display: flex;
    min-height: var(--control-h-sm);
    align-items: center;
    gap: var(--space-2);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.market-section__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.market-section__count {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-section__side {
    margin-left: auto;
}

.market-list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 市场源行：等高两行，状态列与操作列定宽对齐。 */
.market-source-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 184px 116px;
    align-items: center;
    gap: var(--space-3);
    min-height: 58px;
    padding-block: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.market-source-row__meta {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.market-source-row__line1 {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
    height: 20px;
}

.market-source-row__name {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-source-row__count {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-source-row__url {
    height: 18px;
    margin: 0;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-source-row__state {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1);
    font-size: var(--text-xs);
    text-align: right;
}

.market-source-row__state-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-state--muted {
    color: var(--text-muted);
}

.market-state--secondary {
    color: var(--text-secondary);
}

.market-state--success {
    color: color-mix(in srgb, var(--status-success) 75%, var(--text-main));
}

.market-state--warning {
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.market-state--danger {
    color: var(--status-danger);
}

.market-source-row__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1);
}

.market-action-wrap {
    display: inline-flex;
}

.market-action-btn {
    min-width: 52px;
}

.market-action-btn--danger {
    color: var(--status-danger);
}

.market-search-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-top: var(--space-3);
}

.market-search-bar__input {
    min-width: 0;
    flex: 1 1 0;
}

.market-search-bar__scope {
    width: 148px;
    flex-shrink: 0;
}

.market-results-box {
    min-height: 240px;
    padding-top: var(--space-2);
}

/* 浏览结果行：固定三行结构等高，行尾操作列定宽对齐。 */
.market-result-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 116px;
    align-items: center;
    gap: var(--space-3);
    min-height: 76px;
    padding-block: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.market-result-row__meta {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.market-result-row__line1 {
    display: flex;
    min-width: 0;
    height: 20px;
    align-items: baseline;
    gap: var(--space-2);
}

.market-result-row__name {
    flex-shrink: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.market-result-row__id {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-result-row__version {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.market-result-row__market {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.market-result-row__desc {
    height: 20px;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-result-row__sub {
    display: flex;
    min-width: 0;
    height: 18px;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    white-space: nowrap;
}

.market-result-row__sub > span:last-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-result-row__incompat-note {
    color: var(--text-secondary);
}

.market-result-row__action {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.market-install-btn {
    min-width: 68px;
}

.market-result-row__incompat {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.market-empty {
    display: flex;
    min-height: 220px;
    align-items: center;
    justify-content: center;
}

.add-market-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.add-market-warning {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.add-market-warning__icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    margin-top: calc((1lh - 15px) / 2);
}

.add-market-submit {
    min-width: 96px;
}

.remove-market-body {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

@container (max-width: 560px) {
    .market-source-row {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: var(--space-2);
    }

    .market-source-row__meta {
        grid-column: 1 / -1;
    }

    .market-source-row__state {
        justify-content: flex-start;
        text-align: left;
    }

    .market-search-bar {
        flex-direction: column;
        align-items: stretch;
    }

    .market-search-bar__scope {
        width: 100%;
    }

    .market-result-row {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-2);
    }

    .market-result-row__action {
        justify-content: flex-start;
    }
}
</style>
