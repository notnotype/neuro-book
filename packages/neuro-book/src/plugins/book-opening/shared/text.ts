/**
 * `nbook.book-opening` 的文字引用构造函数（docs/specs/ui/i18n.md 的“目录与键”）。命名空间写字面量而不取 `descriptor.id`，免得与
 * `plugin.ts` 成环；与插件 id 的一致由 `locales.test.ts` 核对。
 */

import {pluginText} from "nbook/shared/plugin-text";
import type {CatalogKey} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const BOOK_OPENING_TEXT_NAMESPACE = "nbook.book-opening";
export const bookOpeningText = pluginText<typeof zhCN>(BOOK_OPENING_TEXT_NAMESPACE);

export type BookOpeningTextKey = CatalogKey<typeof zhCN>;
