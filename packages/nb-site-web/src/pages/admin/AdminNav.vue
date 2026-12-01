<script setup lang="ts">
/**
 * 站点外壳（`../SiteShell.vue`）侧栏里“管理”一组：只给管理员画。单独一个块，跟着它走的是管理面板的文字目录：普通用户打开账号页时
 * 外壳不下载这份目录（`tests/build.test.ts` 守着）。它排在“我的账号”一组下面，晚一拍到时不推动上面的项。
 *
 * `also` 是同属这一项的子页：在那里时这一项也标成当前（问卷的出题页与结果页，w00053 t04 计划 3.4）。RouterLink 自己只在地址完全
 * 相同时标 `aria-current`，所以当前项由这里按路由名算，覆盖它的那一份。
 */

import {RouterLink, useRoute} from "vue-router";

import {useAdminText} from "./text";
import type {AdminTextKey} from "./text";

const t = useAdminText();
const route = useRoute();

const NAV = [
    {route: "admin-dashboard", icon: "i-lucide-chart-line", title: "admin.dashboard.title"},
    {route: "admin-surveys", icon: "i-lucide-clipboard-list", title: "admin.surveys.title", also: ["admin-survey-edit", "admin-survey"]},
    {route: "admin-users", icon: "i-lucide-users", title: "admin.users.title"},
    {route: "admin-codes", icon: "i-lucide-ticket", title: "admin.codes.title"},
    {route: "admin-clients", icon: "i-lucide-key-round", title: "admin.clients.title"},
    {route: "admin-audit", icon: "i-lucide-scroll-text", title: "admin.audit.title"},
] as const satisfies readonly {route: string; icon: string; title: AdminTextKey; also?: readonly string[]}[];

function isCurrent(item: (typeof NAV)[number]): boolean {
    const name = route.name;
    if (typeof name !== "string") return false;
    return name === item.route || ("also" in item && (item.also as readonly string[]).includes(name));
}
</script>

<template>
    <div class="site-nav-group" role="group" aria-labelledby="site-nav-admin" data-site-nav-group="admin">
        <div id="site-nav-admin" class="site-nav-group__title">{{ t("admin.nav") }}</div>
        <RouterLink v-for="item in NAV" :key="item.route" :to="{name: item.route}" class="site-nav-item nb-ui-focus-ring-inset" :data-site-admin-nav="item.route" :aria-current="isCurrent(item) ? 'page' : undefined">
            <span :class="[item.icon, 'site-nav-item__icon']" aria-hidden="true" />
            <span class="site-nav-item__label">{{ t(item.title) }}</span>
        </RouterLink>
    </div>
</template>
