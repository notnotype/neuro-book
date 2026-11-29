/**
 * `nbook.telemetry` 的文字引用构造函数（docs/specs/ui/i18n.md 的“目录与键”）；目录本身只在浏览器的构建里（`web/text.ts`），这里只取
 * 它的类型核对键。
 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

/** 命名空间 = 插件 id；写字面量是因为取 `descriptor` 会成环。 */
export const TELEMETRY_TEXT_NAMESPACE = "nbook.telemetry";
export const telemetryText = pluginText<typeof zhCN>(TELEMETRY_TEXT_NAMESPACE);
