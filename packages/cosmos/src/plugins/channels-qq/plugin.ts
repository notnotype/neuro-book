import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** QQ（OneBot 11，本机 LLBot）渠道：群消息拉取与接收、群与私聊推送、探活；群号与令牌只存 `cosmos.secrets`。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.channels.qq",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
