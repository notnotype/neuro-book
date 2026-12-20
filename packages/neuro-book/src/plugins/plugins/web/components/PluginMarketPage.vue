<script setup lang="ts">
/**
 * 插件页右栏的“市场”页（同名 .md）：左栏选中“市场”时显示。上面是“市场源”（添加、刷新、移除、停用或启用官方市场），下面是“浏览”
 * （搜索、范围、结果与安装）。
 *
 * 本组件只画与发事件：请求、搜索与失败说明在页面持有的 `market-state.ts`，从市场安装走页面的确认框流程。添加与移除要等服务端
 * 的结果，所以两个对话框收一个返回原因的异步函数，在框内写失败、框不关。
 */
import {compareVersions} from "@notnotype/nb-plugin-format/package";
import {AlertDialog, Badge, Button, Collapsible, DropdownMenu, EmptyState, Field, IconButton, InfoTip, Input, ModalDialog, Select, Spinner} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SelectOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import type {TextRef} from "@notnotype/nb-ui/text";
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";

import type {MarketSearchItem, MarketStatusWire} from "nbook/plugin-platform/shared/market-types";

import {isAvailable} from "../market-state";
import type {LoadState, SearchState} from "../market-state";
import {MARKET_QUERY_MAX} from "../../shared/contracts";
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
    /** 写按钮停用的原因（刷新、市场的写操作或页面的写操作在进行）；空串表示没有停用，非空时写在停用按钮的悬停说明里。 */
    blockedReason: string;
    /** 市场页自己的失败说明（刷新、停用或启用官方市场、从市场安装的取得与预览）；没有为空串。 */
    notice: string;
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
    /** 添加市场：成功交回 `null`，失败交回原因（空串表示页面已卸载，不写）。没填公钥时不传 `publicKey`。 */
    addMarket: (source: string, publicKey?: string) => Promise<{readonly code: string; readonly reason: string} | null>;
    /** 移除市场：同上。 */
    removeMarket: (key: string) => Promise<string | null>;
    /**
     * 外部链接（`nbook://market/add`，docs/specs/runtime/plugin-marketplace.md 输出 17）要预填的添加地址；本页取走后发 `link-add-taken`，
     * 页面把它清回 null。对象每次新建：同一个地址再来一次也要触发。
     */
    linkAdd?: {readonly url: string} | null;
}>();

const query = defineModel<string>("query", {required: true});
const scope = defineModel<string>("scope", {required: true});

const emit = defineEmits<{
    (event: "refresh", key: string): void;
    (event: "toggle-official", enabled: boolean): void;
    (event: "install", item: MarketSearchItem): void;
    /** 取消正在取得的那个结果（与安装对话框的“取消获取”同一个取消口）。 */
    (event: "cancel-stage"): void;
    (event: "retry"): void;
    /** 本页已处理 `linkAdd`（预填了）：页面清掉它。 */
    (event: "link-add-taken"): void;
    /**
     * 本页有一个不该被外部链接打断的框开着：添加框里已有输入，或“移除市场”确认框开着。页面据此丢弃新来的链接。
     * 本页卸载时补发一次 `false`（页面读列表失败会把整个分栏卸掉，框随之没了，不补发的话页面里的旧值会一直把链接挡掉）。
     */
    (event: "hold-change", held: boolean): void;
}>();

const text = usePluginsText();
const port = useText();
const blocked = computed(() => props.blockedReason !== "");
const blockedTitle = computed(() => (blocked.value ? props.blockedReason : undefined));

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
    if (source.state === "fresh") {
        return props.justUpdated.has(source.key)
            ? {text: text("market.state.justNow"), title: text("market.state.fresh", {time: at}), tone: "success"}
            : {text: text("market.state.fresh", {time: at}), title: text("market.state.fresh", {time: at}), tone: "secondary"};
    }
    // 失败的原因按失败码的固定文字写在这一行上；服务端的 `detail` 是诊断原文（不随界面语言），只放进悬停提示。
    const reason = source.error === null ? "" : props.reasonOf(source.error.code);
    const detail = source.error === null || source.error.detail === "" ? "" : ` · ${source.error.detail}`;
    if (source.state === "stale") {
        const line = text("market.state.stale", {reason, time: at});
        return {text: line, title: `${line}${detail}`, tone: "warning"};
    }
    if (reason === "") return {text: text("market.state.failed"), title: text("market.state.neverFetched"), tone: "danger"};
    const line = text("market.state.failedReason", {reason});
    return {text: line, title: `${line}${detail}`, tone: "danger"};
}

