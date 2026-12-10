import {createRouter, START_LOCATION, type RouteLocationNormalizedLoaded, type Router, type RouterHistory} from "vue-router";

import type {PageSwap} from "./page-swap";

declare module "vue-router" {
    interface RouteMeta {
        /** 不套站点版式（顶栏、会话状态行、页脚）：阅读器与写作工作台。 */
        immersive?: boolean;
    }
}

/** 最外层过渡认哪两次算两页：套站点版式的页面之间版式常驻，只换里面的内容。 */
export function shellKey(route: RouteLocationNormalizedLoaded): string {
    return route.meta.immersive === true ? String(route.name) : "site";
}

/**
 * 页面一律按需加载：访客入口有体积上限（`tests/build.test.ts`）。路由名同时是过渡的页面键（`App.vue`、`layouts/SiteLayout.vue`），
 * 同名之间只改参数或查询串，不过渡。
 */
export function createNovelsRouter(history: RouterHistory, pageSwap: PageSwap): Router {
    const library = () => import("./pages/LibraryPage.vue");
    return createRouter({
        history,
        routes: [
            {
                path: "/",
                component: () => import("./layouts/SiteLayout.vue"),
                children: [
                    {path: "", name: "library", component: library},
                    {path: "search", name: "search", component: library},
                    {path: "novels/:workId", name: "work", component: () => import("./pages/WorkDetailPage.vue")},
                    {path: "authors/:username", name: "author", component: () => import("./pages/AuthorPage.vue")},
                    {path: "me", redirect: "/me/profile"},
                    // 五节同一个路由名：换节时 `MePage` 不重建，节间过渡在页内做。节名写进路径正则，别的写法落到 not-found。
                    {path: "me/:section(profile|shelf|history|comments|settings)", name: "me", component: () => import("./pages/MePage.vue")},
                    {path: "studio", name: "studio-home", component: () => import("./pages/StudioHomePage.vue")},
                    {path: "admin", name: "admin", component: () => import("./pages/AdminModerationPage.vue")},
                    {path: ":pathMatch(.*)*", name: "not-found", component: () => import("./pages/NotFoundPage.vue")},
                ],
            },
            {
                path: "/novels/:workId/chapters/:chapterId",
                name: "reader",
                meta: {immersive: true},
                component: () => import("./pages/ReaderPage.vue"),
            },
            {
                path: "/studio/works/:workId",
                name: "studio-work",
                meta: {immersive: true},
                component: () => import("./pages/StudioWorkPage.vue"),
            },
        ],
        scrollBehavior(to, from, savedPosition) {
            pageSwap.cancel();
            // 页内只去掉筛选条件的替换（`LibraryPage` 的“清除筛选”）不滚。
            if (savedPosition === null && history.state.keepScroll === true) return false;
            const target = savedPosition ?? {top: 0};
            // 用户中心换节同路由名但页内有过渡，跟换页一样等旧的一节淡完再滚。
            const sameInPlace = to.name === from.name && !(to.name === "me" && to.params.section !== from.params.section);
            return from === START_LOCATION || sameInPlace ? target : pageSwap.afterLeave(target);
        },
    });
}
