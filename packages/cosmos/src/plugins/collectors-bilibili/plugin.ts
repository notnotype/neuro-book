import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** B 站纯 HTTP WBI 采集与页内二维码扫码登录：零浏览器弹窗，本机与服务器完全同构。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.collectors.bilibili",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
