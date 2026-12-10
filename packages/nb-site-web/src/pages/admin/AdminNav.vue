<script setup lang="ts">
/**
 * 站点外壳（`../SiteShell.vue`）侧栏里“管理”一组：只给管理员画。单独一个块，跟着它走的是管理面板的文字目录：普通用户打开账号页时
 * 外壳不下载这份目录（`tests/build.test.ts` 守着）。它排在“我的账号”一组下面，晚一拍到时不推动上面的项。
 *
 * `also` 是同属这一项的子页：在那里时这一项也标成当前（问卷的出题页与结果页，w00053 t04 计划 3.4）。当前项由这里按路由名算。
 */

import {SectionNavGroup, SectionNavLink} from "@notnotype/nb-site-shell/shell";
import {useRoute} from "vue-router";

import {useAdminText} from "./text";
import type {AdminTextKey} from "./text";

const t = useAdminText();
const route = useRoute();

const NAV = [
    {route: "admin-dashboard", icon: "i-lucide-chart-line", title: "admin.dashboard.title"},
    {route: "admin-surveys", icon: "i-lucide-clipboard-list", title: "admin.surveys.title", also: ["admin-survey-edit", "admin-survey"]},
    {route: "admin-reports", icon: "i-lucide-bug", title: "admin.reports.title"},
    {route: "admin-messages", icon: "i-lucide-message-square-text", title: "admin.messages.title"},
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
    <SectionNavGroup :label="t('admin.nav')" show-title data-site-nav-group="admin">
        <SectionNavLink
            v-for="item in NAV"
            :key="item.route"
            :to="{name: item.route}"
            :icon="item.icon"
            :label="t(item.title)"
            :current="isCurrent(item)"
            :data-site-admin-nav="item.route"
        />
    </SectionNavGroup>
</template>
