/** `nbook.mcp-server` 的消息目录与组件里取文字的函数：`web/plugins.ts` 登记目录。 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {MCP_SERVER_TEXT_NAMESPACE} from "../shared/text";

export const mcpServerCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

/** 组件里取文字：`const text = useMcpServerText();`，之后用 `text(键, 参数)`。 */
export const useMcpServerText = (): BoundText<typeof zhCN> => usePluginText<typeof zhCN>(MCP_SERVER_TEXT_NAMESPACE);
