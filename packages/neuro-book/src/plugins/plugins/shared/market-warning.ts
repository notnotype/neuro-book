/**
 * 添加第三方市场前给用户看的警告（docs/specs/runtime/plugin-marketplace.md 输出 2）：插件页的对话框与命令行是同一句话。
 * 文字只写在消息目录里：界面用 `marketWarningRef` 按当前语言翻译，命令行没有翻译引擎、只有中文，直接取源语言目录的这一条。
 */

import type {TextRef} from "@notnotype/nb-ui/text";

import zhCN from "../locales/zh-CN.json";
import {pluginsSharedText} from "./text";

/** 命令行用的警告文字（源语言）。 */
export const MARKET_WARNING: string = zhCN.market.warning;

/** 界面用的警告文字引用；经远程合同 `nbook.plugins/markets` 的 `list` 交给窗口。 */
export const marketWarningRef = (): TextRef => pluginsSharedText("market.warning");
