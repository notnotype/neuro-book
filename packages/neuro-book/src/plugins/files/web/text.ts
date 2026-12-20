/**
 * `nbook.files` 的消息目录：`web/plugins.ts` 的 `builtinPluginCatalogs` 登记。文件失败的文字由 `web/files-failure-text.ts` 按码取，本插件
 * 自己没有界面。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";

export const filesCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};
