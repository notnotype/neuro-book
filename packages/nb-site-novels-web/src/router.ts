import {createRouter, type Router, type RouterHistory} from "vue-router";

import LibraryPage from "./pages/LibraryPage.vue";
import NotFoundPage from "./pages/NotFoundPage.vue";

/**
 * 官方小说站前端路由：
 * - 公开入口 `/` 首屏直入；
 * - 作品页与阅读页、创作工作台、治理台按路由懒加载，严控访客入口 gzip <= 90 KB。
 */
export function createNovelsRouter(history: RouterHistory): Router {
    return createRouter({
        history,
        routes: [
            {path: "/", name: "library", component: LibraryPage},
            {
                path: "/novels/:workId",
                name: "work",
                component: () => import("./pages/WorkDetailPage.vue"),
            },
            {
                path: "/novels/:workId/chapters/:chapterId",
                name: "reader",
                component: () => import("./pages/ReaderPage.vue"),
            },
            {
                path: "/studio",
                name: "studio-home",
                component: () => import("./pages/StudioHomePage.vue"),
            },
            {
                path: "/studio/works/:workId",
                name: "studio-work",
                component: () => import("./pages/StudioWorkPage.vue"),
            },
            {
                path: "/admin",
                name: "admin",
                component: () => import("./pages/AdminModerationPage.vue"),
            },
            {path: "/:pathMatch(.*)*", name: "not-found", component: NotFoundPage},
        ],
        scrollBehavior(_to, _from, savedPosition) {
            return savedPosition ?? {top: 0};
        },
    });
}
