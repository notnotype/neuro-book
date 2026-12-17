import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 非敏感设置存储（使用 nb-file-lock 原子加锁替换）与远程同步。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.settings",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
