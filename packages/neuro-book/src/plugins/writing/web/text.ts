/** `nbook.writing` 的消息目录与组件里取文字的函数（docs/specs/ui/i18n.md 的“目录与键”）；引用的构造函数在 `shared/text.ts`。 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {WRITING_TEXT_NAMESPACE} from "../shared/text";

export const writingCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export const useWritingText = (): BoundText<typeof zhCN> => usePluginText<typeof zhCN>(WRITING_TEXT_NAMESPACE);
