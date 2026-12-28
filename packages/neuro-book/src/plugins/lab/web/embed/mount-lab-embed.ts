/**
 * Lab 裸舞台轻量挂载入口（仅在开发模式 `/lab?embed=1` 由 `web/development-plugins.ts` 动态调用）。
 * 跳过工作台与 4218 RPC，只建立 Vue 根、文字端口与最小内存路由，把 `LabEmbedStage.vue` 挂进 `#app`。
 */

import {createApp, type App} from "vue";
import {createMemoryHistory, createRouter} from "vue-router";

import LabEmbedStage from "./LabEmbedStage.vue";

export interface MountLabEmbedOptions {
    readonly container: HTMLElement;
    /** 注入宿主文字端口（由 `web/development-plugins.ts` 经 `provideAppHostText` 提供）。 */
    readonly provideText: <T>(app: App<T>) => App<T>;
}

export function mountLabEmbed(options: MountLabEmbedOptions): App<Element> {
    // 嵌入态舞台允许文档自然伸缩，避免根容器高度锁死在 100% 导致外层测高读偏。
    document.documentElement.style.height = "auto";
    document.body.style.height = "auto";
    document.body.style.margin = "0";
    options.container.style.height = "auto";

    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{path: "/:pathMatch(.*)*", component: LabEmbedStage}],
    });
    const app = options.provideText(createApp(LabEmbedStage)).use(router);
    app.mount(options.container);
    return app;
}
