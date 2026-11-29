import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {TELEMETRY_PLUGIN, telemetryMetrics, telemetrySettings} from "./shared/contracts";

/**
 * 遥测（docs/specs/telemetry/client.md）：告诉用户会发什么、让用户决定发不发，按 docs/specs/telemetry/protocol.md 把每日上报、在线心跳与
 * 立即事件发给官方站的统计模块。
 *
 * 现在只有顶层声明（三个设置与两个指标），没有入口，所以 `locations` 为空：宿主照样在每个运行位置登记这些声明
 * （`definitionAt`）。服务端的发送器与窗口里的告知、设置页加进来时，在这里写上对应的运行位置。
 */
export const descriptor: PluginDescriptor = {
    id: TELEMETRY_PLUGIN,
    version: PRODUCT_VERSION,
    locations: [],
    contributions: [...telemetrySettings.contributions, ...telemetryMetrics],
};
