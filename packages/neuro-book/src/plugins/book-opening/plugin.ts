import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {BOOK_OPENING_PLUGIN} from "./shared/contracts";

/**
 * 一起开书（docs/specs/writing/book-opening.md）：书架上的全屏开书仪式，从一片题材星海走到一部落了盘的新作品。浏览器入口把界面交给
 * 书架的 `projects.opening`；服务端入口替它调模型。作品只在最后一步经书架的新建流程写盘，之前的一切都是可改的草稿。
 */
export const descriptor: PluginDescriptor = {
    id: BOOK_OPENING_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
