import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {PRODUCT_VERSION} from "cosmos/shared/product";

/** 研究机器人：基于 cosmos.agent 的会话与工具（检索条目、读写 memory/ 画像、词表与笔记）。 */
export const descriptor: PluginDescriptor = {
    id: "cosmos.research-bot",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
