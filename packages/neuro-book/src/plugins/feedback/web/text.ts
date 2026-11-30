/**
 * `nbook.feedback` 的消息目录与组件里取文字的函数：`web/plugins.ts` 的 `builtinPluginCatalogs` 登记目录，窗口挂载界面前登记进翻译
 * 引擎；文字引用的构造函数在 `shared/text.ts`。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {FEEDBACK_TEXT_NAMESPACE} from "../shared/text";

export const feedbackCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export type FeedbackText = BoundText<typeof zhCN>;

/** 组件里取文字：`const text = useFeedbackText();` 然后 `text("dialog.next")`。 */
export const useFeedbackText = (): FeedbackText => usePluginText<typeof zhCN>(FEEDBACK_TEXT_NAMESPACE);
