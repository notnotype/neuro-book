import {createRouter, START_LOCATION, type Router, type RouterHistory} from "vue-router";

import type {PageSwap} from "./page-swap";

/**
 * 页面一律按需加载：访客入口有体积上限（`tests/build.test.ts`）。路由名同时是过渡的页面键（`layouts/SiteLayout.vue`），
 * 同名之间只改参数或查询串，不过渡。插件 id 含点，详情页用 `:publisher/:name` 两段（服务端对末段带扩展名的缺失路径回 404，一段写法会被它拦下）。
 */
export function createMarketRouter(history: RouterHistory, pageSwap: PageSwap): Router {
    return createRouter({
        history,
        routes: [
            {
                path: "/",
                component: () => import("./layouts/SiteLayout.vue"),
                children: [
                    {path: "", name: "home", component: () => import("./pages/HomePage.vue")},
                    {path: "categories", name: "categories", component: () => import("./pages/CategoriesPage.vue")},
                    {path: "plugins", name: "plugins", component: () => import("./pages/PluginsPage.vue")},
                    {path: "plugins/:publisher/:name", name: "plugin-detail", component: () => import("./pages/PluginDetailPage.vue")},
                    {path: "publishers/:name", name: "publisher", component: () => import("./pages/PublisherPage.vue")},
                    {
                        path: "console",
                        component: () => import("./layouts/AccountLayout.vue"),
                        meta: {area: "console"},
                        children: [
                            {path: "", name: "console", component: () => import("./pages/ConsolePage.vue")},
                            {path: "plugins/:publisher/:name", name: "console-plugin", component: () => import("./pages/ConsolePluginPage.vue")},
                        ],
                    },
                    {
                        path: "admin",
                        component: () => import("./layouts/AccountLayout.vue"),
                        meta: {area: "admin"},
                        children: [
                            {
                                path: "",
                                component: () => import("./admin/AdminLayout.vue"),
                                children: [
                                    {path: "", name: "admin", component: () => import("./admin/QueuePage.vue")},
                                    {path: "plugins", name: "admin-plugins", component: () => import("./admin/LookupPage.vue")},
                                    {path: "featured", name: "admin-featured", component: () => import("./admin/FeaturedPage.vue")},
                                    {path: "bans", name: "admin-bans", component: () => import("./admin/BansPage.vue")},
                                    {path: "publishers", name: "admin-publishers", component: () => import("./admin/PublishersPage.vue")},
                                    {path: "delisted", name: "admin-delisted", component: () => import("./admin/DelistedPage.vue")},
                                    {path: "problems", name: "admin-problems", component: () => import("./admin/ProblemsPage.vue")},
                                    {path: "name-alerts", name: "admin-name-alerts", component: () => import("./admin/NameAlertsPage.vue")},
                                    {path: "audit", name: "admin-audit", component: () => import("./admin/AuditPage.vue")},
                                ],
                            },
                        ],
                    },
                    {path: ":pathMatch(.*)*", name: "not-found", component: () => import("./pages/NotFoundPage.vue")},
                ],
            },
        ],
        scrollBehavior(to, from, savedPosition) {
            pageSwap.cancel();
            const target = savedPosition ?? {top: 0};
            // 同一个页面里只换参数或查询串：不等过渡。
            return from === START_LOCATION || to.name === from.name ? target : pageSwap.afterLeave(target);
        },
    });
}
