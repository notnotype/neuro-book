import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** HTTP 监听、回环/Host/Origin 安全门禁、排空与静态资源托管；仅服务端。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.http",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
