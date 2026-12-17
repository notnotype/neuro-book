import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 运行实例的结构化诊断与日志；服务端写 JSONL，浏览器写 console。 */
export const descriptor: PluginDescriptor = {
    id: "runtime.diagnostics",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
