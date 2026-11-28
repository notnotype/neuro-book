/**
 * `nbook.stats` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）与组件里取文字的函数：指标的名称与说明、统计视图与设置里“统计”页的
 * 文字。`web/plugins.ts` 的 `builtinPluginCatalogs` 登记目录，窗口挂载界面前登记进翻译引擎，命名空间是插件 id；文字引用的构造函数在
 * `shared/text.ts`。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {STATS_TEXT_NAMESPACE} from "../shared/text";

export const statsCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export type StatsText = BoundText<typeof zhCN>;

/** 组件里取文字：`const text = useStatsText();` 然后 `text("page.retry")`。 */
export const useStatsText = (): StatsText => usePluginText<typeof zhCN>(STATS_TEXT_NAMESPACE);
