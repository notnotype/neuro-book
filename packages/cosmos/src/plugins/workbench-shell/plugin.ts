import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 工作台壳层：后端提供状态/种子信息流与 SSE，浏览器提供可插拔信息流壳层与 R6-A 精读弹层。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.workbench-shell",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
