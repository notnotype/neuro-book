/**
 * `nbook.radar` 的 Vue 挂载宿主（动态按需导入 `.vue`，不在 `.ts` 宿主中直接导入带 DOM 的 `@notnotype/nb-ui/composables`，
 * 避免 `bun test` 解析 `.vue` 报错或后端 `typecheck:backend` 展开前端 DOM 库）：
 * 1. `dashboardPageHost`：主编辑区页面视图 `nbook.radar.dashboard`（IDE 模式与写作场景模式均可无损作为标签页展开）；
 * 2. `sidebarViewHost`：活动栏「扫榜采风」容器内的侧栏导航面板 `nbook.radar.navigator`；
 * 3. `overlayHost`：无打开作品的书架态（`/`）全屏叠层看板 `nbook.radar.overlay`（由 `RadarDashboard.vue` 的 `overlayMode` 承载）。

 * 4. `shelfEntryHost`：书架顶栏的扫榜入口（`projects.shelf-entry`）。
 */

import {defineComponent, h, onMounted, shallowRef} from "vue";
import type {Component, Ref} from "vue";

import type {RadarDashboardController} from "./dashboard-controller";
import RadarDashboard from "./components/RadarDashboard.vue";
import RadarShelfEntry from "./components/RadarShelfEntry.vue";
import RadarSidebarView from "./components/RadarSidebarView.vue";

export function dashboardPageHost(
    controller: RadarDashboardController,
    ensureBootstrapped: () => void,
): Component {
    const controllerRef = shallowRef(controller);
    return defineComponent({
        name: "RadarDashboardPageHost",
        setup() {
            onMounted(() => {
                ensureBootstrapped();
            });
            return () => h(RadarDashboard, {controller: controllerRef, showBackToShelf: false});
        },
    });
}

export function sidebarViewHost(
    controller: RadarDashboardController,
    ensureBootstrapped: () => void,
    actions: {
        readonly onOpenDashboard: (payload?: {platform?: string; watchlistOnly?: boolean}) => void;
        readonly onOpenChannelStatus: () => void;
    },
): Component {
    return defineComponent({
        name: "RadarSidebarViewHost",
        setup() {
            onMounted(() => {
                ensureBootstrapped();
            });
            return () => h(RadarSidebarView, {
                platforms: controller.platforms.value,
                activePlatform: controller.selectedPlatform.value,
                watchlistCount: controller.overviewData.value?.watchlistCount ?? 0,
                onOpenDashboard: actions.onOpenDashboard,
                onOpenChannelStatus: actions.onOpenChannelStatus,
            });
        },
    });
}

export function overlayHost(
    controller: RadarDashboardController,
    overlayOpen: Ref<boolean>,
    ensureBootstrapped: () => void,
): Component {
    const controllerRef = shallowRef(controller);
    return defineComponent({
        name: "RadarBookshelfOverlayHost",
        setup() {
            return () => {
                if (overlayOpen.value) {
                    ensureBootstrapped();
                }
                return h(RadarDashboard, {
                    controller: controllerRef,
                    showBackToShelf: true,
                    overlayMode: true,
                    overlayOpen: overlayOpen.value,
                });
            };
        },
    });
}

export function shelfEntryHost(open: () => void): Component {
    return defineComponent({
        name: "RadarShelfEntryHost",
        setup: () => () => h(RadarShelfEntry, {onOpen: open}),
    });
}
