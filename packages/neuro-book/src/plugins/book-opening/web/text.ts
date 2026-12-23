/** `nbook.book-opening` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）：`web/plugins.ts` 的 `builtinPluginCatalogs` 登记它，随前端构建。 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {BOOK_OPENING_TEXT_NAMESPACE} from "../shared/text";

export const bookOpeningCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

/** 组件里取文字：`const text = useBookOpeningText();`，之后用 `text(键, 参数)`。 */
export const useBookOpeningText = (): ReturnType<typeof usePluginText<typeof zhCN>> => usePluginText<typeof zhCN>(BOOK_OPENING_TEXT_NAMESPACE);
