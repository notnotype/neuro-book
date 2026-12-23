/**
 * MCP 入口的翻译层（docs/specs/agent/mcp-server.md 输出 5、9）：外部调用服务换成按合同写的替身，好造出真实工具目录里不会有的名字冲突与超限
 * 结果；官方 MCP 客户端经入口的 `fetch` 连进来。服务的真实实现经入口的样子见 `../mcp-server.test.ts`。
 */

import {afterEach, describe, expect, test} from "bun:test";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import type {ExternalAgentService, ExternalCallResult, ExternalToolItem} from "nbook/plugins/agent/shared/contracts";

import {mcpUrl} from "../shared/contracts";
import {createMcpEndpoint} from "./handler";

const ORIGIN = "http://127.0.0.1:4217";

const tool = (id: string, name: string): ExternalToolItem => ({id, name, plugin: "x.test", description: `工具 ${name}`, parameters: {type: "object", properties: {}}, effect: "read", book: false});

interface Report {
    readonly event: string;
    readonly data?: Readonly<Record<string, unknown>>;
}

function endpoint(tools: readonly ExternalToolItem[], result: ExternalCallResult = {status: "ok", text: "好"}): {readonly reports: Report[]; readonly calls: string[]; connect(): Promise<Client>} {
    const reports: Report[] = [];
    const calls: string[] = [];
    const agent: ExternalAgentService = {
        project: async () => null,
        tools: async () => tools,
        guide: async () => ({project: null, rules: [], guide: {work: "", writing: ""}}),
        chat: () => null,
        call: async (input) => {
            calls.push(input.tool);
            return result;
        },
    };
    const handle = createMcpEndpoint({agent, clock: systemClock, report: (event, _message, data) => void reports.push({event, ...(data === undefined ? {} : {data})})});
    return {reports, calls, connect: async () => {
        const client = new Client({name: "handler-test", version: "1"});
        await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl(ORIGIN, {client: "codex"})), {fetch: (input, init) => handle(new Request(String(input), init))}));
        clients.push(client);
        return client;
    }};
}

const clients: Client[] = [];
afterEach(async () => {
    for (const client of clients.splice(0)) await client.close().catch(() => undefined);
});

const textOf = (result: CallToolResult): string => result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");

describe("工具清单", () => {
    test("换完 _ 同名的几个都不列，撞上 guide 的也不列，各写一条 mcp-tool-name-conflict；再列一次不重复写", async () => {
        const {reports, connect} = endpoint([tool("a.dot", "canon.edit"), tool("a.under", "canon_edit"), tool("a.guide", "guide"), tool("a.ok", "plot.read")]);
        const client = await connect();
        const names = (await client.listTools()).tools.map((item) => item.name);
        expect(names.sort()).toEqual(["guide", "plot_read"]);
        await client.listTools();
        expect(reports.filter((report) => report.event === "mcp-tool-name-conflict").map((report) => report.data?.["tool"]).sort()).toEqual(["a.dot", "a.guide", "a.under"]);
    });

    test("撞名的不能调：得 not-external-tool，调用没有到外部调用服务", async () => {
        const {calls, connect} = endpoint([tool("a.dot", "canon.edit"), tool("a.under", "canon_edit")]);
        const result = await (await connect()).callTool({name: "canon_edit", arguments: {}}) as CallToolResult;
        expect(result.isError).toBe(true);
        expect(textOf(result).split("\n")[0]).toBe("not-external-tool");
        expect(calls).toEqual([]);
    });
});

describe("结果", () => {
    test("超限截短：文字末尾写产物地址，提示用 read 读全文", async () => {
        const {connect} = endpoint([tool("a.big", "big")], {status: "ok", text: "开头", truncated: true, artifact: "sessions://external-1/artifacts/a.txt"});
        const text = textOf(await (await connect()).callTool({name: "big", arguments: {}}) as CallToolResult);
        expect(text.startsWith("开头")).toBe(true);
        expect(text).toContain("sessions://external-1/artifacts/a.txt");
        expect(text).toContain("read");
    });
});
