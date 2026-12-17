import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 统一出站网络选路（封装 nb-host/network createEgress，强制回环绕过代理）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.network",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
