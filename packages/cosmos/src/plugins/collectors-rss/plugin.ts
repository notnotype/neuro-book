import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** RSS / Atom / JSON Feed / RSSHub 采集：条件请求、退避、指纹去重入库与无副作用探活。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.collectors.rss",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
