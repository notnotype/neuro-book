<script setup lang="ts">
/**
 * 插件页“市场”页签（w00038 t04 切片 5 第 1 轮原型内部零件）：
 * - 市场源一节：等高行 + 同列对齐状态与操作；官方源支持停用/启用，第三方源支持刷新与移除确认；
 * - 添加市场对话框：常驻第三方警告，取索引失败时原位写进 ModalDialog 页脚状态行、对话框不关；
 * - 浏览一节：搜索框 + 市场范围选择 + 等高结果列表，空态原地淡入不塌缩高度。
 */
import {Badge, Button, ModalDialog, EmptyState, Field, InfoTip, Input, Select} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {compareVersions, formatContributes} from "./model";
import type {MarketSearchResult, MarketSource} from "./model";

const props = withDefaults(defineProps<{
    markets: readonly MarketSource[];
    results: readonly MarketSearchResult[];
    searchQuery: string;
    marketScope: string;
    refreshingKeys: readonly string[];
    stagingMarketPluginId: string | null;
    globalBusy: boolean;
    initialAddOpen?: boolean;
    initialAddUrl?: string;
    initialAddError?: string;
    onAddMarket: (url: string) => Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}>;
}>(), {
    initialAddOpen: false,
    initialAddUrl: "",
    initialAddError: "",
});

const emit = defineEmits<{
    (event: "update:searchQuery", value: string): void;
    (event: "update:marketScope", value: string): void;
    (event: "refresh-market", key: string): void;
    (event: "toggle-official", enabled: boolean): void;
    (event: "remove-market", key: string): void;
    (event: "install-plugin", item: MarketSearchResult): void;
}>();

const addOpen = ref(props.initialAddOpen);
const addUrl = ref(props.initialAddUrl);
const addError = ref(props.initialAddError);
const adding = ref(false);
const addInputRef = ref<HTMLElement | {readonly $el?: HTMLElement} | null>(null);

const removeOpen = ref(false);
const removeTarget = ref<MarketSource | null>(null);

const scopeOptions = computed<SelectOption[]>(() => {
    const enabled = props.markets.filter((m) => m.enabled && m.state !== "unavailable");
    return [
        {label: "全部市场", value: "all"},
        ...enabled.map((m) => ({label: m.displayName, value: m.key})),
    ];
});

// 当前选中的市场被移除或停用时自动回落到“全部市场”。
watch(scopeOptions, (options) => {
    if (!options.some((opt) => opt.value === props.marketScope)) {
        emit("update:marketScope", "all");
    }
});

const enabledAvailableCount = computed(() => props.markets.filter((m) => m.enabled && m.state !== "unavailable").length);

