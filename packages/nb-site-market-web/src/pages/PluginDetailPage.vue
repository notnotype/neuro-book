<script setup lang="ts">
/**
 * 插件详情 `/plugins/:publisher/:name`：两栏。主列是说明、贡献规格条与版本表；右栏是安装与元信息。
 * `installable` 为假（被封禁或没有可装版本）的插件照样能打开：安装按钮停用并写原因，被封禁的版本仍列出。
 */
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";
import {Button, CopyButton, Skeleton} from "@notnotype/nb-ui/components";
import {computed, onMounted, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {installLink, installSource} from "../catalog/install";
import {publisherPath} from "../catalog/paths";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import NotFoundView from "../components/NotFoundView.vue";
import PluginMark from "../components/PluginMark.vue";
import VersionTable from "../components/VersionTable.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
const route = useRoute();
const router = useRouter();

const id = computed(() => `${String(route.params.publisher)}.${String(route.params.name)}`);
const block = useCatalogBlock((signal) => ctx.api.getPlugin(id.value, signal));
onMounted(() => void block.run());
// 同一个页面组件换了插件（例如从详情里的相关链接跳到另一个插件）：重读。
watch(id, () => void block.run());

const plugin = computed(() => (block.data.value !== null && block.data.value.id === id.value ? block.data.value : null));
const notFound = computed(() => block.state.value === "error" && block.failure.value?.kind === "code" && block.failure.value.code === "not_found");
const displayName = computed(() => plugin.value?.displayName ?? id.value.slice(id.value.indexOf(".") + 1));
useDocumentTitle(() => (notFound.value ? t("catalog.pluginNotFound") : displayName.value));

const category = computed(() => MARKET_CATEGORIES.find((entry) => entry.id === plugin.value?.categories[0]) ?? null);
/** 最新版本取响应的代表版本（可装版本里的最高者，已排除被封禁的）；日期是它自己的收录时刻。 */
const latestVersion = computed(() => plugin.value?.versions.find((version) => version.version === plugin.value?.version) ?? null);
/** 停用安装按钮的原因：有已收录的版本却不可装，是被封禁。 */
const blockedReason = computed(() => {
    if (plugin.value === null || plugin.value.installable) return null;
    return latestVersion.value !== null ? t("detail.notInstallableBanned") : t("detail.notInstallableNoVersion");
});
/** 来源仓库只在是 github.com 的 https 地址时画成链接（市场钉住的来源，但页面不信任任何字符串直接当链接）。 */
const repositoryHref = computed(() => {
    const repository = plugin.value?.repository ?? "";
    return repository.startsWith("https://github.com/") ? repository : null;
});

const crumbs = computed(() => {
    const items = [{label: t("detail.directory"), href: "/plugins"}];
    if (category.value !== null) items.push({label: category.value.nameZh, href: `/plugins?category=${encodeURIComponent(category.value.id)}`});
    return items;
});

function crumbClick(item: {href?: string}, event: MouseEvent): void {
    if (item.href === undefined) return;
    event.preventDefault();
    void router.push(item.href);
}

interface SpecCell {
    readonly key: string;
    readonly value: string;
    readonly label: string;
    readonly off: boolean;
}
const specs = computed<SpecCell[]>(() => {
    const c = plugin.value?.contributes;
    if (c === undefined) return [];
    const cells: SpecCell[] = [
        {key: "server", value: c.serverCode ? t("contributes.has") : t("contributes.none"), label: t("contributes.serverCode"), off: !c.serverCode},
        {key: "browser", value: c.browserCode ? t("contributes.has") : t("contributes.none"), label: t("contributes.browserCode"), off: !c.browserCode},
        {key: "tools", value: String(c.agentTools), label: t("detail.specTools"), off: c.agentTools === 0},
        {key: "views", value: String(c.views), label: t("detail.specViews"), off: c.views === 0},
    ];
    if (c.skills > 0) cells.push({key: "skills", value: String(c.skills), label: t("detail.specSkills"), off: false});
    if (c.profiles > 0) cells.push({key: "profiles", value: String(c.profiles), label: t("detail.specProfiles"), off: false});
    if ((c.botPresets ?? 0) > 0) cells.push({key: "bots", value: String(c.botPresets), label: t("detail.specBots"), off: false});
    return cells;
});
</script>

<template>
    <NotFoundView v-if="notFound" title="catalog.pluginNotFound" />
    <div v-else class="market-detail" data-market-page="plugin-detail" :data-block="'plugin'" :data-state="block.state.value">
        <nav class="market-detail__crumbs flex items-center" :aria-label="t('detail.breadcrumb')">
            <ol class="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                <template v-for="(item, index) in crumbs" :key="item.href">
                    <li class="inline-flex items-center gap-1">
                        <a
                            :href="item.href"
                            class="nb-ui-focus-ring inline-flex items-center gap-1 rounded-[calc(var(--radius-control)*0.5)] text-[var(--text-secondary)] transition-colors [transition-duration:var(--motion-fast)] hover:text-[var(--text-main)] hover:underline"
                            @click="crumbClick(item, $event)"
                        >{{ item.label }}</a>
                    </li>
                    <li v-if="index < crumbs.length - 1" class="shrink-0 select-none text-[var(--text-muted)]" aria-hidden="true">
                        <span class="i-lucide-chevron-right block h-3.5 w-3.5" />
                    </li>
                </template>
            </ol>
        </nav>

        <BlockError v-if="block.state.value === 'error'" block="plugin" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('catalog.loadFailed')" @retry="block.run()" />

        <div class="market-detail__grid">
            <article class="market-detail__main">
                <template v-if="plugin">
                    <header class="market-detail__head">
                        <PluginMark :id="plugin.id" :display-name="plugin.displayName" size="lg" />
                        <div class="market-detail__titles">
                            <h1 class="market-detail__name" data-market-title>{{ displayName }}</h1>
                            <div class="market-detail__ids">
                                <code class="market-detail__id">{{ plugin.id }}</code>
                                <RouterLink :to="publisherPath(plugin.publisher)" class="market-detail__publisher" data-market-publisher-link>{{ plugin.publisher }}</RouterLink>
                            </div>
                        </div>
                    </header>
                    <p class="market-detail__desc">{{ plugin.description ?? "" }}</p>
                    <dl class="market-detail__specs" :aria-label="t('detail.specs')" data-market-specs>
                        <div v-for="cell in specs" :key="cell.key" class="market-detail__spec" :class="{'market-detail__spec--off': cell.off}">
                            <dt class="market-detail__spec-value">{{ cell.value }}</dt>
                            <dd class="market-detail__spec-label">{{ cell.label }}</dd>
                        </div>
                    </dl>
                    <VersionTable :versions="plugin.versions" :total="plugin.versionsTotal" :latest="plugin.version" />
                </template>
                <div v-else class="market-detail__skeleton" aria-busy="true">
                    <div class="market-detail__skeleton-head">
                        <Skeleton shape="block" width="72px" height="72px" />
                        <div class="market-detail__skeleton-lines"><Skeleton width="45%" /><Skeleton width="30%" /></div>
                    </div>
                    <Skeleton width="85%" />
                    <Skeleton shape="block" height="96px" />
                    <Skeleton shape="block" height="220px" />
                </div>
            </article>

            <aside class="market-detail__side" :aria-label="t('detail.install')">
                <template v-if="plugin">
                    <Button v-if="plugin.installable" :as="'a'" :href="installLink(plugin.id)" variant="primary" block icon-class="i-lucide-download" data-install-button>{{ t("detail.install") }}</Button>
                    <Button v-else variant="primary" block disabled icon-class="i-lucide-download" data-install-button :aria-describedby="'market-install-reason'">{{ t("detail.install") }}</Button>
                    <p v-if="blockedReason" id="market-install-reason" class="market-detail__reason" role="note" data-install-blocked>{{ blockedReason }}</p>
                    <CopyButton class="market-detail__copy" :text="installSource(plugin.id)" :label="t('detail.copyInstall')" data-copy-install />
                    <code class="market-detail__source" data-install-source>{{ installSource(plugin.id) }}</code>

                    <dl class="market-detail__meta">
                        <div v-if="latestVersion" class="market-detail__meta-row">
                            <dt>{{ t("detail.latest") }}</dt>
                            <dd><code>{{ latestVersion.version }}</code> · {{ fullDate(latestVersion.includedAt) }}</dd>
                        </div>
                        <div class="market-detail__meta-row">
                            <dt>{{ t("detail.requires") }}</dt>
                            <dd>{{ t("detail.requiresValue", {range: plugin.engines}) }}</dd>
                        </div>
                        <div class="market-detail__meta-row">
                            <dt>{{ t("detail.repository") }}</dt>
                            <dd>
                                <a v-if="repositoryHref" :href="repositoryHref" rel="noopener noreferrer" target="_blank" class="market-detail__link">{{ repositoryHref.replace("https://", "") }}</a>
                                <span v-else>{{ plugin.repository }}</span>
                            </dd>
                        </div>
                        <div v-if="plugin.license" class="market-detail__meta-row">
                            <dt>{{ t("detail.license") }}</dt>
                            <dd>{{ plugin.license }}</dd>
                        </div>
                        <div class="market-detail__meta-row">
                            <dt>{{ t("detail.firstIncluded") }}</dt>
                            <dd>{{ fullDate(plugin.firstIncludedAt) }}</dd>
                        </div>
                        <div v-if="category" class="market-detail__meta-row">
                            <dt>{{ t("detail.category") }}</dt>
                            <dd><RouterLink :to="{path: '/plugins', query: {category: category.id}}" class="market-detail__link">{{ category.nameZh }}</RouterLink></dd>
                        </div>
                    </dl>
                    <div v-if="plugin.keywords.length > 0" class="market-detail__tags" :aria-label="t('detail.tags')">
                        <RouterLink v-for="keyword in plugin.keywords" :key="keyword" :to="{path: '/plugins', query: {tag: keyword}}" class="market-detail__tag" :data-market-tag="keyword">{{ keyword }}</RouterLink>
                    </div>
                </template>
                <div v-else class="market-detail__skeleton" aria-busy="true">
                    <Skeleton shape="block" height="40px" />
                    <Skeleton shape="block" height="40px" />
                    <Skeleton shape="block" height="180px" />
                </div>
            </aside>
        </div>
    </div>
</template>

<style scoped>
.market-detail {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-6) var(--market-shell-gutter) var(--space-8);
}

