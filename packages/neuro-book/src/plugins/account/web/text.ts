/** `nbook.account` 的消息目录与组件里取文字的函数（同 `plugins/desktop/web/text.ts`）：`web/plugins.ts` 登记目录。 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {ACCOUNT_TEXT_NAMESPACE} from "../shared/text";

export const accountCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

/** 组件里取文字：`const text = useAccountText();`，之后用 `text(键, 参数)`。 */
export const useAccountText = (): ReturnType<typeof usePluginText<typeof zhCN>> => usePluginText<typeof zhCN>(ACCOUNT_TEXT_NAMESPACE);
