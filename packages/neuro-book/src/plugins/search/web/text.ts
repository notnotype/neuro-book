/**
 * `nbook.search` 的浏览器消息目录与组件翻译函数（docs/specs/ui/i18n.md）。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {descriptor} from "../plugin";
import {SEARCH_TEXT_NAMESPACE, searchText} from "../shared/text";

export {SEARCH_TEXT_NAMESPACE, searchText};

export const searchCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export type SearchText = BoundText<typeof zhCN>;

export const useSearchText = (): SearchText => usePluginText<typeof zhCN>(descriptor.id);
