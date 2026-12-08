/**
 * `nbook.plugins` 的文字引用构造函数，给不在浏览器入口里的声明用（设置项的说明）。目录本身只在浏览器的构建里
 * （`web/text.ts`），这里只取它的类型核对键。
 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

/** 命名空间 = 插件 id；写字面量是因为取 `descriptor` 会成环。 */
export const PLUGINS_TEXT_NAMESPACE = "nbook.plugins";
export const pluginsSharedText = pluginText<typeof zhCN>(PLUGINS_TEXT_NAMESPACE);
