<script setup lang="ts">
/**
 * 过渡里的一页。它把 `useRoute()` 与里层 `RouterView` 看到的路由固定为自己拿到的那一个。
 *
 * 换页时旧页要淡出一小会儿，这期间组件还活着。让它看到新地址的话，页面里按 `route.params`、`route.query` 重新取数的监听会拿着别的页
 * 的参数发请求，旧版式里的 `RouterView` 也会换掉正在淡出的内容。换页后 Vue 不再给离开的节点更新属性，`route` 因此停在旧值；留在场上的
 * 页照常随属性更新。
 */
import {computed, provide, shallowReactive} from "vue";
import {routeLocationKey, routerViewLocationKey, START_LOCATION, type RouteLocationNormalizedLoaded} from "vue-router";

const props = defineProps<{route: RouteLocationNormalizedLoaded}>();

const route = computed(() => props.route);
// 照 vue-router 安装时给 `useRoute()` 的做法：一个对象，逐个字段取当前值。
const view = {} as RouteLocationNormalizedLoaded;
for (const key of Object.keys(START_LOCATION) as (keyof RouteLocationNormalizedLoaded)[]) {
    Object.defineProperty(view, key, {enumerable: true, get: () => route.value[key]});
}
provide(routerViewLocationKey, route);
provide(routeLocationKey, shallowReactive(view));
</script>

<template>
    <div class="novels-page">
        <slot />
    </div>
</template>

<style scoped>
.novels-page {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}
</style>
