import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {INLINE_AI_PLUGIN} from "./shared/contracts";

/**
 * 正文里的 AI（docs/specs/workbench/inline-ai.md）：选中一段改写、在文末接着写。服务端入口调模型，浏览器入口把它与作者选的辅助程度、
 * 剧情插件给的本章参考一起交给正文编辑器。每部作品一场对话，是归本插件的后台 Agent 会话，不进会话列表。画在稿纸上的部分在 `nbook.markdown`。
 */
export const descriptor: PluginDescriptor = {
    id: INLINE_AI_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
