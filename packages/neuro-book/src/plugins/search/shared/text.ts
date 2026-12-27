/**
 * `nbook.search` 前后端共用的文字引用（docs/specs/ui/i18n.md）。
 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const SEARCH_TEXT_NAMESPACE = "nbook.search";

export const searchText = pluginText<typeof zhCN>(SEARCH_TEXT_NAMESPACE);
