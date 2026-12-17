import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 模型服务：直接装配 @notnotype/nb-models/core 与 @notnotype/nb-harness/models。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.models",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
