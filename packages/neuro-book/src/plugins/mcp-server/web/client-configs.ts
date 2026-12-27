/**
 * 设置页给用户复制的接入配置（docs/specs/agent/mcp-server.md 输出 12）：Codex 写进 `config.toml` 的一段，Antigravity CLI 与 Claude Code
 * 在终端运行的一条命令。两种连法：直连应用的地址，或经 `nbook mcp` 转发。
 */

import {mcpUrl, TOOL_TIMEOUT_SECONDS} from "../shared/contracts";

export type Connection = "address" | "command";
export type ClientId = "codex" | "antigravity" | "claude-code";

export interface ConfigInput {
    readonly client: ClientId;
    readonly connection: Connection;
    /** 应用此刻的来源，形如 `http://127.0.0.1:4217`。 */
    readonly origin: string;
    /** 绑定的作品 id；不绑为 null。 */
    readonly project: string | null;
    /** 当前服务使用非缺省状态根时传入其目录，生成带 `--state-root` 的命令；缺省根为 null 或省略。 */
    readonly stateRoot?: string | null;
}

/** 外部 Agent 那边显示的服务名。 */
const SERVER_NAME = "neurobook";

/** TOML 的基本字符串与 JSON 字符串的转义相同。 */
const quoted = (value: string): string => JSON.stringify(value);

/**
 * 终端命令（Antigravity CLI、Claude Code）粘贴进终端运行时的参数转义：
 * - 常规标志、UUID 与无空白 POSIX 路径保持裸词；
 * - 仅含空白或单个反斜杠的路径（含常见 Windows 路径 `C:\Users\Alice Smith\...`）用双引号包住，兼顾 POSIX sh、PowerShell 与 cmd.exe；
 * - 含 `$`、反引号、引号或连续反斜杠的 POSIX 路径按标准 POSIX 单引号（`'` -> `'\''`）闭合，防止终端展开变量或命令替换。
 */
function shellArg(value: string): string {
    if (value !== "" && /^[A-Za-z0-9_./:@=-]+$/u.test(value)) return value;
    if (value !== "" && /^[A-Za-z0-9_./:@=\\ -]+$/u.test(value) && !value.includes("\\\\")) {
        return `"${value}"`;
    }
    return `'${value.replaceAll("'", "'\\''")}'`;
}

export function clientConfig({client, connection, origin, project, stateRoot}: ConfigInput): string {
    const url = mcpUrl(origin, {client, project});
    const rootArgs = stateRoot !== undefined && stateRoot !== null && stateRoot !== "" ? ["--state-root", stateRoot] : [];
    const args = [...rootArgs, "mcp", "--client", client, ...(project === null ? [] : ["--project", project])];
    if (client === "codex") {
        return [
            `[mcp_servers.${SERVER_NAME}]`,
            ...(connection === "address" ? [`url = ${quoted(url)}`] : [`command = "nbook"`, `args = [${args.map(quoted).join(", ")}]`]),
            // Codex 缺省等 60 秒就放弃，短于等用户批准的 5 分钟。
            `tool_timeout_sec = ${String(TOOL_TIMEOUT_SECONDS)}`,
            // 写入由 NeuroBook 的审批卡把关，Codex 那边不再问一次；不带这项时 `codex exec`（审批为 never）一律不调没标只读的工具，
            // 写入工具到不了 NeuroBook。开发者 2026-12-22 定（w00072 事项 68）。
            `default_tools_approval_mode = "approve"`,
        ].join("\n");
    }
    if (client === "antigravity") {
        // `agy mcp add` 要求 flags 全部放在 `<name>` 前面；带 `-` 参数的命令前用 `--` 分隔。
        return connection === "address"
            ? `agy mcp add --type http ${SERVER_NAME} "${url}"`
            : `agy mcp add ${SERVER_NAME} -- nbook ${args.map(shellArg).join(" ")}`;
    }
    // 地址里的值都经过百分号编码，作品 id 是 UUID：双引号在各种终端里都够用。`--scope user`：在哪个目录运行都算数。
    return connection === "address"
        ? `claude mcp add --scope user --transport http ${SERVER_NAME} "${url}"`
        : `claude mcp add --scope user ${SERVER_NAME} -- nbook ${args.map(shellArg).join(" ")}`;
}
