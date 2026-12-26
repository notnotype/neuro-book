/**
 * 设置页给出的接入配置（docs/specs/agent/mcp-server.md 输出 12）：Codex 那段用真的 TOML 解析器读回，Claude Code 那条按 shell 的
 * 引号规则拆成参数，核对外部 Agent 拿到的是哪个地址、哪条命令。
 */

import {describe, expect, it} from "bun:test";

import {MCP_ENDPOINT_PATH, TOOL_TIMEOUT_SECONDS} from "../shared/contracts";
import {clientConfig} from "./client-configs";

const ORIGIN = "http://127.0.0.1:4217";
const PROJECT = "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90";

/** 只认这里会出现的写法：空白分隔，双引号包住的一段算一个参数。 */
function shellWords(line: string): string[] {
    return [...line.matchAll(/"([^"]*)"|(\S+)/gu)].map((match) => match[1] ?? match[2]!);
}

describe("Codex 的配置", () => {
    it("直连：服务名 neurobook，地址带客户端名与作品，工具超时长过审批等待，工具调用不在 Codex 里另问", () => {
        const parsed = Bun.TOML.parse(clientConfig({client: "codex", connection: "address", origin: ORIGIN, project: PROJECT})) as {mcp_servers: Record<string, Record<string, unknown>>};
        const server = parsed.mcp_servers["neurobook"]!;
        const url = new URL(server["url"] as string);
        expect(url.origin + url.pathname).toBe(ORIGIN + MCP_ENDPOINT_PATH);
        expect(Object.fromEntries(url.searchParams)).toEqual({client: "codex", project: PROJECT});
        expect(server["tool_timeout_sec"]).toBe(TOOL_TIMEOUT_SECONDS);
        expect(server["default_tools_approval_mode"]).toBe("approve");
        expect(server["command"]).toBeUndefined();
    });

    it("经 nbook 命令：不指定作品时参数里没有 --project", () => {
        const parsed = Bun.TOML.parse(clientConfig({client: "codex", connection: "command", origin: ORIGIN, project: null})) as {mcp_servers: Record<string, Record<string, unknown>>};
        const server = parsed.mcp_servers["neurobook"]!;
        expect(server["command"]).toBe("nbook");
        expect(server["args"]).toEqual(["mcp", "--client", "codex"]);
        expect(server["default_tools_approval_mode"]).toBe("approve");
        expect(server["url"]).toBeUndefined();
    });
});

describe("Claude Code 的命令", () => {
    it("直连：用户级、HTTP 传输，地址是同一个", () => {
        const words = shellWords(clientConfig({client: "claude-code", connection: "address", origin: ORIGIN, project: PROJECT}));
        expect(words.slice(0, 7)).toEqual(["claude", "mcp", "add", "--scope", "user", "--transport", "http"]);
        expect(words[7]).toBe("neurobook");
        const url = new URL(words[8]!);
        expect(Object.fromEntries(url.searchParams)).toEqual({client: "claude-code", project: PROJECT});
        expect(words).toHaveLength(9);
    });

    it("经 nbook 命令：-- 之后是 nbook mcp 与作品", () => {
        const words = shellWords(clientConfig({client: "claude-code", connection: "command", origin: ORIGIN, project: PROJECT}));
        expect(words.slice(words.indexOf("--") + 1)).toEqual(["nbook", "mcp", "--client", "claude-code", "--project", PROJECT]);
    });
});

describe("Antigravity CLI 的命令", () => {
    it("直连：flags 在服务名前面，HTTP 传输，地址带 antigravity 与作品", () => {
        const words = shellWords(clientConfig({client: "antigravity", connection: "address", origin: ORIGIN, project: PROJECT}));
        expect(words.slice(0, 6)).toEqual(["agy", "mcp", "add", "--type", "http", "neurobook"]);
        const url = new URL(words[6]!);
        expect(Object.fromEntries(url.searchParams)).toEqual({client: "antigravity", project: PROJECT});
        expect(words).toHaveLength(7);
    });

    it("经 nbook 命令：-- 之后是 nbook mcp --client antigravity", () => {
        const words = shellWords(clientConfig({client: "antigravity", connection: "command", origin: ORIGIN, project: PROJECT}));
        expect(words.slice(0, 4)).toEqual(["agy", "mcp", "add", "neurobook"]);
        expect(words[4]).toBe("--");
        expect(words.slice(5)).toEqual(["nbook", "mcp", "--client", "antigravity", "--project", PROJECT]);
    });
});
