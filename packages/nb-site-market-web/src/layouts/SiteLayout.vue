<script setup lang="ts">
/** 站点版式：顶栏、会话状态行与页脚在换页时常驻，只有中间的内容过渡。 */
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {inject} from "vue";
import {RouterView} from "vue-router";

import {PAGE_SWAP} from "../page-swap";
import SessionRail from "./SessionRail.vue";
import SiteFooter from "./SiteFooter.vue";
import SiteHeader from "./SiteHeader.vue";

const pageSwap = inject(PAGE_SWAP);
</script>

<template>
    <div class="market-site">
        <SiteHeader />
        <SessionRail />
        <main class="market-site__main">
            <RouterView v-slot="{Component, route}">
                <PageTransition fill @after-leave="pageSwap?.left()">
                    <component :is="Component" :key="String(route.name)" />
                </PageTransition>
            </RouterView>
        </main>
        <SiteFooter />
    </div>
</template>

<style scoped>
/* 顶栏、状态行、页脚与各页内容用同一个版心宽度与左右边距，各宽度下左缘对齐。 */
.market-site {
    --market-shell-width: 1080px;
    --market-shell-gutter: 24px;
    --nb-site-top-bar-max-width: var(--market-shell-width);
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

.market-site__main {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

@media (max-width: 960px) {
    .market-site {
        --market-shell-gutter: 20px;
    }
}

@media (max-width: 720px) {
    .market-site {
        --market-shell-gutter: 16px;
    }
}
</style>
