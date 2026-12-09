<script setup lang="ts">
/** 站点版式：顶栏、会话状态行与页脚在换页时常驻，只有中间的内容过渡。 */
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {inject} from "vue";
import {RouterView} from "vue-router";

import {PAGE_SWAP} from "../page-swap";
import PageHost from "./PageHost.vue";
import SessionRail from "./SessionRail.vue";
import SiteFooter from "./SiteFooter.vue";
import SiteHeader from "./SiteHeader.vue";

const pageSwap = inject(PAGE_SWAP);
</script>

<template>
    <div class="novels-site">
        <SiteHeader />
        <SessionRail />
        <main class="novels-site__main">
            <RouterView v-slot="{Component, route}">
                <PageTransition fill @after-leave="pageSwap?.left()">
                    <PageHost :key="String(route.name)" :route="route">
                        <component :is="Component" />
                    </PageHost>
                </PageTransition>
            </RouterView>
        </main>
        <SiteFooter />
    </div>
</template>

<style scoped>
/* 顶栏、状态行、页脚与书库页的内容用同一个版心宽度。 */
.novels-site {
    --novels-shell-width: 1080px;
    --nb-site-top-bar-max-width: var(--novels-shell-width);
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

.novels-site__main {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}
</style>
