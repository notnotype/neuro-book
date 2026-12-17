import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 持久化工作流引擎（封装 nb-workflow WorkflowRunner + bun:sqlite 持久端口）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.workflows",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