function marketStateView(market: MarketSource): {readonly text: string; readonly title: string; readonly tone: "muted" | "secondary" | "success" | "warning" | "danger"} {
    if (market.state === "unavailable") {
        return {
            text: market.enabled ? "官方市场尚未开放" : "已停用（尚未开放）",
            title: market.enabled ? "官方站上线后自动可用" : "官方市场已停用；最后一份缓存里的封禁照常生效",
            tone: "muted",
        };
    }
    if (!market.enabled) {
        return {text: "已停用", title: "已停用；最后一份缓存里的封禁照常生效", tone: "muted"};
    }
    if (market.state === "fresh") {
        if (market.justRefreshed) return {text: "刚刚更新", title: "刚刚更新成功", tone: "success"};
        return {text: `上次更新于 ${market.fetchedAt ?? "未知"}`, title: `上次更新于 ${market.fetchedAt ?? "未知"}`, tone: "secondary"};
    }
    if (market.state === "stale") {
        const reason = market.errorReason ? `${market.errorReason}，` : "";
        return {
            text: `刷新失败，用${market.fetchedAt ?? "旧"}副本`,
            title: `刷新失败：${reason}用的是 ${market.fetchedAt ?? "之前"} 的副本`,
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

type ResultAction =
    | {readonly kind: "install"}
    | {readonly kind: "update"; readonly version: string}
    | {readonly kind: "installed"; readonly label: string}
    | {readonly kind: "pending"; readonly label: string}
    | {readonly kind: "incompatible"};

function actionOf(item: MarketSearchResult): ResultAction {
    if (item.latest === null) return {kind: "incompatible"};
    if (item.installed) {
        if (item.installed.pendingInstall) return {kind: "pending", label: "重启后安装"};
        if (item.installed.pendingUpgrade && compareVersions(item.installed.pendingUpgrade, item.latest) >= 0) {
            return {kind: "pending", label: `重启后升级到 ${item.installed.pendingUpgrade}`};
        }
        if (compareVersions(item.latest, item.installed.version) > 0) {
            return {kind: "update", version: item.latest};
        }
        return {kind: "installed", label: "已安装"};
    }
    return {kind: "install"};
}

const renderedResults = computed(() =>
    props.results.map((item) => ({item, action: actionOf(item)})),
);

function clearSearch(): void {
    emit("update:searchQuery", "");
    emit("update:marketScope", "all");
}
</script>

<template>
    <div class="market-tab" data-plugin-markets>
        <section class="market-section" aria-labelledby="draft-markets-heading">
            <div class="market-section__head">
                <h3 id="draft-markets-heading" class="market-section__title">市场源</h3>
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

        <section class="market-section" aria-labelledby="draft-browse-heading">
            <div class="market-section__head">
                <h3 id="draft-browse-heading" class="market-section__title">浏览</h3>
                <span class="market-section__count" role="status">共 {{ results.length }} 个插件</span>
            </div>

            <div class="market-search-bar">
                <Input
                    class="market-search-bar__input"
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
                        aria-label="筛选市场范围"
                        :model-value="marketScope"
                        :options="scopeOptions"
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
                                    <span class="market-result-row__market">
                                        <span>{{ item.marketName }}</span>
                                        <Badge v-if="!item.official" size="sm" variant="outline" tone="neutral">第三方</Badge>
                                    </span>
                                </div>
                                <p class="market-result-row__desc select-text" :title="item.description">{{ item.description }}</p>
                                <p class="market-result-row__sub" :title="`${item.publisher} · ${formatContributes(item.contributes)}`">
                                    <span>发布者 {{ item.publisher }}</span>
                                    <span class="market-sep" aria-hidden="true">·</span>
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
                                    {{ stagingMarketPluginId === `${item.market}:${item.id}` ? "获取中…" : `可更新到 ${item.latest}` }}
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
                                    aria-label="已安装最新版本"
                                    title="已安装当前最新兼容版本"
                                >
                                    已安装
                                </Button>
                                <span v-else class="market-result-row__incompat">要求更新的 NeuroBook</span>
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
            :status="addError"
            :close-on-overlay="false"
            @update:open="(val) => { if (!adding) addOpen = val; }"
        >
            <form id="draft-add-market-form" class="add-market-form" @submit.prevent="submitAddMarket">
                <p class="add-market-warning" data-plugin-market-warning>
                    <span class="i-lucide-triangle-alert add-market-warning__icon" aria-hidden="true" />
                    <span>第三方市场里的插件没有经过 NeuroBook 审核，插件能访问你的全部作品和这台电脑。只添加你信任的市场。</span>
                </p>

                <Field label="市场索引地址" required :error="addError">
                    <Input
                        ref="addInputRef"
                        v-model="addUrl"
                        placeholder="https://example.com/nbook-marketplace.json 或 shufang/plugins"
                        spellcheck="false"
                        :disabled="adding"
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
                    form="draft-add-market-form"
                    variant="primary"
                    class="add-market-submit"
                    :loading="adding"
                    :disabled="addUrl.trim() === ''"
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
                <Button class="flex-1" variant="danger" @click="confirmRemove">移除市场</Button>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.market-tab {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.market-section {
    display: flex;
    flex-direction: column;
}

.market-section__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--control-h-sm);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.market-section__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.market-section__count {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 市场源行：固定 2 行左列 + 固定状态列 + 固定操作子列，确保整组等高且同列对齐。 */
.market-source-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 196px 120px;
    gap: var(--space-3);
    align-items: center;
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--divider);
}

.market-source-row__meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.market-source-row__line1 {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    min-width: 0;
    height: calc(var(--text-sm) * var(--leading-ui));
}

.market-source-row__name {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-source-row__count {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-source-row__url {
    margin: 0;
    height: calc(var(--text-xs) * var(--leading-ui));
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-source-row__state {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    min-width: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast) var(--ease-layout);
}

.market-source-row__state-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-state--muted {
    color: var(--text-muted);
}

.market-state--secondary {
    color: var(--text-secondary);
}

.market-state--success {
    color: var(--status-success);
}

.market-state--warning {
    color: var(--status-warning);
}

.market-state--danger {
    color: var(--status-danger);
}

.market-source-row__actions {
    display: grid;
    grid-template-columns: 56px 56px;
    gap: var(--space-2);
    align-items: center;
    justify-content: end;
}

.market-action-wrap {
    display: inline-flex;
}

.market-action-btn {
    width: 56px;
    padding-inline: 0;
}

.market-action-btn--danger:hover:not(:disabled) {
    color: var(--status-danger);
}

.market-search-bar {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-4) 0 var(--space-2);
}

.market-search-bar__input {
    flex: 1 1 auto;
    min-width: 0;
}

.market-search-bar__scope {
    width: 148px;
    flex-shrink: 0;
}

/* 预留最小高度，搜索为空时原地淡入 EmptyState 不让底部猛然塌缩。 */
.market-results-box {
    min-height: 280px;
}

.market-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 280px;
}

/* 浏览结果行：严格 3 行单行截断，所有条目完全等高、右侧操作同列。 */
.market-result-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 128px;
    gap: var(--space-4);
    align-items: center;
    padding: var(--space-4) 0;
    border-bottom: var(--border-w) solid var(--divider);
}

.market-result-row__meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.market-result-row__line1 {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    min-width: 0;
    height: calc(var(--text-sm) * var(--leading-ui));
}

.market-result-row__name {
    flex-shrink: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.market-result-row__id {
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-result-row__version {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.market-result-row__market {
    display: inline-flex;
    flex-shrink: 0;
    gap: var(--space-1);
    align-items: center;
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.market-result-row__desc {
    margin: 0;
    height: calc(var(--text-xs) * var(--leading-ui));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-result-row__sub {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    margin: 0;
    height: calc(var(--text-xs) * var(--leading-ui));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-result-row__sub > span:last-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.market-result-row__incompat-note {
    color: var(--text-secondary);
}

.market-sep {
    flex-shrink: 0;
}

.market-result-row__action {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    min-width: 0;
}

.market-install-btn {
    max-width: 100%;
    font-variant-numeric: tabular-nums;
}

.market-result-row__incompat {
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    text-align: right;
}

.add-market-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 34em;
}

.add-market-warning {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-warning);
}

.add-market-warning__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
}

.add-market-submit {
    min-width: 7em;
}

.remove-market-body {
    margin: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

/* 窄容器重排：不依赖视口宽度，适配 390px 与嵌入面板。 */
@container (max-width: 540px) {
    .market-source-row {
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        gap: var(--space-2) var(--space-3);
    }

    .market-source-row__meta {
        grid-column: 1 / -1;
    }

    .market-source-row__state {
        grid-column: 1;
        grid-row: 2;
    }

    .market-source-row__actions {
        grid-column: 2;
        grid-row: 2;
    }

    .market-search-bar {
        flex-wrap: wrap;
    }

    .market-search-bar__scope {
        width: 100%;
    }

    .market-result-row {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-2);
    }

    .market-result-row__market {
        display: none;
    }

    .market-result-row__action {
        justify-content: flex-end;
    }
}
</style>
