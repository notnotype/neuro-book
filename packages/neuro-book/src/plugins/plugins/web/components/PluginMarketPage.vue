<script setup lang="ts">
/**
 * 插件页右栏的“市场”页（同名 .md）：左栏选中“市场”时显示。上面是“市场源”（添加、刷新、移除、停用或启用官方市场），下面是“浏览”
 * （搜索、范围、结果与安装）。
 *
 * 本组件只画与发事件：请求、搜索与失败说明在页面持有的 `market-state.ts`，从市场安装走页面的确认框流程。添加与移除要等服务端
 * 的结果，所以两个对话框收一个返回原因的异步函数，在框内写失败、框不关。
 */
import {Badge, Button, EmptyState, Field, InfoTip, Input, ModalDialog, Select, Spinner} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import type {TextRef} from "@notnotype/nb-ui/text";
import {computed, nextTick, ref} from "vue";

import type {MarketSearchItem, MarketStatusWire} from "nbook/plugin-platform/shared/market-types";
import {compareVersions} from "nbook/plugin-platform/shared/versions";

import type {LoadState, SearchState} from "../market-state";
import {contributionsText, pendingText} from "../plugin-status";
import {usePluginsText} from "../text";

const props = defineProps<{
    sources: ReadonlyArray<MarketStatusWire>;
    /** 添加市场前要给用户看的警告（服务端交回的文字引用）；还没读到为 `null`。 */
    warning: TextRef | null;
    loadState: LoadState;
    loadFailure: string;
    /** 可用（启用着、取到过索引）的市场个数与它们的插件总数，写在标题旁。 */
    availableCount: number;
    pluginTotal: number;
    refreshing: ReadonlySet<string>;
    /** 本页会话里刷新或添加成功的市场 key：状态写“刚刚更新”。 */
    justUpdated: ReadonlySet<string>;
    /** 市场的写操作（添加、移除、停用或启用）在进行，或页面在安装：写按钮停用。 */
    blocked: boolean;
    items: ReadonlyArray<MarketSearchItem>;
    total: number;
    searchState: SearchState;
    searchFailure: string;
    /** 这批结果对应的搜索词（已去掉首尾空白）。 */
    searchedQuery: string;
    /** 正在取得（stage）的那个结果：`<市场 key>:<插件 id>`。 */
    stagingId: string | null;
    sourceName: (source: MarketStatusWire) => string;
    itemMarketName: (item: MarketSearchItem) => string;
    /** 失败码的一句原因。 */
    reasonOf: (code: string, detail?: unknown) => string;
    join: (parts: ReadonlyArray<string>) => string;
    timeText: (at: number) => string;
    /** 添加市场：成功交回 `null`，失败交回原因（空串表示页面已卸载，不写）。 */
    addMarket: (source: string) => Promise<string | null>;
    /** 移除市场：同上。 */
    removeMarket: (key: string) => Promise<string | null>;
}>();

const query = defineModel<string>("query", {required: true});
const scope = defineModel<string>("scope", {required: true});

const emit = defineEmits<{
    (event: "refresh", key: string): void;
    (event: "toggle-official", enabled: boolean): void;
    (event: "install", item: MarketSearchItem): void;
    (event: "retry"): void;
}>();

const text = usePluginsText();
const port = useText();

// ---- 市场源 ----
type Tone = "muted" | "secondary" | "success" | "warning" | "danger";
interface StateView {
    readonly text: string;
    readonly title: string;
    readonly tone: Tone;
}