function refreshDisabledReason(source: MarketStatusWire): string | undefined {
    if (source.state === "unavailable") return text("market.sources.refreshUnavailable");
    if (!source.enabled) return text("market.sources.refreshDisabled");
    return undefined;
}

const countText = (source: MarketStatusWire): string => (source.state === "unavailable" || source.pluginCount === null ? text("market.sources.noCount") : text("market.sources.pluginCount", {count: source.pluginCount}));

/** 状态点的取值：停用与尚未开放的画空心，其余照服务端的状态。 */
function dotState(source: MarketStatusWire): "disabled" | "unavailable" | "fresh" | "stale" | "failed" {
    if (!source.enabled) return "disabled";
    return source.state;
}

// ---- 市场源的开合 ----
/**
 * 默认收起，只剩一行摘要。列表读完之后可用市场为 0 就自动展开（添加入口在折叠区里，官方市场没开放时用户要在这里添加第三方市场）；
 * 只在“读完”这一刻判断：加载中可用数也是 0，在那时展开的话，打开页面就永久展开了。展开之后不自动收起：去添加市场时可用数会从 0
 * 变 1，用户正在看的那一行不能随之消失。
 */
const sourcesOpen = ref(false);
watch(() => props.loadState, (state) => {
    if (state === "ready" && props.availableCount === 0) sourcesOpen.value = true;
}, {immediate: true});

const staleCount = computed(() => props.sources.filter((source) => dotState(source) === "stale").length);
const failedCount = computed(() => props.sources.filter((source) => dotState(source) === "failed").length);
/** 摘要里计数为 0 的段不写。 */
const summaryText = computed(() => [
    text("market.sources.summaryMarkets", {count: props.sources.length}),
    ...(staleCount.value > 0 ? [text("market.sources.summaryStale", {count: staleCount.value})] : []),
    ...(failedCount.value > 0 ? [text("market.sources.summaryFailed", {count: failedCount.value})] : []),
].join(" · "));

