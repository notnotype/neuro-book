import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

/**
 * 对外的 MCP 服务端（docs/specs/agent/mcp-server.md）：Codex、Claude Code 这类外部 Agent 连上正在运行的 NeuroBook，用开放的工具读写作品。
 * 只做 MCP 与 `nbook.agent` 的外部调用服务之间的翻译。`nbook.mcp` 这个 id 留给 MCP 客户端插件（NeuroBook 去连别人的 MCP 服务）。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.mcp-server",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