/** 官方市场尚未开放与停用的优先级最高：它们没有“最新”可言；其余按合同的状态。 */
function stateView(source: MarketStatusWire): StateView {
    if (source.state === "unavailable") {
        return source.enabled
            ? {text: text("market.state.unavailable"), title: text("market.state.unavailableTitle"), tone: "muted"}
            : {text: text("market.state.unavailableDisabled"), title: text("market.state.disabledTitle"), tone: "muted"};
    }
    if (!source.enabled) return {text: text("market.state.disabled"), title: text("market.state.disabledTitle"), tone: "muted"};
    const at = source.fetchedAt === null ? "" : props.timeText(source.fetchedAt);
    const reason = source.error === null ? "" : [props.reasonOf(source.error.code), source.error.detail].filter((line) => line !== "").join(" · ");
    if (source.state === "fresh") {
        return props.justUpdated.has(source.key)
            ? {text: text("market.state.justNow"), title: text("market.state.fresh", {time: at}), tone: "success"}
            : {text: text("market.state.fresh", {time: at}), title: text("market.state.fresh", {time: at}), tone: "secondary"};
    }
    if (source.state === "stale") return {text: text("market.state.stale", {time: at}), title: text("market.state.staleTitle", {reason, time: at}), tone: "warning"};
    return {text: text("market.state.failed"), title: reason === "" ? text("market.state.neverFetched") : text("market.state.failedTitle", {reason}), tone: "danger"};
}

function refreshDisabledReason(source: MarketStatusWire): string | undefined {
    if (source.state === "unavailable") return text("market.sources.refreshUnavailable");
    if (!source.enabled) return text("market.sources.refreshDisabled");
    return undefined;
}

const countText = (source: MarketStatusWire): string => (source.state === "unavailable" || source.pluginCount === null ? text("market.sources.noCount") : text("market.sources.pluginCount", {count: source.pluginCount}));

// ---- 添加 ----
const addOpen = ref(false);
const addSource = ref("");
const addError = ref("");
const adding = ref(false);
const addInput = ref<{readonly $el?: Element} | null>(null);

function focusAddInput(): void {
    const element = addInput.value?.$el;
    const input = element instanceof HTMLInputElement ? element : element?.querySelector("input");
    input?.focus();
}

function openAdd(): void {
    if (props.blocked) return;
    addError.value = "";
    addSource.value = "";
    addOpen.value = true;
}

async function submitAdd(): Promise<void> {
    if (adding.value || addSource.value.trim() === "") return;
    addError.value = "";
    adding.value = true;
    const failure = await props.addMarket(addSource.value.trim());
    if (failure === null) {
        // 成功：框收起之前按钮一直保持进行中（`onAddClosed` 才放开），否则收起的动画里还能再点一次。
        addOpen.value = false;
        return;
    }
    adding.value = false;
    if (failure === "") return;
    addError.value = failure;
    await nextTick();
    focusAddInput();
}

function onAddClosed(): void {
    adding.value = false;
    addSource.value = "";
}

// ---- 移除 ----
const removeOpen = ref(false);
const removeTarget = ref<MarketStatusWire | null>(null);
const removeName = ref("");
const removing = ref(false);
const removeError = ref("");

function openRemove(source: MarketStatusWire): void {
    if (props.blocked) return;
    removeTarget.value = source;
    removeName.value = props.sourceName(source);
    removeError.value = "";
    removeOpen.value = true;
}

async function confirmRemove(): Promise<void> {
    const target = removeTarget.value;
    if (target === null || removing.value) return;
    removeError.value = "";
    removing.value = true;
    const failure = await props.removeMarket(target.key);
    if (failure === null) {
        removeOpen.value = false;
        return;
    }
    removing.value = false;
    removeError.value = failure;
}

function onRemoveClosed(): void {
    removing.value = false;
}

// ---- 浏览 ----
const scopeOptions = computed<SelectOption[]>(() => [
    {label: text("market.browse.scopeAll"), value: "all"},
    ...props.sources.filter((source) => source.enabled && (source.state === "fresh" || source.state === "stale")).map((source) => ({label: props.sourceName(source), value: source.key})),
]);

type ResultAction =
    | {readonly kind: "install"}
    | {readonly kind: "update"; readonly version: string}
    | {readonly kind: "pending"; readonly label: string; readonly change: string}
    | {readonly kind: "installed"}
    | {readonly kind: "incompatible"};

/**
 * 一个结果的操作：只有不兼容版本的没有安装按钮；已登记的看待生效的变化（重启后才变，不能再装），再比版本（有更新给“更新到”，
 * 否则是“已安装”）；没登记的给“安装”。
 */
