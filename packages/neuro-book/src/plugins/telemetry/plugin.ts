import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {TELEMETRY_PLUGIN, telemetryMetrics, telemetrySettings} from "./shared/contracts";

/**
 * 遥测（docs/specs/telemetry/client.md）：告诉用户会发什么、让用户决定发不发，按 docs/specs/telemetry/protocol.md 把每日上报、在线心跳与
 * 立即事件发给官方站的统计模块。
 *
 * 服务端入口是发送器（`backend/plugin.ts`）；窗口入口（`web/plugin.ts`）报告用户操作，之后还有告知与设置页。
 */
export const descriptor: PluginDescriptor = {
    id: TELEMETRY_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [...telemetrySettings.contributions, ...telemetryMetrics],
};
