/**
 * `nbook.markdown` 写在声明里的文字引用。放在 `shared/` 是因为设置声明三个位置都要登记；目录本身只在浏览器的构建里（`web/text.ts`），
 * 这里只取它的类型核对键。
 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

/** 命名空间就是插件 id；写字面量是因为取 `descriptor` 会成环。 */
export const markdownRef = pluginText<typeof zhCN>("nbook.markdown");
