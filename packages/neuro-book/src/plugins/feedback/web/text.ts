/**
 * `nbook.feedback` 的消息目录：`web/plugins.ts` 的 `builtinPluginCatalogs` 登记目录，窗口挂载界面前登记进翻译引擎；文字引用的构造函数
 * 在 `shared/text.ts`。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";

export const feedbackCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};
