/** `nbook.mcp-server` 的文字引用构造函数（docs/specs/ui/i18n.md 的“目录与键”）；命名空间与插件 id 一致由 `locales.test.ts` 核对。 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const MCP_SERVER_TEXT_NAMESPACE = "nbook.mcp-server";
export const mcpServerText = pluginText<typeof zhCN>(MCP_SERVER_TEXT_NAMESPACE);
