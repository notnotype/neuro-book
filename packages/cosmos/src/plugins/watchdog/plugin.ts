import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 群异动监护：规则匹配、告警与处理 API、SSE 推送、QQ 回推与 SMTP 邮件双通道通知。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.watchdog",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
