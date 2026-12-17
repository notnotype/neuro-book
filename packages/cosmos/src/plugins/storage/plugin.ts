import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos SQLite 持久化引擎（WAL + FTS5 + nb-flock 单写保护）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.storage",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
