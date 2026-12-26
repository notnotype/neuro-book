/**
 * `nbook.radar` 浏览器入口：绑定 `nbook.radar/radar` 远程服务客户端并作为 `radarBrowserClientKey` 暴露给工作台看板或开书插件。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {descriptor} from "../plugin";
import {radarBrowserClientKey, radarContract} from "../shared/contracts";

export const radarBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        provides: [radarBrowserClientKey],
        activate: (context) => {
            const client = context.remote.use(radarContract);
            return {
                services: [provideService(radarBrowserClientKey, client)],
            };
        },
    })],
};
