<script setup lang="ts">
/**
 * 列表里的一张插件卡片：定高的两列行（字标、名称与版本、发布者与分类、一行说明、关键词、贡献图标与更新日期），整张可点进详情。
 * 骨架与真实卡片同高，换内容、出关键词都不推动下面的行。
 */
import {MARKET_CATEGORIES, type CatalogPlugin} from "@notnotype/nb-site-market-contract/constants";
import {Skeleton} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {RouterLink} from "vue-router";

import {shortDate} from "../catalog/format";
import {pluginPath} from "../catalog/paths";
import {useMarketText} from "../text";
import ContributionIcons from "./ContributionIcons.vue";
import PluginMark from "./PluginMark.vue";

const props = defineProps<{
    readonly plugin?: CatalogPlugin;
    readonly skeleton?: boolean;
    /** 卡片进入时的错开序号（毫秒数的倍数）；不给就不播入场。 */
    readonly enterStep?: number;
}>();

const t = useMarketText();
const name = computed(() => props.plugin?.displayName ?? props.plugin?.id.slice(props.plugin.id.indexOf(".") + 1) ?? "");
const category = computed(() => {
    const id = props.plugin?.categories[0];
    return MARKET_CATEGORIES.find((entry) => entry.id === id)?.nameZh ?? null;
});
const keywords = computed(() => props.plugin?.keywords.slice(0, 3) ?? []);
</script>

<template>
    <div v-if="skeleton" class="market-card market-card--skeleton" aria-hidden="true" data-market-card-skeleton>
        <Skeleton shape="block" width="44px" height="44px" />
        <div class="market-card__body">
            <Skeleton width="40%" />
            <Skeleton width="30%" />
            <Skeleton width="80%" />
        </div>
    </div>
    <RouterLink
        v-else-if="plugin"
        :to="pluginPath(plugin.id)"
        class="market-card"
        :class="{'market-card--enter': enterStep !== undefined}"
        :style="enterStep !== undefined ? {'--market-enter-step': String(enterStep)} : undefined"
        :aria-label="t('card.open', {name})"
        :data-plugin-card="plugin.id"
    >
        <PluginMark :id="plugin.id" :display-name="plugin.displayName" />
        <div class="market-card__body">
            <div class="market-card__head">
                <span class="market-card__name">{{ name }}</span>
                <span class="market-card__version">{{ plugin.version }}</span>
            </div>
            <div class="market-card__meta">
                <span>{{ plugin.publisher }}</span>
                <template v-if="category">
                    <span aria-hidden="true">·</span>
                    <span>{{ category }}</span>
                </template>
            </div>
            <p class="market-card__desc">{{ plugin.description ?? "" }}</p>
            <div class="market-card__foot">
                <span class="market-card__keywords">
                    <span v-for="keyword in keywords" :key="keyword" class="market-card__keyword">{{ keyword }}</span>
                </span>
                <span class="market-card__right">
                    <ContributionIcons :contributes="plugin.contributes" />
                    <span class="market-card__date">{{ shortDate(plugin.updatedAt) }}</span>
                </span>
            </div>
        </div>
    </RouterLink>
</template>

<style scoped>
/* 条目没有外框，只有底部发丝线；高度写死成轨道，骨架与真实卡片等高。 */
.market-card {
    position: relative;
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
    box-sizing: border-box;
    height: 148px;
    padding: var(--space-4) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
    color: inherit;
    text-decoration: none;
}

/* 悬停时铺一层很轻的纸面，向外多出的部分落在版心边距里：不挪字标、不变高。 */
.market-card:not(.market-card--skeleton)::before {
    content: "";
    position: absolute;
    inset: 4px calc(var(--space-3) * -1);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--page-surface) 76%, transparent);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
    pointer-events: none;
}

.market-card:not(.market-card--skeleton):hover::before,
.market-card:focus-visible::before {
    opacity: 1;
}

.market-card:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
    border-radius: var(--radius-panel);
}

.market-card--enter {
    animation: market-card-enter var(--motion-move) var(--ease-layout) both;
    animation-delay: calc(var(--market-enter-step, 0) * var(--motion-fast) * 0.25);
}

@keyframes market-card-enter {
    from {
        opacity: 0;
        transform: translateY(8px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.market-card--skeleton .market-card__body {
    gap: var(--space-3);
}

.market-card__body {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    height: 100%;
}

.market-card__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
}

.market-card__name {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-card__version {
    flex: none;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.market-card__meta {
    display: flex;
    gap: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-card__desc {
    display: -webkit-box;
    margin: var(--space-2) 0 0;
    overflow: hidden;
    color: var(--text-secondary);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
}

.market-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-top: auto;
}

.market-card__keywords {
    display: flex;
    gap: var(--space-2);
    min-width: 0;
    overflow: hidden;
}

.market-card__keyword {
    flex: none;
    padding: 1px var(--space-2);
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-muted) 12%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.market-card__right {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-card__date {
    font-variant-numeric: tabular-nums;
}

@media (max-width: 720px) {
    .market-card {
        height: 156px;
    }
}
</style>
