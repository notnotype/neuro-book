/**
 * `nbook.history` 的消息目录与取文字的函数（docs/specs/ui/i18n.md 的“目录与键”）：`web/plugins.ts` 的 `builtinPluginCatalogs` 登记目录。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {pluginText} from "nbook/shared/plugin-text";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {descriptor} from "../plugin";

export const historyCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export const historyText = pluginText<typeof zhCN>(descriptor.id);

export type HistoryText = BoundText<typeof zhCN>;

/** 组件里取文字：`const text = useHistoryText();` 然后 `text("window.title")`。 */
export const useHistoryText = (): HistoryText => usePluginText<typeof zhCN>(descriptor.id);