/** 每个源的“更多”菜单：官方市场只能停用或启用，第三方市场只能移除；写操作进行中时停用，悬停说明写原因。 */
function moreItems(source: MarketStatusWire): DropdownMenuItemData[] {
    return source.official
        ? [{id: "toggle", label: text(source.enabled ? "market.sources.disable" : "market.sources.enable"), iconClass: source.enabled ? "i-lucide-power-off" : "i-lucide-power", disabled: blocked.value, title: blockedTitle.value}]
        : [{id: "remove", label: text("market.sources.remove"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: blocked.value, title: blockedTitle.value}];
}

function onMoreSelect(source: MarketStatusWire, id: string): void {
    if (id === "toggle") emit("toggle-official", !source.enabled);
    else if (id === "remove") openRemove(source);
}

// ---- 添加 ----
const addOpen = ref(false);
const addSource = ref("");
const addKey = ref("");
const addError = ref("");
/** `addError` 说的是哪一栏。 */
const addErrorField = ref<"source" | "key">("source");
const adding = ref(false);
const addInput = ref<{readonly $el?: Element} | null>(null);
const addKeyInput = ref<{readonly $el?: Element} | null>(null);
/** 添加框里的地址是外部链接预填的：写一行提示，初始焦点在“取消”（同安装对话框，回车不能直接联网取索引）。 */
const addFromLink = ref(false);
const cancelAdd = ref<{readonly $el?: Element} | null>(null);
/** “移除市场”确认框开着；放在这里是 `hold-change` 的监听要读它。 */
const removeOpen = ref(false);

function focusField(field: {readonly $el?: Element} | null): void {
    const element = field?.$el;
    const input = element instanceof HTMLInputElement ? element : element?.querySelector("input");
    input?.focus();
}
const focusAddInput = (): void => focusField(addInput.value);

function openAdd(): void {
    if (blocked.value) return;
    addError.value = "";
    addSource.value = "";
    addKey.value = "";
    // 上一次由链接打开、收起动画还没放完时，`onAddClosed` 还没清它。
    addFromLink.value = false;
    addOpen.value = true;
}

// 外部链接来的预填：本页挂上时就可能已经有（页面先切到“市场”再挂本页，所以立即处理一次）。页面正忙（市场在刷新、添加，或添加框里已有输入）
// 时由插件页丢弃链接、不会交到这里（`PluginsPage.vue` 的 `linkBlocked`，框的状态经 `hold-change` 告知），所以这里只管预填。
watch(() => props.linkAdd, (request) => {
    if (request === null || request === undefined) return;
    emit("link-add-taken");
    addError.value = "";
    addSource.value = request.url;
    addKey.value = "";
    addFromLink.value = true;
    addOpen.value = true;
    // 框已开着（里面没有输入）时打开时的初始焦点管不到这一次。
    if (cancelAdd.value !== null) {
        void nextTick(() => {
            const element = cancelAdd.value?.$el;
            if (element instanceof HTMLElement) element.focus();
        });
    }
}, {immediate: true});

watch([addOpen, addSource, addKey, removeOpen], ([open, source, key, removing]) => emit("hold-change", removing || (open && (source.trim() !== "" || key.trim() !== ""))));
onBeforeUnmount(() => emit("hold-change", false));

async function submitAdd(): Promise<void> {
    if (adding.value || addSource.value.trim() === "") return;
    addError.value = "";
    adding.value = true;
    const key = addKey.value.trim();
    const failure = await props.addMarket(addSource.value.trim(), key === "" ? undefined : key);
    if (failure === null) {
        // 成功：框收起之前按钮一直保持进行中（`onAddClosed` 才放开），否则收起的动画里还能再点一次。
        addOpen.value = false;
        return;
    }
    adding.value = false;
    if (failure.reason === "") return;
    // 出错的是公钥时，标记与焦点给公钥一栏：给到地址栏的话，接着粘贴会改坏本来对的地址。
    const keyMismatch = key !== "" && failure.code === "index-signature-invalid";
    addErrorField.value = keyMismatch || failure.code === "public-key-invalid" ? "key" : "source";
    addError.value = keyMismatch ? text("market.addDialog.keyMismatch") : failure.reason;
    await nextTick();
    focusField(addErrorField.value === "key" ? addKeyInput.value : addInput.value);
}

function onAddClosed(): void {
    adding.value = false;
    addSource.value = "";
    addKey.value = "";
    addFromLink.value = false;
}

// ---- 移除 ----
const removeTarget = ref<MarketStatusWire | null>(null);
const removeName = ref("");

function openRemove(source: MarketStatusWire): void {
    if (blocked.value) return;
    removeTarget.value = source;
    removeName.value = props.sourceName(source);
    removeOpen.value = true;
}

/**
 * 移除确认框的 `run`：成功交回 `null`（框随后关闭）；失败交回原因，由框写在正文里。空串是“没有可写的原因”
 * （页面已卸载，或别的写操作正在进行），框照旧留着、不写失败。
 */
async function confirmRemove(): Promise<string | null> {
    const target = removeTarget.value;
    if (target === null) return null;
    return props.removeMarket(target.key);
}

// ---- 浏览 ----
const scopeOptions = computed<SelectOption[]>(() => [
    {label: text("market.browse.scopeAll"), value: "all"},
    ...props.sources.filter(isAvailable).map((source) => ({label: props.sourceName(source), value: source.key})),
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
        const blocked = item.newestIncompatible;
        if (blocked !== null) {
            parts.push(blocked.missing === undefined
                ? text("market.result.incompatibleLine", {version: blocked.version, range: blocked.engines})
                : text("market.result.missingLine", {version: blocked.version, features: props.join(blocked.missing)}));
        }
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
            <!-- 失败说明的固定位置：标题行本来就有高度，说明出现与消失都不推动下面的内容；超出两行的全文在 title 里 -->
            <p v-if="notice !== ''" class="market-view__notice" role="alert" :title="notice" data-plugin-market-notice>
                <span class="i-lucide-triangle-alert market-view__notice-icon" aria-hidden="true" />
                <span class="market-view__notice-text">{{ notice }}</span>
            </p>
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
                <!-- 节标题就是开合按钮（读屏读到“市场源”与展开状态）；摘要放在按钮里，状态变化由它的 aria-live 播报，各行不再各自播报 -->
                <h4 class="market-section__head market-section__head--sources">
                    <button
                        id="plugins-market-sources"
                        type="button"
                        class="market-summary"
                        :aria-expanded="sourcesOpen"
                        aria-controls="plugins-market-sources-body"
                        data-plugin-market-sources-toggle
                        @click="sourcesOpen = !sourcesOpen"
                    >
                        <span class="i-lucide-chevron-right market-summary__chevron" :class="{'market-summary__chevron--open': sourcesOpen}" aria-hidden="true" />
                        <span class="market-section__title">{{ text("market.sources.title") }}</span>
                        <span class="market-summary__dots" aria-hidden="true">
                            <span v-for="source in sources" :key="source.key" class="market-dot" :class="`market-dot--${dotState(source)}`" :data-plugin-market-summary-dot="dotState(source)" />
                        </span>
                        <span class="market-summary__text" aria-live="polite" data-plugin-market-sources-summary>{{ summaryText }}</span>
                    </button>
                </h4>

                <Collapsible :open="sourcesOpen">
                    <div id="plugins-market-sources-body" class="market-sources-body">
                        <ul class="market-list">
                            <li v-for="source in sources" :key="source.key" class="market-source-row" :data-plugin-market-row="source.key" :data-plugin-market-state="source.state">
                                <div class="market-source-row__meta">
                                    <div class="market-source-row__line1">
                                        <span class="market-source-row__name" data-plugin-market-name>{{ sourceName(source) }}</span>
                                        <Badge size="sm" :variant="source.official ? 'soft' : 'outline'" tone="neutral">
                                            {{ text(source.official ? "market.sources.official" : "market.sources.thirdParty") }}
                                        </Badge>
                                        <span class="market-source-row__count">{{ countText(source) }}</span>
                                        <span class="market-source-row__url select-text" :title="source.url">{{ source.url }}</span>
                                    </div>
                                    <div class="market-source-row__state" :class="`market-state--${stateView(source).tone}`" :title="stateView(source).title">
                                        <span class="market-dot" :class="`market-dot--${dotState(source)}`" :data-plugin-market-dot="dotState(source)" aria-hidden="true" />
                                        <span class="market-source-row__state-text" data-plugin-market-state-text>{{ stateView(source).text }}</span>
                                        <InfoTip v-if="source.problems > 0" :text="text('market.sources.problemsTip', {count: source.problems})" />
                                    </div>
                                </div>

                                <div class="market-source-row__actions">
                                    <span class="market-action-wrap" :title="refreshDisabledReason(source) ?? blockedTitle">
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
                                    <DropdownMenu align="end" :items="moreItems(source)" @select="(id: string) => onMoreSelect(source, id)">
                                        <IconButton
                                            size="sm"
                                            variant="default"
                                            icon-class="i-lucide-ellipsis"
                                            :aria-label="text('market.sources.moreLabel', {name: sourceName(source)})"
                                            data-plugin-market-more
                                        />
                                        <template #item="{item: menu}">
                                            <span
                                                class="nb-ui-menu-item__label"
                                                :data-plugin-market-toggle="menu.id === 'toggle' ? '' : undefined"
                                                :data-plugin-market-remove="menu.id === 'remove' ? '' : undefined"
                                            >{{ menu.label }}</span>
                                        </template>
                                    </DropdownMenu>
                                </div>
                            </li>
                        </ul>
                        <div class="market-sources-body__foot">
                            <span class="market-action-wrap" :title="blockedTitle">
                                <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="blocked" data-plugin-market-add @click="openAdd">
                                    {{ text("market.sources.add") }}
                                </Button>
                            </span>
                        </div>
                    </div>
                </Collapsible>
            </section>

            <section class="market-section" aria-labelledby="plugins-market-browse">
                <div class="market-section__head">
                    <h4 id="plugins-market-browse" class="market-section__title">{{ text("market.browse.title") }}</h4>
                    <span class="market-section__count" role="status">{{ text("market.browse.count", {count: total}) }}</span>
                </div>

                <div class="market-search-bar">
                    <!-- 带图标与清除钮时 data-* 落在外层容器上，不带时在 input 上（nb-ui 的 Input 约定），e2e 两种都认 -->
                    <Input
                        v-model="query"
                        class="market-search-bar__input"
                        size="sm"
                        spellcheck="false"
                        icon-class="i-lucide-search"
                        clearable
                        :maxlength="MARKET_QUERY_MAX"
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
                                            <span class="market-result-row__name" data-plugin-market-result-name>{{ row.item.displayName ?? row.item.id }}</span>
                                            <span class="market-result-row__id select-text">{{ row.item.id }}</span>
                                            <span class="market-result-row__version">{{ versionOf(row.item) }}</span>
                                            <span class="market-result-row__market" data-plugin-market-result-from>{{ itemMarketName(row.item) }}</span>
                                            <Badge v-if="!row.item.market.official" size="sm" variant="outline" tone="neutral" class="market-result-row__badge" data-plugin-market-third-party>
                                                {{ text("market.sources.thirdParty") }}
                                            </Badge>
                                        </div>
                                        <p class="market-result-row__desc select-text" :title="row.item.description ?? undefined">{{ row.item.description ?? "" }}</p>
                                        <p class="market-result-row__sub" :title="subLine(row.item)" :class="{'market-result-row__sub--incompatible': row.action.kind === 'incompatible'}">{{ subLine(row.item) }}</p>
                                    </div>

                                    <div class="market-result-row__action">
                                        <span v-if="row.action.kind === 'install' || row.action.kind === 'update'" class="market-action-wrap" :title="stagingId === row.id ? undefined : blockedTitle">
                                            <!-- 取得中同一个按钮变成“取消获取”（可点），其余结果的安装按钮停用 -->
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                class="market-install-btn"
                                                :disabled="blocked && stagingId !== row.id"
                                                :aria-label="stagingId === row.id ? text('market.result.cancelLabel', {name: row.item.displayName ?? row.item.id, market: itemMarketName(row.item)}) : row.action.kind === 'install' ? text('market.result.installLabel', {name: row.item.displayName ?? row.item.id, market: itemMarketName(row.item)}) : text('market.result.updateLabel', {name: row.item.displayName ?? row.item.id, version: row.action.version, market: itemMarketName(row.item)})"
                                                :data-plugin-market-install="row.action.kind === 'install' ? '' : undefined"
                                                :data-plugin-market-updatable="row.action.kind === 'update' ? row.action.version : undefined"
                                                :data-plugin-market-staging="stagingId === row.id ? '' : undefined"
                                                @click="stagingId === row.id ? emit('cancel-stage') : emit('install', row.item)"
                                            >
                                                {{ stagingId === row.id ? text("install.cancelStage") : row.action.kind === "install" ? text("market.result.install") : text("market.result.update", {version: row.action.version}) }}
                                            </Button>
                                        </span>
                                        <Badge
                                            v-else-if="row.action.kind === 'pending'"
                                            size="sm"
                                            variant="soft"
                                            tone="warning"
                                            :data-plugin-market-pending="row.action.change"
                                            :data-plugin-market-installed="row.action.change === 'install' ? '' : undefined"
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
                                    <span class="market-action-wrap" :title="blockedTitle">
                                        <Button size="sm" variant="secondary" :disabled="blocked" @click="openAdd">{{ text("market.sources.add") }}</Button>
                                    </span>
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

        <!--
            挡页面：阻断，添加第三方市场要先看到安全警告，并在框内等服务端取索引、校验的结果才能继续；失败写在框里、框不关。
            不用 AlertDialog：它不放输入控件，而这里要填市场地址、失败后改了再试（同 PluginInstallDialog）。
        -->
        <ModalDialog
            :open="addOpen"
            size="md"
            :title="text('market.addDialog.title')"
            :dirty="false"
            :busy="adding"
            :close-on-overlay="false"
            :initial-focus="addFromLink ? '[data-plugin-market-add-cancel]' : undefined"
            data-plugin-market-add-dialog
            @update:open="(open: boolean) => { if (!adding) addOpen = open; }"
            @closed="onAddClosed"
        >
            <form id="nbook-plugins-market-add-form" class="add-market-form" data-plugin-market-add-form @submit.prevent="submitAdd">
                <!-- 预留位置：同安装对话框，提示在这次打开的整个期间都在，出现时不推动输入框 -->
                <div class="add-market-link-slot">
                    <p v-if="addFromLink" class="add-market-warning" data-plugin-market-add-link>
                        <span class="i-lucide-link add-market-warning__icon" aria-hidden="true" />
                        <span>{{ text("link.marketFromLink") }}</span>
                    </p>
                </div>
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
                        :aria-invalid="addError !== '' && addErrorField === 'source' ? 'true' : undefined"
                        data-plugin-market-add-input
                        @update:model-value="addError = ''"
                    />
                </Field>
                <Field :label="text('market.addDialog.keyField')">
                    <Input
                        ref="addKeyInput"
                        v-model="addKey"
                        :aria-invalid="addError !== '' && addErrorField === 'key' ? 'true' : undefined"
                        spellcheck="false"
                        :placeholder="text('market.addDialog.keyPlaceholder')"
                        :disabled="adding"
                        data-plugin-market-add-key
                        @update:model-value="addError = ''"
                    />
                </Field>
                <!-- 失败原因的固定高度槽位：失败出现与消失时对话框外形不变，页脚按钮不被推走 -->
                <div class="add-market-slot" data-plugin-market-add-slot>
                    <p v-if="addError !== ''" class="add-market-error" role="alert" data-plugin-market-add-error>{{ addError }}</p>
                </div>
            </form>

            <template #status>
                <span v-if="adding">{{ text("market.addDialog.fetching") }}</span>
            </template>

            <template #footer="{cancel}">
                <Button ref="cancelAdd" variant="secondary" :disabled="adding" data-plugin-market-add-cancel @click="cancel">{{ text("dialog.cancel") }}</Button>
                <Button type="submit" form="nbook-plugins-market-add-form" variant="primary" class="add-market-submit" :loading="adding" :disabled="addSource.trim() === ''" data-plugin-market-add-confirm>
                    {{ text(adding ? "market.addDialog.confirming" : "market.addDialog.confirm") }}
                </Button>
            </template>
        </ModalDialog>

        <!-- 移除会清掉这个市场的缓存与封禁记录、不能撤回，是收不回的确认：AlertDialog 加 run，进行中与失败原因都由它在框里写。 -->
        <AlertDialog
            v-model:open="removeOpen"
            :title="text('market.removeDialog.title')"
            :confirm-label="text('market.removeDialog.confirm')"
            :cancel-label="text('dialog.cancel')"
            :run="confirmRemove"
            data-plugin-market-remove-dialog
        >
            <template #description>
                <p class="remove-market-body" data-plugin-market-remove-body>{{ text("market.removeDialog.body", {name: removeName}) }}</p>
            </template>
        </AlertDialog>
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

/* 一行不换行：失败说明占标题行右侧剩下的宽度，最多两行（高度不超过 40px），所以出现与消失都不改变行高。 */
.market-view__head {
    display: flex;
    height: 40px;
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--space-3);
}

.market-view__heading,
.market-view__summary {
    flex-shrink: 0;
}

.market-view__notice {
    display: flex;
    min-width: 0;
    flex: 1 1 0;
    align-items: flex-start;
    justify-content: flex-end;
    gap: var(--space-1);
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--status-danger);
    text-align: right;
}

.market-view__notice-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: 2px;
}

