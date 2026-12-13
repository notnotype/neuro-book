<script setup lang="ts">
import {RouterView} from "vue-router";

import {useAppContext} from "./app-context";
import RouteProgress from "./layouts/RouteProgress.vue";

const ctx = useAppContext();
</script>

<template>
    <!-- `data-session` 给浏览器场景读会话状态；页面上的会话格是 `data-market-session`。 -->
    <div class="market-app" :data-session="ctx.sessionState.value">
        <RouteProgress />
        <!-- 所有页面都套站点版式（`layouts/SiteLayout.vue`），换页过渡在版式里做。 -->
        <RouterView />
    </div>
</template>

<style scoped>
.market-app {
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
