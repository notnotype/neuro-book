/**
 * `nbook.export` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：由 `web/plugins.ts` 的 `builtinPluginCatalogs` 登记进翻译引擎。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {EXPORT_TEXT_NAMESPACE} from "../shared/text";

export const exportCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export const useExportText = (): ReturnType<typeof usePluginText<typeof zhCN>> => usePluginText<typeof zhCN>(EXPORT_TEXT_NAMESPACE);