.market-view__notice-text {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    user-select: text;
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

/* 市场源一节的标题行就是开合按钮：整行可点，摘要贴在后面。 */
.market-section__head--sources {
    margin: 0;
    padding-bottom: 0;
}

.market-summary {
    display: flex;
    width: 100%;
    min-height: var(--control-h-sm);
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-1);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: inherit;
    cursor: pointer;
    text-align: left;
    user-select: none;
}

.market-summary:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.market-summary__chevron {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.market-summary__chevron--open {
    transform: rotate(90deg);
}

.market-summary__dots {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
}

.market-summary__text {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 状态点：最新绿、旧副本琥珀、失败红；停用与尚未开放的画空心。 */
.market-dot {
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--text-muted);
}

.market-dot--fresh {
    background: var(--status-success);
}

.market-dot--stale {
    background: var(--status-warning);
}

.market-dot--failed {
    background: var(--status-danger);
}

.market-dot--disabled,
.market-dot--unavailable {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--text-muted);
}

.market-sources-body__foot {
    display: flex;
    padding-block: var(--space-3);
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

/* 市场源行：两行等高。第一行名字不缩（最多占行宽一半）、地址先缩；第二行是状态文字的固定两行槽位，与插件数不在同一行。 */
.market-source-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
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
    max-width: 50%;
    flex: 0 0 auto;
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
    min-width: 0;
    flex: 1 1 0;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 固定两行高：行与行等高，状态文字长短变化不推动下面的行。 */
.market-source-row__state {
    display: flex;
    height: 36px;
    min-width: 0;
    align-items: flex-start;
    gap: var(--space-2);
    font-size: var(--text-xs);
}

.market-source-row__state > .market-dot {
    margin-top: calc((18px - 7px) / 2);
}

/* 失败原因写在这里，最多两行（全文在 title）。 */
.market-source-row__state-text {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    line-height: 18px;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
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

.market-sources-body {
    display: flex;
    flex-direction: column;
}

.market-action-wrap {
    display: inline-flex;
}

.market-action-btn {
    min-width: 52px;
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
    container-type: inline-size;
    min-height: 240px;
    padding-top: var(--space-2);
}

/* 浏览结果行：固定三行结构等高，行尾操作列定宽对齐。 */
.market-result-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 132px;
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
    min-width: 4em;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.market-result-row__id {
    min-width: 8ch;
    flex: 0 2 auto;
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

.market-result-row__badge {
    flex-shrink: 0;
    align-self: center;
}

.market-result-row__market {
    min-width: 0;
    flex: 0 10 auto;
    overflow: hidden;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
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

/* 尾格同宽：安装、更新到 x、已安装、需要新版应用四种形态在同一格里居中，行与行对得齐。 */
.market-result-row__action {
    display: flex;
    align-items: center;
    justify-content: center;
}

.market-install-btn {
    min-width: 96px;
}

@container (max-width: 480px) {
    .market-result-row {
        grid-template-columns: minmax(0, 1fr) 112px;
    }

    .market-install-btn {
        min-width: 84px;
    }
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

/* 两行的预留高度，同 `.add-market-slot` 的算法。 */
.add-market-link-slot {
    height: calc(2 * 1lh);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.add-market-warning__icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    margin-top: calc((1lh - 15px) / 2);
}

/* 两行的预留高度：高度按错误文字同一套字号与行高算，超出两行在槽位里滚动。 */
.add-market-slot {
    height: calc(2 * 1lh);
    overflow-y: auto;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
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

/* 窄页面：搜索框与范围选择上下叠放。市场源行与结果行不改版式：名字与地址、市场名先缩，右边的格定宽。 */
@container (max-width: 560px) {
    .market-search-bar {
        flex-direction: column;
        align-items: stretch;
    }

    .market-search-bar__scope {
        width: 100%;
    }
}
</style>