function actionOf(item: MarketSearchItem): ResultAction {
    const latest = item.latest?.version ?? null;
    if (latest === null) return {kind: "incompatible"};
    const installed = item.installed;
    if (installed === null) return {kind: "install"};
    const install = installed.pending.find((change) => change.kind === "install");
    if (install !== undefined) return {kind: "pending", label: pendingText(text, install, installed.version), change: "install"};
    const uninstall = installed.pending.find((change) => change.kind === "uninstall");
    if (uninstall !== undefined) return {kind: "pending", label: pendingText(text, uninstall, installed.version), change: "uninstall"};
    const upgrade = installed.pending.find((change) => change.kind === "upgrade");
    if (upgrade?.kind === "upgrade" && compareVersions(upgrade.version, latest) >= 0) return {kind: "pending", label: pendingText(text, upgrade, installed.version), change: "upgrade"};
    return compareVersions(latest, installed.version) > 0 ? {kind: "update", version: latest} : {kind: "installed"};
}

const rows = computed(() => props.items.map((item) => ({item, action: actionOf(item), id: `${item.market.key}:${item.id}`})));

function subLine(item: MarketSearchItem): string {
    const parts: string[] = [];
    if (item.publisher !== null) parts.push(text("market.result.publisher", {publisher: item.publisher.name}));
    if (item.latest === null) {
        if (item.newestIncompatible !== null) parts.push(text("market.result.incompatibleLine", {version: item.newestIncompatible.version, range: item.newestIncompatible.engines}));
    } else if (item.contributes !== null) {
        parts.push(contributionsText(text, item.contributes, props.join));
    }
    return parts.join(" · ");
}

const versionOf = (item: MarketSearchItem): string => item.latest?.version ?? item.newestIncompatible?.version ?? "";

type EmptyKind = "no-source" | "no-match" | "no-plugins" | "failed";
const emptyKind = computed<EmptyKind | null>(() => {
    if (props.searchState === "failed") return "failed";
    if (props.items.length > 0 || props.searchState === "loading") return null;
    if (props.availableCount === 0) return "no-source";
    return props.searchedQuery !== "" ? "no-match" : "no-plugins";
});
/** 官方市场尚未开放且没有别的可用源时，提示写“添加一个第三方市场”；否则写“先刷新”。 */
const officialClosed = computed(() => props.sources.some((source) => source.official && source.state === "unavailable"));

function clearSearch(): void {
    query.value = "";
    scope.value = "all";
}
</script>

