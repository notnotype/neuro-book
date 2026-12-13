<script setup lang="ts">
/**
 * 首页的精选跨页：一张领衔卡加最多三条编号条目；只有一项时领衔卡占满整宽。每项的文字是管理员的编辑语，没有编辑语时用插件自己的一行说明。
 */
import type {CatalogFeaturedResponse} from "@notnotype/nb-site-market-contract/constants";
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {RouterLink} from "vue-router";

import {pluginPath} from "../catalog/paths";
import {useMarketText} from "../text";
import ContributionIcons from "./ContributionIcons.vue";
import PluginMark from "./PluginMark.vue";

type Item = CatalogFeaturedResponse["items"][number];

const props = defineProps<{readonly items: readonly Item[]}>();
const t = useMarketText();

const lead = computed(() => props.items[0]);
const rest = computed(() => props.items.slice(1, 4));

function displayName(item: Item): string {
    return item.displayName ?? item.id.slice(item.id.indexOf(".") + 1);
}

function categoryName(item: Item): string {
    const id = item.categories[0];
    return MARKET_CATEGORIES.find((entry) => entry.id === id)?.nameZh ?? "";
}

function blurb(item: Item): string {
    return item.note ?? item.description ?? "";
}
</script>

<template>
    <div class="market-spread" :class="{'market-spread--solo': rest.length === 0}">
        <article v-if="lead" class="market-spread__lead" data-featured-item="0" :data-featured-id="lead.id">
            <div class="market-spread__lead-head">
                <PluginMark :id="lead.id" :display-name="lead.displayName" size="lg" />
                <div class="market-spread__lead-title">
                    <span class="market-spread__kicker">01<template v-if="categoryName(lead)"> · {{ categoryName(lead) }}</template></span>
                    <h3 class="market-spread__lead-name">{{ displayName(lead) }}</h3>
                    <span class="market-spread__lead-meta">{{ lead.publisher }} · {{ lead.version }}</span>
                </div>
            </div>
            <p class="market-spread__note">{{ blurb(lead) }}</p>
            <p v-if="lead.note && lead.description" class="market-spread__desc">{{ lead.description }}</p>
            <div class="market-spread__lead-foot">
                <ContributionIcons :contributes="lead.contributes" />
                <Button :as="RouterLink" :to="pluginPath(lead.id)" variant="subtle" size="sm" icon-class="i-lucide-arrow-right" data-featured-open>{{ t("home.viewPlugin") }}</Button>
            </div>
        </article>

        <ol v-if="rest.length > 0" class="market-spread__list">
            <li v-for="(item, index) in rest" :key="item.id" class="market-spread__entry" :data-featured-item="index + 1" :data-featured-id="item.id">
                <RouterLink :to="pluginPath(item.id)" class="market-spread__link">
                    <span class="market-spread__no">{{ String(index + 2).padStart(2, "0") }}</span>
                    <span class="market-spread__text">
                        <span class="market-spread__entry-head">
                            <span class="market-spread__entry-name">{{ displayName(item) }}</span>
                            <span class="market-spread__entry-by">{{ item.publisher }}</span>
                        </span>
                        <span class="market-spread__entry-note">{{ blurb(item) }}</span>
                    </span>
                    <PluginMark :id="item.id" :display-name="item.displayName" size="sm" />
                </RouterLink>
            </li>
        </ol>
    </div>
</template>

<style scoped>
.market-spread {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    gap: var(--space-7);
    align-items: stretch;
}

.market-spread--solo {
    grid-template-columns: minmax(0, 1fr);
}

.market-spread__lead {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    box-sizing: border-box;
    padding: var(--space-6);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-dialog);
    background: var(--page-surface);
    box-shadow: var(--elevation-raised);
}

.market-spread__lead-head {
    display: flex;
    gap: var(--space-5);
    align-items: center;
}

.market-spread__lead-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.market-spread__kicker,
.market-spread__lead-meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-spread__lead-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: var(--weight-normal);
    line-height: 1.2;
}

.market-spread__note {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    line-height: 1.6;
}

.market-spread__desc {
    margin: 0;
    color: var(--text-secondary);
}

.market-spread__lead-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: auto;
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--page-rule);
}

.market-spread__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    border-top: var(--border-w) solid var(--text-main);
    list-style: none;
}

.market-spread__entry {
    flex: 1 1 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-spread__link {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    gap: var(--space-4);
    align-items: center;
    box-sizing: border-box;
    height: 100%;
    min-height: 88px;
    color: inherit;
    text-decoration: none;
}

.market-spread__link:hover .market-spread__entry-name {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.market-spread__link:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
}

.market-spread__no {
    color: var(--text-muted);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-variant-numeric: tabular-nums;
}

.market-spread__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.market-spread__entry-head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
}

.market-spread__entry-name {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-spread__entry-by {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-spread__entry-note {
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (max-width: 960px) {
    .market-spread {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-5);
    }
}

@media (max-width: 720px) {
    .market-spread__lead {
        padding: var(--space-5);
    }

    .market-spread__lead-name {
        font-size: 26px;
    }
}
</style>
