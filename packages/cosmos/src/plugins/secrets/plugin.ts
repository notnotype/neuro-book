import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** Cosmos 本地加密凭据存储（AES-256-GCM v1 + AAD，远程仅暴露存在态）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.secrets",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
