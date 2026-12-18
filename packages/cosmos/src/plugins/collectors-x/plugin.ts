import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** X (Twitter) 纯 HTTP GraphQL 静默采集：加密凭据、For You / Following 双流与强制防风控熔断。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.collectors.x",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
