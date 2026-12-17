import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 受控媒体本地缓存与只读代理：防盗链图拉取入库与按 mediaId 安全读取，严禁开放任意 URL 代理。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.media",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
