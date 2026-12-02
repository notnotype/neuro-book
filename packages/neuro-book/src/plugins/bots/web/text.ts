/**
 * `nbook.bots` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：“Bot”页与“调整头像”对话框的文字，bot 不能用的原因（`unavailable-text.ts`，
 * 浏览器入口交给消息视图的联系人也用它）。`web/plugins.ts` 的
 * `builtinPluginCatalogs` 登记它，窗口挂载界面前登记进翻译引擎。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {BOTS_TEXT_NAMESPACE} from "../shared/text";

export const botsCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

/** 组件里取文字：`const t = useBotsPageText();` 然后 `t("page.retry")`。 */
export const useBotsPageText = (): BoundText<typeof zhCN> => usePluginText<typeof zhCN>(BOTS_TEXT_NAMESPACE);
