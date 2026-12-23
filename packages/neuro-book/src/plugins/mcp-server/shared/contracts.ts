/** MCP 入口的地址（docs/specs/agent/mcp-server.md）：服务端的路由、`nbook mcp` 的转发与设置页生成的配置都用这一份。 */

/** 应用 HTTP 端口上的完整路径。 */
export const MCP_ENDPOINT_PATH = "/api/nbook.mcp-server/mcp";

/** 地址没写 `client` 时的客户端名。 */
export const DEFAULT_CLIENT = "mcp";

/** 等一次写入被批准最长 5 分钟（agent/external.md 输出 18），外部 Agent 的工具超时要比它长。 */
export const TOOL_TIMEOUT_SECONDS = 360;

/**
 * 一条连接的地址：`origin` 形如 `http://127.0.0.1:3000`；`project` 是作品的 id、短名或目录的绝对路径。`discovered`：作品是命令行从工作
 * 目录里认出来的，没登记时当没有绑定，不当失败。
 */
export function mcpUrl(origin: string, options: {readonly client?: string; readonly project?: string | null; readonly discovered?: boolean} = {}): string {
    const url = new URL(MCP_ENDPOINT_PATH, origin);
    if (options.client !== undefined) url.searchParams.set("client", options.client);
    if (options.project !== undefined && options.project !== null) url.searchParams.set("project", options.project);
    if (options.discovered === true) url.searchParams.set("discovered", "1");
    return url.href;
}
