<script setup lang="ts">
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {inject} from "vue";
import {RouterView} from "vue-router";

import PageHost from "./layouts/PageHost.vue";
import RouteProgress from "./layouts/RouteProgress.vue";
import {PAGE_SWAP} from "./page-swap";
import {shellKey} from "./router";

const pageSwap = inject(PAGE_SWAP);
</script>

<template>
    <div class="novels-app">
        <RouteProgress />
        <!-- 首次导航完成前没有页面可画；过渡到那时才挂上，所以首屏不淡入。 -->
        <RouterView v-slot="{Component, route}">
            <PageTransition v-if="route.matched.length > 0" fill @after-leave="pageSwap?.left()">
                <PageHost :key="shellKey(route)" :route="route">
                    <component :is="Component" />
                </PageHost>
            </PageTransition>
        </RouterView>
    </div>
</template>

<style scoped>
.novels-app {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}
</style>
