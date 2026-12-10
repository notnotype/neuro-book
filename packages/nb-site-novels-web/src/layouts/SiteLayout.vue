<script setup lang="ts">
/** 站点版式：顶栏、会话状态行、页脚与手机底部标签栏在换页时常驻，只有中间的内容过渡。 */
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {inject} from "vue";
import {RouterView} from "vue-router";

import {PAGE_SWAP} from "../page-swap";
import MobileTabs from "./MobileTabs.vue";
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
                    <component :is="Component" :key="String(route.name)" />
                </PageTransition>
            </RouterView>
        </main>
        <SiteFooter />
        <MobileTabs />
    </div>
</template>

<style scoped>
/*
 * 顶栏、状态行、页脚与首页、搜索、创作中心、管理页的内容用同一个版心宽度与左右边距，各宽度下左缘对齐。边距的三档与断点跟着
 * `SiteTopBar` 里写定的值。
 */
.novels-site {
    --novels-shell-width: 1080px;
    --novels-shell-gutter: 24px;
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

@media (max-width: 960px) {
    .novels-site {
        --novels-shell-gutter: 20px;
    }
}

@media (max-width: 720px) {
    .novels-site {
        --novels-shell-gutter: 16px;
    }
}
</style>
