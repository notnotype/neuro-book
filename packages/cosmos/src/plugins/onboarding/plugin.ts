import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 开箱引导：第一阶段收集偏好与凭据（无模型调用），第二阶段自动装配推荐源、默认规则与每日微应用。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.onboarding",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
