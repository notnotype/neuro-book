import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 个性化信息流、深读详情、每日安全 HTML 简报、词汇微应用与 QQ 话题聚合。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.digest",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
