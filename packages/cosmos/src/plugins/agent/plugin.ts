import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos Agent 内核宿主：基于 @notnotype/nb-harness/kernel + kit/sessions + kit/files/local（memory/ 记忆隔离）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.agent",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
