<script setup lang="ts">
/** 管理区的版式：左侧九个分区的导航（窄屏变成顶部可横向滚动的一条），右侧是分区内容。 */
import {computed} from "vue";
import {RouterLink, RouterView, useRoute} from "vue-router";

import {useMarketText, type MarketTextKey} from "../text";

const t = useMarketText();
const route = useRoute();

const SECTIONS = [
    {id: "queue", path: "/admin", label: "admin.nav.queue", icon: "i-lucide-inbox"},
    {id: "plugins", path: "/admin/plugins", label: "admin.nav.plugins", icon: "i-lucide-search"},
    {id: "featured", path: "/admin/featured", label: "admin.nav.featured", icon: "i-lucide-star"},
    {id: "bans", path: "/admin/bans", label: "admin.nav.bans", icon: "i-lucide-ban"},
    {id: "publishers", path: "/admin/publishers", label: "admin.nav.publishers", icon: "i-lucide-users"},
    {id: "delisted", path: "/admin/delisted", label: "admin.nav.delisted", icon: "i-lucide-package-x"},
    {id: "problems", path: "/admin/problems", label: "admin.nav.problems", icon: "i-lucide-triangle-alert"},
    {id: "name-alerts", path: "/admin/name-alerts", label: "admin.nav.nameAlerts", icon: "i-lucide-spell-check"},
    {id: "audit", path: "/admin/audit", label: "admin.nav.audit", icon: "i-lucide-scroll-text"},
] as const satisfies readonly {id: string; path: string; label: MarketTextKey; icon: string}[];

const current = computed(() => SECTIONS.find((section) => section.path === route.path)?.id ?? "queue");
</script>

<template>
    <div class="market-admin" data-market-page="admin">
        <nav class="market-admin__nav" :aria-label="t('admin.navLabel')">
            <RouterLink v-for="section in SECTIONS" :key="section.id" :to="section.path" class="market-admin__link" :class="{'market-admin__link--active': current === section.id}" :aria-current="current === section.id ? 'page' : undefined" :data-admin-nav="section.id">
                <span :class="section.icon" aria-hidden="true" />
                <span>{{ t(section.label) }}</span>
            </RouterLink>
        </nav>
        <div class="market-admin__body" :data-admin-section="current">
            <RouterView />
        </div>
    </div>
</template>

<style scoped>
.market-admin {
    display: grid;
    grid-template-columns: 180px minmax(0, 1fr);
    gap: var(--space-7);
    align-items: start;
}

.market-admin__nav {
    position: sticky;
    top: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.market-admin__link {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    color: var(--text-muted);
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.market-admin__link:hover {
    background: var(--page-surface);
    color: var(--text-main);
}

.market-admin__link--active {
    background: var(--page-surface);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.market-admin__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
}

@media (max-width: 960px) {
    .market-admin {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-4);
    }

    .market-admin__nav {
        position: static;
        flex-direction: row;
        overflow-x: auto;
        padding-bottom: var(--space-2);
        border-bottom: var(--border-w) solid var(--page-rule);
    }

    .market-admin__link {
        flex: none;
        white-space: nowrap;
    }
}
</style>