.market-detail__crumbs {
    margin-bottom: var(--space-4);
}

.market-detail__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: var(--space-7);
    align-items: start;
}

.market-detail__main {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
    min-height: 360px;
    box-sizing: border-box;
    padding: var(--space-7);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-dialog);
    background: var(--page-surface);
    box-shadow: var(--elevation-raised);
}

.market-detail__head {
    display: flex;
    gap: var(--space-5);
    align-items: center;
}

.market-detail__titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.market-detail__name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 36px;
    font-weight: var(--weight-normal);
    line-height: 1.15;
    overflow-wrap: anywhere;
}

.market-detail__ids {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-detail__id {
    font-family: var(--font-mono);
}

.market-detail__publisher,
.market-detail__link {
    color: var(--accent-main);
    text-decoration: none;
}

.market-detail__publisher:hover,
.market-detail__link:hover {
    text-decoration: underline;
}

.market-detail__desc {
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.7;
}

/* 贡献规格条：上粗下细的线夹着几格，格间一道竖线；“无”与 0 用弱色。 */
.market-detail__specs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
    border-top: 2px solid var(--text-main);
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-detail__spec {
    padding: var(--space-3) var(--space-4);
    border-right: var(--border-w) solid var(--page-rule);
}

.market-detail__spec:last-child {
    border-right: 0;
}

.market-detail__spec--off .market-detail__spec-value {
    color: var(--text-muted);
}

.market-detail__spec-value {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-variant-numeric: tabular-nums;
}

.market-detail__spec-label {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-detail__side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
}

.market-detail__reason {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.market-detail__copy {
    display: flex;
}

.market-detail__source {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    text-align: center;
    overflow-wrap: anywhere;
}

.market-detail__meta {
    margin: var(--space-3) 0 0;
    border-top: 2px solid var(--text-main);
}

.market-detail__meta-row {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
    font-size: var(--text-xs);
}

.market-detail__meta-row dt {
    color: var(--text-muted);
}

.market-detail__meta-row dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
}

.market-detail__tags {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
}

.market-detail__tag {
    padding: 1px var(--space-2);
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-muted) 12%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-decoration: none;
}

.market-detail__tag:hover {
    color: var(--text-main);
}

.market-detail__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.market-detail__skeleton-head {
    display: flex;
    gap: var(--space-5);
    align-items: center;
}

.market-detail__skeleton-lines {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-3);
}

@media (max-width: 960px) {
    .market-detail__grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

@media (max-width: 720px) {
    .market-detail__main {
        padding: var(--space-5);
    }

    .market-detail__name {
        font-size: 28px;
    }

    /* 两列两行：右列不画竖线，第二行顶上补一道细线。 */
    .market-detail__specs {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .market-detail__spec:nth-child(2n) {
        border-right: 0;
    }

    .market-detail__spec:nth-child(n + 3) {
        border-top: var(--border-w) solid var(--page-rule);
    }
}
</style>
