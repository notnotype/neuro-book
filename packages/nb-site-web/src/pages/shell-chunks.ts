/**
 * 站点外壳与它的“管理”一组的块（w00037 t14 第 1 条）。两处用同一个加载函数：`App.vue` 与 `SiteShell.vue` 把它们包成异步组件，
 * 路由表在 `beforeResolve` 里先等它们加载完（`router.ts`）。所以块加载失败时是那次导航失败、页面停在原处，与路由组件的块一样，
 * 不会画出一个空白的外壳；进外壳的第一帧它们也已经在了。
 */

export const loadSiteShell = () => import("./SiteShell.vue");
export const loadAdminNav = () => import("./admin/AdminNav.vue");
