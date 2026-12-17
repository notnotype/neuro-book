import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 双轨 parse5 安全 HTML 校验（简报沙箱 AST 校验 + 不可信 RSS HTML 结构化清洗）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.safe-html",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