<template>
    <article class="market-view" data-plugin-market-page>
        <header class="market-view__head">
            <h3 class="market-view__heading">{{ text("market.title") }}</h3>
            <span v-if="loadState === 'ready'" class="market-view__summary" data-plugin-market-summary>
                {{ text("market.summaryMarkets", {count: availableCount}) }} · {{ text("market.summaryPlugins", {count: pluginTotal}) }}
            </span>
        </header>

        <div v-if="loadState === 'loading'" class="market-notice" aria-busy="true">
            <Spinner size="sm" :label="text('market.loading')" show-label />
        </div>
        <div v-else-if="loadState === 'failed'" class="market-notice" role="alert" data-plugin-market-load-failure>
            <span>{{ loadFailure }}</span>
            <Button size="sm" variant="secondary" data-plugin-market-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
        </div>

        <template v-else>
            <section class="market-section" aria-labelledby="plugins-market-sources" data-plugin-markets>
                <div class="market-section__head">
                    <h4 id="plugins-market-sources" class="market-section__title">{{ text("market.sources.title") }}</h4>
                    <span class="market-section__count">{{ sources.length }}</span>
                    <div class="market-section__side">
                        <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="blocked" data-plugin-market-add @click="openAdd">
                            {{ text("market.sources.add") }}
                        </Button>
                    </div>
                </div>

                <ul class="market-list">
                    <li v-for="source in sources" :key="source.key" class="market-source-row" :data-plugin-market-row="source.key" :data-plugin-market-state="source.state">
                        <div class="market-source-row__meta">
                            <div class="market-source-row__line1">
                                <span class="market-source-row__name">{{ sourceName(source) }}</span>
                                <Badge size="sm" :variant="source.official ? 'soft' : 'outline'" tone="neutral">
                                    {{ text(source.official ? "market.sources.official" : "market.sources.thirdParty") }}
                                </Badge>
                                <span class="market-source-row__count">{{ countText(source) }}</span>
                            </div>
                            <p class="market-source-row__url select-text" :title="source.url">{{ source.url }}</p>
                        </div>

                        <div class="market-source-row__state" :class="`market-state--${stateView(source).tone}`" :title="stateView(source).title" aria-live="polite">
                            <span class="market-source-row__state-text">{{ stateView(source).text }}</span>
                            <InfoTip v-if="source.problems > 0" :text="text('market.sources.problemsTip', {count: source.problems})" />
                        </div>

                        <div class="market-source-row__actions">
                            <span class="market-action-wrap" :title="refreshDisabledReason(source)">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    class="market-action-btn"
                                    :loading="refreshing.has(source.key)"
                                    :disabled="(blocked || source.state === 'unavailable' || !source.enabled) && !refreshing.has(source.key)"
                                    :aria-label="text('market.sources.refreshLabel', {name: sourceName(source)})"
                                    data-plugin-market-refresh
                                    @click="emit('refresh', source.key)"
                                >
                                    {{ text("market.sources.refresh") }}
                                </Button>
                            </span>
                            <Button
                                v-if="source.official"
                                size="sm"
                                variant="ghost"
                                class="market-action-btn"
                                :disabled="blocked"
                                :aria-label="text(source.enabled ? 'market.sources.disableLabel' : 'market.sources.enableLabel', {name: sourceName(source)})"
                                data-plugin-market-toggle
                                @click="emit('toggle-official', !source.enabled)"
                            >
                                {{ text(source.enabled ? "market.sources.disable" : "market.sources.enable") }}
                            </Button>
                            <Button
                                v-else
                                size="sm"
                                variant="ghost"
                                class="market-action-btn market-action-btn--danger"
                                :disabled="blocked"
                                :aria-label="text('market.sources.removeLabel', {name: sourceName(source)})"
                                data-plugin-market-remove
                                @click="openRemove(source)"
                            >
                                {{ text("market.sources.remove") }}
                            </Button>
                        </div>
                    </li>
                </ul>
            </section>

            <section class="market-section" aria-labelledby="plugins-market-browse">
                <div class="market-section__head">
                    <h4 id="plugins-market-browse" class="market-section__title">{{ text("market.browse.title") }}</h4>
                    <span class="market-section__count" role="status">{{ text("market.browse.count", {count: total}) }}</span>
                </div>

                <div class="market-search-bar">
                    <!-- 不加图标与清除钮：带装饰的输入框会把 data-* 挂在外层容器上，搜索框要让 data-plugin-market-search 直接在 input 上。 -->
                    <Input
                        v-model="query"
                        class="market-search-bar__input"
                        size="sm"
                        type="search"
                        spellcheck="false"
                        :placeholder="text('market.browse.searchPlaceholder')"
                        :aria-label="text('market.browse.searchLabel')"
                        data-plugin-market-search
                    />
                    <div v-if="scopeOptions.length > 2" class="market-search-bar__scope">
                        <Select v-model="scope" size="sm" :options="scopeOptions" :aria-label="text('market.browse.scopeLabel')" data-plugin-market-scope />
                    </div>
                </div>

                <div class="market-results-box">
                    <Transition name="nb-ui-switch" mode="out-in">
                        <div v-if="emptyKind === null && items.length === 0" key="loading" class="market-empty" aria-busy="true" />
                        <div v-else-if="emptyKind === null" key="list" class="market-results">
                            <ul class="market-list">
                                <li v-for="row in rows" :key="row.id" class="market-result-row" :data-plugin-market-result="row.item.id" :data-plugin-market-result-market="row.item.market.key">
                                    <div class="market-result-row__meta">
                                        <div class="market-result-row__line1">
                                            <span class="market-result-row__name">{{ row.item.displayName ?? row.item.id }}</span>
                                            <span class="market-result-row__id select-text">{{ row.item.id }}</span>
                                            <span class="market-result-row__version">{{ versionOf(row.item) }}</span>
                                            <span class="market-result-row__market">{{ itemMarketName(row.item) }}</span>
                                        </div>
                                        <p class="market-result-row__desc select-text" :title="row.item.description ?? undefined">{{ row.item.description ?? "" }}</p>
                                        <p class="market-result-row__sub" :title="subLine(row.item)" :class="{'market-result-row__sub--incompatible': row.action.kind === 'incompatible'}">{{ subLine(row.item) }}</p>
                                    </div>

                                    <div class="market-result-row__action">
                                        <Button
                                            v-if="row.action.kind === 'install'"
                                            size="sm"
                                            variant="secondary"
                                            class="market-install-btn"
                                            :loading="stagingId === row.id"
                                            :disabled="blocked && stagingId !== row.id"
                                            :aria-label="text('market.result.installLabel', {name: row.item.displayName ?? row.item.id, market: itemMarketName(row.item)})"
                                            data-plugin-market-install
                                            @click="emit('install', row.item)"
                                        >
                                            {{ text(stagingId === row.id ? "market.result.staging" : "market.result.install") }}
                                        </Button>
                                        <Button
                                            v-else-if="row.action.kind === 'update'"
                                            size="sm"
                                            variant="secondary"
                                            class="market-install-btn"
                                            :loading="stagingId === row.id"
                                            :disabled="blocked && stagingId !== row.id"
                                            :aria-label="text('market.result.updateLabel', {name: row.item.displayName ?? row.item.id, version: row.action.version, market: itemMarketName(row.item)})"
                                            :data-plugin-market-updatable="row.action.version"
                                            @click="emit('install', row.item)"
                                        >
                                            {{ text(stagingId === row.id ? "market.result.staging" : "market.result.update", {version: row.action.version}) }}
                                        </Button>
                                        <Badge
                                            v-else-if="row.action.kind === 'pending'"
                                            size="sm"
                                            variant="soft"
                                            tone="warning"
                                            :data-plugin-market-pending="row.action.change"
                                            data-plugin-market-installed
                                        >
                                            {{ row.action.label }}
                                        </Badge>
                                        <Button
                                            v-else-if="row.action.kind === 'installed'"
                                            size="sm"
                                            variant="ghost"
                                            aria-disabled="true"
                                            :title="row.item.installed?.fromThisMarket === false ? text('market.result.installedElsewhere') : undefined"
                                            data-plugin-market-installed
                                        >
                                            {{ text("market.result.installed") }}
                                        </Button>
                                        <span v-else class="market-result-row__incompat" data-plugin-market-incompatible>{{ text("market.result.needsNewApp") }}</span>
                                    </div>
                                </li>
                            </ul>
                            <p v-if="items.length < total" class="market-note" data-plugin-market-truncated>{{ text("market.browse.truncated", {shown: items.length, total}) }}</p>
                        </div>

                        <div v-else-if="emptyKind === 'no-source'" key="no-source" class="market-empty" data-plugin-market-empty="no-source">
                            <EmptyState icon-class="i-lucide-store" :title="text('market.empty.noSource')" :description="text(officialClosed ? 'market.empty.noSourceOfficialClosed' : 'market.empty.noSourceOther')">
                                <template #action>
                                    <Button size="sm" variant="secondary" :disabled="blocked" @click="openAdd">{{ text("market.sources.add") }}</Button>
                                </template>
                            </EmptyState>
                        </div>

                        <div v-else-if="emptyKind === 'no-match'" key="no-match" class="market-empty" data-plugin-market-empty="no-match">
                            <EmptyState icon-class="i-lucide-search-x" :title="text('market.empty.noMatch')" :description="text('market.empty.noMatchBody', {query: searchedQuery})">
                                <template #action>
                                    <Button size="sm" variant="secondary" @click="clearSearch">{{ text("market.empty.clear") }}</Button>
                                </template>
                            </EmptyState>
                        </div>

                        <div v-else-if="emptyKind === 'failed'" key="failed" class="market-empty" role="alert" data-plugin-market-empty="failed">
                            <EmptyState icon-class="i-lucide-triangle-alert" :title="text('market.empty.failed')" :description="searchFailure" />
                        </div>

                        <div v-else key="no-plugins" class="market-empty" data-plugin-market-empty="no-plugins">
                            <EmptyState icon-class="i-lucide-package-open" :title="text('market.empty.noPlugins')" />
                        </div>
                    </Transition>
                </div>
            </section>
        </template>

        <!-- 挡页面：网页表单，添加第三方市场要先看到安全警告，并在框内等服务端取索引、校验的结果；失败写在框里、框不关 -->
        <ModalDialog
            :open="addOpen"
            size="md"
            :title="text('market.addDialog.title')"
            :dirty="false"
            :busy="adding"
            :close-on-overlay="false"
            data-plugin-market-add-dialog
            @update:open="(open: boolean) => { if (!adding) addOpen = open; }"
            @closed="onAddClosed"
        >
            <form id="nbook-plugins-market-add-form" class="add-market-form" @submit.prevent="submitAdd">
                <p v-if="warning !== null" class="add-market-warning" data-plugin-market-warning>
                    <span class="i-lucide-triangle-alert add-market-warning__icon" aria-hidden="true" />
                    <span>{{ port.t(warning) }}</span>
                </p>

                <Field :label="text('market.addDialog.field')" required>
                    <Input
                        ref="addInput"
                        v-model="addSource"
                        autofocus
                        spellcheck="false"
                        :placeholder="text('market.addDialog.placeholder')"
                        :disabled="adding"
                        :aria-invalid="addError !== '' ? 'true' : undefined"
                        data-plugin-market-add-input
                        @update:model-value="addError = ''"
                    />
                </Field>
                <p v-if="addError !== ''" class="add-market-error" role="alert" data-plugin-market-add-error>{{ addError }}</p>
            </form>

            <template #status>
                <span v-if="adding">{{ text("market.addDialog.fetching") }}</span>
            </template>

            <template #footer="{cancel}">
                <Button variant="secondary" :disabled="adding" data-plugin-market-add-cancel @click="cancel">{{ text("dialog.cancel") }}</Button>
                <Button type="submit" form="nbook-plugins-market-add-form" variant="primary" class="add-market-submit" :loading="adding" :disabled="addSource.trim() === ''" data-plugin-market-add-confirm>
                    {{ text(adding ? "market.addDialog.confirming" : "market.addDialog.confirm") }}
                </Button>
            </template>
        </ModalDialog>

        <!-- 挡页面：确认，移除会清掉这个市场的缓存与封禁记录，要在框内等结果 -->
        <ModalDialog
            :open="removeOpen"
            size="sm"
            :title="text('market.removeDialog.title')"
            :dirty="false"
            :busy="removing"
            :close-on-overlay="false"
            data-plugin-market-remove-dialog
            @update:open="(open: boolean) => { if (!removing) removeOpen = open; }"
            @closed="onRemoveClosed"
        >
            <p class="remove-market-body" data-plugin-market-remove-body>{{ text("market.removeDialog.body", {name: removeName}) }}</p>
            <!-- 小尺寸的对话框没有页脚状态行，失败原因写在正文下面（role=alert：出现时播报）。 -->
            <p v-if="removeError !== ''" class="add-market-error" role="alert" data-plugin-market-remove-error>{{ removeError }}</p>
            <template #footer="{cancel}">
                <Button class="flex-1" variant="secondary" :disabled="removing" @click="cancel">{{ text("dialog.cancel") }}</Button>
                <Button class="flex-1" variant="danger" :loading="removing" data-plugin-market-remove-confirm @click="confirmRemove">{{ text("market.removeDialog.confirm") }}</Button>
            </template>
        </ModalDialog>
    </article>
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

.market-notice {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-secondary);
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
    height: 20px;
    align-items: center;
    gap: var(--space-2);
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
    height: 18px;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-result-row__sub--incompatible {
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

.market-note {
    margin: 0;
    padding-block: var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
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

.add-market-error {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
    user-select: text;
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
    user-select: text;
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
