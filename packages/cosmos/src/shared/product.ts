/**
 * Cosmos 产品身份常量与平台档案（`nb-runtime` 插件隔离策略）。
 */

import type {PluginPlatform} from "@notnotype/nb-runtime/plugins";

export const PRODUCT_NAME = "Cosmos";
export const PRODUCT_VERSION = "0.1.0";
export const BUN_ENGINE = ">=1.4.4";

export const COSMOS_PLATFORM: PluginPlatform = {
    engine: "cosmos",
    reservedPublishers: ["cosmos"],
};
