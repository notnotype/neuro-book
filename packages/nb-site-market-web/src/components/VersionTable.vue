<script setup lang="ts">
/**
 * 详情页的版本表：版本号、收录时刻、大小、sha256（可复制）与状态。已撤下的版本划线并标“已撤下”；命中封禁的版本照样列出，
 * 行下带封禁的范围与公开理由。最新的是 semver 最高的一个（接口按 semver 降序给）。
 */
import type {CatalogVersion} from "@notnotype/nb-site-market-contract/constants";
import {Button, CopyButton} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {byteSize, fullDate} from "../catalog/format";
import {useMarketText} from "../text";

const COLLAPSED_COUNT = 5;
const props = defineProps<{readonly versions: readonly CatalogVersion[]; readonly total: number}>();
const t = useMarketText();

const expanded = ref(false);
const shown = computed(() => (expanded.value ? props.versions : props.versions.slice(0, COLLAPSED_COUNT)));
const hiddenCount = computed(() => props.versions.length - COLLAPSED_COUNT);
/** 最新版本：已收录的最高版本（接口按 semver 降序给，撤下的不算最新）。 */
const latest = computed(() => props.versions.find((version) => version.state === "included")?.version ?? null);
</script>

<template>
    <section class="market-versions" data-block="versions" :aria-label="t('detail.versions')">
        <header class="market-versions__head">
            <h2 class="market-versions__title">{{ t("detail.versions") }}</h2>
            <span class="market-versions__total">{{ t("detail.versionsTotal", {total}) }}</span>
        </header>
        <ul class="market-versions__list">
            <li v-for="version in shown" :key="version.version" class="market-versions__row" :class="{'market-versions__row--withdrawn': version.state === 'withdrawn'}" :data-version-row="version.version" :data-state="version.state">
                <div class="market-versions__main">
                    <span class="market-versions__no">
                        <span class="market-versions__no-text">{{ version.version }}</span>
                        <span v-if="version.version === latest" class="market-versions__badge">{{ t("detail.latestBadge") }}</span>
                    </span>
                    <span class="market-versions__date">{{ fullDate(version.includedAt) }}</span>
                    <span v-if="version.state === 'withdrawn'" class="market-versions__state">{{ t("detail.withdrawn") }}</span>
                    <span v-else class="market-versions__size">{{ byteSize(version.size) }}</span>
                    <span class="market-versions__hash">
                        <code class="market-versions__sha" :title="version.sha256">{{ version.sha256.slice(0, 12) }}</code>
                        <CopyButton :text="version.sha256" icon-only :label="t('detail.copyHash')" />
                    </span>
                </div>
                <p v-for="ban in version.bans" :key="`${ban.versions}-${ban.at}`" class="market-versions__ban" role="note">
                    <span class="i-lucide-ban market-versions__ban-icon" aria-hidden="true" />
                    <span>{{ t("detail.banned") }} · {{ t("detail.banVersions", {versions: ban.versions}) }} · {{ ban.reason }}</span>
                </p>
            </li>
        </ul>
        <p v-if="total > versions.length" class="market-versions__more">{{ t("detail.versionsShown", {shown: versions.length}) }}</p>
        <Button v-if="hiddenCount > 0" variant="ghost" size="sm" :icon-class="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" data-versions-toggle @click="expanded = !expanded">
            {{ expanded ? t("detail.showLess") : t("detail.showAll", {count: versions.length}) }}
        </Button>
    </section>
</template>

<style scoped>
.market-versions__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    padding-bottom: var(--space-2);
    border-bottom: 2px solid var(--text-main);
}

.market-versions__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-normal);
}

.market-versions__total {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.market-versions__list {
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
}

.market-versions__row {
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-versions__main {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) 100px 80px minmax(0, 1fr);
    gap: var(--space-4);
    align-items: center;
    min-height: 28px;
}

.market-versions__no {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-family: var(--font-mono);
    font-weight: var(--weight-medium);
}

.market-versions__row--withdrawn .market-versions__no-text {
    color: var(--text-muted);
    text-decoration: line-through;
}

.market-versions__badge {
    padding: 0 var(--space-2);
    border-radius: var(--radius-inline);
    background: var(--text-main);
    color: var(--bg-main);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}

.market-versions__date,
.market-versions__size {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.market-versions__state {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-versions__hash {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1);
}

.market-versions__sha {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.market-versions__ban {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.market-versions__ban-icon {
    flex: none;
    width: 14px;
    height: 14px;
    margin-top: 1px;
}

.market-versions__more {
    margin: 0 0 var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@media (max-width: 720px) {
    .market-versions__main {
        grid-template-columns: minmax(0, 1fr) auto;
        row-gap: var(--space-1);
    }

    .market-versions__date,
    .market-versions__hash {
        justify-self: end;
    }
}
</style>
