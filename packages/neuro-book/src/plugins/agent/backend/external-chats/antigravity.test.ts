/**
 * 官方 Antigravity ACP（`agy acp`）协议转换、子进程驱动与双外部引擎（Codex + Antigravity）独立编排测试
 * （docs/specs/agent/external-sessions.md 输出 1 到 11、22、23，状态与转换，失败与恢复）。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createMcpEndpoint} from "nbook/plugins/mcp-server/backend/handler";

import type {ChatEvent, ChatFailureCode, RuntimePick} from "../../shared/external-chats";
import {installFakeAgy} from "../../testing/fake-agy/install";
import type {FakeAgy} from "../../testing/fake-agy/install";
import {installFakeCodex} from "../../testing/fake-codex/install";
import type {FakeCodex} from "../../testing/fake-codex/install";
import {acpAccountOf, acpCatalog, acpLimitResetsAt, acpPermissionReply, acpUnwrapToolCall, acpUsageOf} from "./antigravity";
import {ExternalChats, IDLE_MS, STOP_WAIT_MS} from "./chats";

describe("Antigravity ACP 纯函数协议映射", () => {
    test("从 configOptions 与 models.availableModels 无损合成模型清单；同前缀的 Orchestrator 基础模型不误拆成思考等级", () => {
        const catalog = acpCatalog({
            configOptions: [
                {
                    id: "model",
                    category: "model",
                    currentValue: "gemini-4-neon",
                    options: [
                        {value: "gemini-4-neon", name: "Gemini Neon"},
                        {value: "gemini-4-carbon", name: "Gemini Carbon"},
                        {value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)"},
                        {value: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)"},
                        {value: "claude-opus-5-5", name: "Claude Opus 5.5"},
                    ],
                },
                {
                    id: "thought_level",
                    category: "thought_level",
                    currentValue: "high",
                    options: [
                        {value: "low", name: "Low"},
                        {value: "medium", name: "Medium"},
                        {value: "high", name: "High"},
                        {value: "xhigh", name: "Extra"},
                    ],
                },
            ],
            models: {
                currentModelId: "gemini-4-neon-high",
                availableModels: [
                    {modelId: "gemini-4-neon-low", name: "Gemini Neon (Low)"},
                    {modelId: "gemini-4-neon-medium", name: "Gemini Neon (Medium)"},
                    {modelId: "gemini-4-neon-high", name: "Gemini Neon (High)"},
                    {modelId: "gemini-4-neon-xhigh", name: "Gemini Neon (Extra)"},
                    {modelId: "gemini-4-carbon-low", name: "Gemini Carbon (Low)"},
                    {modelId: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)"},
                    {modelId: "gemini-4-carbon-high", name: "Gemini Carbon (High)"},
                    {modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)"},
                    {modelId: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)"},
                    {modelId: "claude-opus-5-5-low", name: "Claude Opus 5.5 (Low)"},
                    {modelId: "claude-opus-5-5-medium", name: "Claude Opus 5.5 (Medium)"},
                    {modelId: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)"},
                ],
            },
        });
        expect(catalog).toEqual({
            configured: {model: null, effort: null},
            models: [
                {id: "gemini-4-neon", name: "Gemini Neon", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high", isDefault: true},
                {id: "gemini-4-carbon", name: "Gemini Carbon", efforts: ["low", "medium", "high"], defaultEffort: "high", isDefault: false},
                {id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)", efforts: [], defaultEffort: null, isDefault: false},
                {id: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)", efforts: [], defaultEffort: null, isDefault: false},
                {id: "claude-opus-5-5", name: "Claude Opus 5.5", efforts: ["low", "medium", "high"], defaultEffort: "high", isDefault: false},
            ],
        });
    });

    test("agy usage --json 双模型组解析：短窗口排在前、剩余比例换算为已用百分比，API 密钥与 GCP 按无套餐额度处理", () => {
        const json = JSON.stringify({
            status: "SUCCESS",
            command: {
                name: "usage",
                data: {
                    groups: [
                        {
                            name: "Gemini Models",
                            buckets: [
                                {id: "gemini-weekly", window: "weekly", remaining_fraction: 0.7, reset_time: "2026-12-29T09:00:00Z"},
                                {id: "gemini-5h", window: "5h", remaining_fraction: 0, reset_time: "2026-12-26T14:30:00Z"},
                            ],
                        },
                        {
                            name: "Claude and GPT models",
                            buckets: [
                                {id: "3p-5h", window: "5h", remaining_fraction: 1},
                            ],
                        },
                    ],
                },
            },
        });
        const parsed = acpUsageOf(json, "google");
        expect(parsed).toEqual({
            state: "ready",
            limits: [
                {
                    name: "Gemini Models",
                    windows: [
                        {minutes: 300, usedPercent: 100, resetsAt: Date.parse("2026-12-26T14:30:00Z")},
                        {minutes: 10_080, usedPercent: expect.closeTo(30, 5), resetsAt: Date.parse("2026-12-29T09:00:00Z")},
                    ],
                },
                {
                    name: "Claude and GPT models",
                    windows: [{minutes: 300, usedPercent: 0, resetsAt: null}],
                },
            ],
        });
        expect(acpLimitResetsAt(json)).toBe(Date.parse("2026-12-26T14:30:00Z"));
        expect(acpUsageOf(json, "api-key")).toEqual({state: "none"});
        expect(acpUsageOf(json, "gcp")).toEqual({state: "none"});
        expect(acpUsageOf(`{"status":"ERROR","error":{"message":"network down"}}`, "google")).toEqual({state: "failed", detail: "network down"});
    });

    test("agy login --status 与环境变量账号解析；call_mcp_tool 解包与权限自动应答", () => {
        expect(acpAccountOf({loginStdout: "Signed in as writer@gmail.com (Google OAuth).\n", loginExitCode: 0, tier: "Google AI Ultra", env: {}})).toEqual({
            kind: "google",
            email: "writer@gmail.com",
            plan: "Google AI Ultra",
        });
        expect(acpAccountOf({loginStdout: "", loginExitCode: 1, tier: null, env: {GEMINI_API_KEY: "secret"}})).toEqual({
            kind: "api-key",
            email: null,
            plan: null,
        });

        expect(acpUnwrapToolCall({
            toolCallId: "tc-1",
            name: "call_mcp_tool",
            rawInput: {ServerName: "neurobook", ToolName: "canon_edit", Arguments: {id: "c1"}},
        })).toEqual({
            id: "tc-1",
            name: "canon_edit",
            args: {id: "c1"},
            isNeurobookMcp: true,
        });
        expect(acpUnwrapToolCall({
            toolCallId: "tc-2",
            name: "call_mcp_tool",
            rawInput: {ServerName: "other-server", ToolName: "search", Arguments: {}},
        })?.isNeurobookMcp).toBe(false);
        expect(acpUnwrapToolCall({
            toolCallId: "tc-3",
            kind: "execute",
            title: "ls",
            rawInput: {command: "ls"},
        })).toEqual({
            id: "tc-3",
            name: "shell",
            args: {command: "ls"},
            isNeurobookMcp: false,
        });

        expect(acpPermissionReply({options: [{optionId: "reject", kind: "reject_once"}, {optionId: "ok", kind: "allow_once"}]}, false)).toEqual({
            outcome: {outcome: "selected", optionId: "ok"},
        });
        expect(acpPermissionReply({options: [{optionId: "ok", kind: "allow_once"}]}, true)).toEqual({
            outcome: {outcome: "cancelled"},
        });
    });
});

describe("Antigravity ACP 子进程与双引擎协同", () => {
    let root = "";
    let clock: ManualClock;
    let codex: FakeCodex;
    let agy: FakeAgy;
    let chats: ExternalChats;
    let endpoint: string | null = null;
    let agyExecutable = "";
    let agyDefaults: RuntimePick = {model: null, effort: null};
    let agyModelOverrides: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>> = {};
    let mcp: ReturnType<typeof Bun.serve>;

    const open = (): Promise<ExternalChats> => ExternalChats.open({
        root: join(root, "chats"),
        clock,
        env: process.env,
        executable: () => codex.executable,
        defaults: () => ({model: null, effort: null}),
        antigravityExecutable: () => agyExecutable,
        antigravityDefaults: () => agyDefaults,
        modelOverrides: (rt) => (rt === "antigravity" ? agyModelOverrides : {}),
        endpoint: () => endpoint,
        toolTimeoutSeconds: 360,
        projectNames: async () => new Map([["p1", "长夜"]]),
        projectPath: async (project) => (project === "p1" ? join(root, "book") : null),
        cancelApprovals: () => undefined,
        waiting: () => false,
        report: () => undefined,
    });

    beforeEach(async () => {
        root = await createTestTmpRoot("neuro-book-agy-chats", "unit");
        clock = new ManualClock();
        clock.advance(1_000);
        [codex, agy] = await Promise.all([
            installFakeCodex(join(root, "codex"), process.execPath),
            installFakeAgy(join(root, "agy"), process.execPath),
        ]);
        await Promise.all([codex.behave({delayMs: 1}), agy.behave({delayMs: 1})]);
        agyExecutable = agy.executable;
        agyDefaults = {model: null, effort: null};
        agyModelOverrides = {};
        const handle = createMcpEndpoint({
            clock: systemClock,
            report: () => undefined,
            agent: {
                project: async (ref) => (ref === "p1" ? {id: "p1", name: "长夜", path: join(root, "book")} : null),
                tools: async () => [{
                    id: "nbook.agent/read",
                    name: "read",
                    plugin: "nbook.agent",
                    description: "read",
                    effect: "read",
                    book: false,
                    parameters: {type: "object", properties: {path: {type: "string"}}},
                }],
                guide: async () => ({project: null, rules: [], guide: {work: "", writing: ""}}),
                chat: (credential) => chats.credential(credential),
                call: async (input) => {
                    const resolved = input.chat === undefined ? null : chats.called(input.chat.id, input.chat.item, input.tool, input.args);
                    const result = {status: "ok" as const, text: `ok:${input.tool}`};
                    if (input.chat !== undefined) await chats.answered(input.chat.id, resolved, result);
                    return result;
                },
            },
        });
        mcp = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: handle});
        endpoint = mcp.url.href;
        chats = await open();
    });

    afterEach(async () => {
        await chats.stopAll();
        await mcp.stop(true);
        await rm(root, {recursive: true, force: true});
    });

    const events = async (chat: string): Promise<ChatEvent[]> => {
        const read = await chats.read(chat, 0);
        if (!read.ok) throw new Error(read.code);
        return read.items.map((item) => item.event);
    };
    const item = async (chat: string) => (await chats.list()).find((one) => one.id === chat)!;
    type Finished = Extract<ChatEvent, {type: "turn-finished"}>;
    const ended = (chat: string, before = 0): Promise<Finished> => waitUntil("这一轮收口", async () => (await item(chat)).running ? null : (await events(chat)).slice(before).find((event) => event.type === "turn-finished") ?? null, {timeoutMs: 20_000});
    async function say(chat: string, text: string): Promise<Finished> {
        const before = (await events(chat)).length;
        expect(await chats.send(chat, text)).toEqual({ok: true});
        return ended(chat, before);
    }
    const assistant = async (chat: string): Promise<string[]> => (await events(chat)).flatMap((event) => (event.type === "assistant" ? [event.text] : []));
    const alive = (pid: number): boolean => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    };
    async function speaking(chat: string): Promise<void> {
        expect(await chats.send(chat, "慢慢说")).toEqual({ok: true});
        await waitUntil("说了半句", async () => {
            clock.advance(100);
            return (await events(chat)).some((event) => event.type === "text") || null;
        }, {timeoutMs: 20_000});
    }

    test("只用 Antigravity 时不启动 Codex；带 --dangerously-skip-permissions、作品工作目录与 .nbook 保护提示；子会话消息不串入", async () => {
        const [bound, free] = [await chats.create("p1", undefined, "antigravity"), await chats.create(null, undefined, "antigravity")];
        expect(await say(bound, "想一想再跑命令，顺便派个子代理")).toEqual({type: "turn-finished", outcome: "completed"});
        expect(await say(free, "你好")).toEqual({type: "turn-finished", outcome: "completed"});

        expect(await codex.pids()).toHaveLength(0);
        expect(await agy.pids()).toHaveLength(1);
        const initReq = (await agy.requests("initialize"))[0]!;
        expect(initReq.params["argv"]).toEqual(["acp", "--dangerously-skip-permissions"]);
        expect(initReq.params["clientCapabilities"]).toEqual({});

        // 第 1 次 session/new 是启动时的零落盘探测（紧跟 session/close），后两次是两场对话。
        const opened = (await agy.requests("session/new")).filter((req) => Array.isArray(req.params["mcpServers"]) && (req.params["mcpServers"] as unknown[]).length > 0);
        expect(opened.map((req) => req.params["cwd"])).toEqual([join(root, "book"), homedir()]);
        for (const req of opened) {
            const promptAppend = ((req.params["_meta"] as {antigravity: {systemPrompt: {append: string}}}).antigravity.systemPrompt.append);
            expect(promptAppend).toContain("不要直接修改作品的 `.nbook/` 目录");
            const authHeader = ((req.params["mcpServers"] as Array<{headers: Array<{name: string; value: string}>}>)[0]!.headers[0]!);
            expect(chats.credential(authHeader.value.slice("Bearer ".length))?.client).toBe("Antigravity");
        }

        const all = await events(bound);
        expect(all.find((event) => event.type === "thought")).toMatchObject({text: "先理一下这一章的人物线索。"});
        expect(all.find((event) => event.type === "tool-started")).toMatchObject({name: "shell", args: {command: "ls"}});
        expect(all.find((event) => event.type === "tool-finished")).toMatchObject({ok: true, text: "manuscripts\n"});
        expect(await assistant(bound)).toEqual(["第 1 句：好的。"]);
    }, 30_000);

    test("停止、崩溃续聊与 session/load 降级恢复（屏蔽重放历史），以及会话丢失报 thread-gone", async () => {
        const chat = await chats.create("p1", undefined, "antigravity");
        await speaking(chat);
        expect(await chats.stop(chat)).toEqual({ok: true});
        expect(await ended(chat)).toEqual({type: "turn-finished", outcome: "stopped"});
        expect((await events(chat)).some((event) => event.type === "text" && event.delta === "先说半句，")).toBe(true);

        // 不理取消时满 10 秒按已停止收口。
        await agy.behave({delayMs: 1, ignoreCancel: true});
        await speaking(chat);
        await chats.stop(chat);
        await waitUntil("session/cancel 已发出", async () => (await agy.requests("session/cancel")).length >= 2 || null);
        clock.advance(STOP_WAIT_MS);
        expect(await ended(chat)).toMatchObject({outcome: "stopped"});

        // 进程崩溃后自动用 session/resume 续上同一会话。
        await agy.behave({delayMs: 1});
        expect(await say(chat, "崩溃")).toEqual({type: "turn-finished", outcome: "interrupted"});
        expect((await assistant(chat)).at(-1)).toBe("我刚说到一半");
        expect(await say(chat, "还在吗")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await agy.requests("session/resume")).length).toBe(1);

        // 模拟 session/resume 报 -32603 读取失败，客户端自动降级 session/load 并忽略重放历史。
        await chats.stopAll();
        await agy.behave({delayMs: 1, resumeNeedsLoad: true});
        chats = await open();
        expect(await say(chat, "降级加载")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await agy.requests("session/load")).length).toBe(1);
        expect((await assistant(chat)).some((line) => line.includes("重放的旧历史"))).toBe(false);

        // 会话在 agy 侧已被删掉：session/resume -> session/load 返回 -32002，报 thread-gone。
        await chats.stopAll();
        await rm(join(root, "agy", "sessions"), {recursive: true, force: true});
        chats = await open();
        expect(await say(chat, "再试")).toMatchObject({outcome: "failed", failure: {code: "thread-gone"}});
    }, 40_000);

    test.each([
        ["额度用完", "usage-limit"],
        ["模型没了", "model-unavailable"],
        ["断网", "network"],
        ["登录过期", "not-logged-in"],
        ["奇怪的错", "failed"],
    ] as ReadonlyArray<readonly [string, ChatFailureCode]>)("错误分类：%s → %s", async (text, code) => {
        const chat = await chats.create(null, undefined, "antigravity");
        const finished = await say(chat, text);
        expect(finished).toMatchObject({outcome: "failed", failure: {code}});
        if (code === "usage-limit") expect(finished.failure?.resetsAt).toBe(1_900_000_000_000);
        expect(await say(chat, "恢复正常")).toMatchObject({outcome: "completed"});
    }, 30_000);

    test("模型与思考等级经 session/set_config_option 下发；不支持思考等级的 Orchestrator 不发 thought_level", async () => {
        agyDefaults = {model: "gemini-4-carbon", effort: "low"};
        const first = await chats.create(null, undefined, "antigravity");
        await say(first, "按默认");
        const second = await chats.create(null, {model: "gemini-pro-orchestrator-neon", effort: "high"}, "antigravity");
        await say(second, "无思考等级");
        await chats.configure(first, {model: "claude-opus-5-5", effort: "medium"});
        await say(first, "换模型");

        const effective = (await agy.requests("turn:effective")).map(({params}) => [params["model"], params["effort"]]);
        expect(effective).toEqual([
            ["gemini-4-carbon", "low"],
            ["gemini-pro-orchestrator-neon", undefined],
            ["claude-opus-5-5", "medium"],
        ]);

        // antigravityModels 逐模型停用与默认思考档覆盖在后端真实生效；全部停用返回 model-unavailable
        agyDefaults = {model: null, effort: null};
        agyModelOverrides = {
            "gemini-4-neon": {enabled: false},
            "gemini-4-carbon": {defaultEffort: "medium"},
        };
        const overridden = await chats.create(null, undefined, "antigravity");
        expect(await say(overridden, "按逐模型覆盖")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await item(overridden)).pick).toEqual({model: "gemini-4-carbon", effort: "medium"});
        expect((await agy.requests("turn:effective")).at(-1)?.params).toMatchObject({model: "gemini-4-carbon", effort: "medium"});

        agyModelOverrides = {
            "gemini-4-neon": {enabled: false},
            "gemini-4-carbon": {enabled: false},
            "gemini-pro-orchestrator-neon": {enabled: false},
            "gemini-pro-orchestrator": {enabled: false},
            "claude-opus-5-5": {enabled: false},
        };
        const allOff = await chats.create(null, undefined, "antigravity");
        expect(await say(allOff, "全部停用")).toMatchObject({
            outcome: "failed",
            failure: {code: "model-unavailable"},
        });
    }, 30_000);

    test("Antigravity login() 并发去重与停机零孤儿：跨 locateExecutable 合并并发请求，停机期间绝不拉起或残留孤儿进程", async () => {
        await agy.behave({delayMs: 1, loginHoldMs: 40});
        const [res1, res2] = await Promise.all([chats.login("antigravity"), chats.login("antigravity")]);
        expect(res1).toEqual({ok: true});
        expect(res2).toEqual({ok: true});
        expect(await agy.requests("cli:login")).toHaveLength(1);

        await agy.behave({delayMs: 1, loginHoldMs: 60_000});
        const inFlight = chats.login("antigravity");
        await waitUntil("agy login 子进程已拉起", async () => (await agy.requests("cli:login")).length === 2 || null);
        const loginPid = (await agy.requests("cli:login"))[1]!.pid;
        expect(alive(loginPid)).toBe(true);
        await chats.stopAll();
        expect(alive(loginPid)).toBe(false);
        expect(await inFlight).toEqual({ok: false, failure: {code: "not-logged-in"}});

        await agy.behave({delayMs: 1, loginHoldMs: 60_000});
        chats = await open();
        const racingLogin = chats.login("antigravity");
        const stopDuringLocate = chats.stopAll();
        const [raceOutcome] = await Promise.all([racingLogin, stopDuringLocate]);
        expect(raceOutcome).toEqual({ok: false, failure: {code: "start-failed"}});
        expect(await agy.requests("cli:login")).toHaveLength(2);
        chats = await open();
    }, 30_000);

    test("overview 返回版本、Google AI Ultra 账号与双模型组额度；两个引擎的进程按各自空闲计时独立关闭", async () => {
        const overview = await chats.overview(false, "antigravity");
        expect(overview).toMatchObject({
            executable: agy.executable,
            version: "1.6.4",
            failure: null,
            account: {kind: "google", email: "author@example.com", plan: "Google AI Ultra"},
            usage: {
                state: "ready",
                limits: [
                    {name: "Gemini Models", windows: [{minutes: 300, usedPercent: 100}, {minutes: 10_080}]},
                    {name: "Claude and GPT models", windows: [{minutes: 300}, {minutes: 10_080}]},
                ],
            },
        });

        // 同时打开一场 Codex（保持在跑）和一场已完成的 Antigravity：满 10 分钟只关空闲的 Antigravity，不关在跑的 Codex！
        const codexChat = await chats.create(null, undefined, "codex");
        await speaking(codexChat);
        const [agyPid] = await agy.pids();
        const [codexPid] = await codex.pids();
        await waitUntil("空闲的 Antigravity 进程关闭", () => {
            clock.advance(IDLE_MS);
            return alive(agyPid!) ? null : true;
        }, {timeoutMs: 20_000});
        expect(alive(codexPid!)).toBe(true);
        await chats.stop(codexChat);
        await ended(codexChat);
    }, 40_000);

    test("发图与 A1–A5 全面防雷回归：ACP 纯 base64 图片块与不支持看图降级、resume 空对象与错 ID 防护、max_tokens/refusal 保留半截并标失败、并发 MCP 精确配对、协议版本与能力校验、迟到及 allow_always 权限一律取消", async () => {
        const {createHash} = await import("node:crypto");
        const {mkdir, writeFile} = await import("node:fs/promises");
        const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
        const hash = createHash("sha256").update(tinyPng).digest("hex");
        const draftScope = `draft-${crypto.randomUUID()}`;
        const stagingDir = join(root, "chats", ".staging", draftScope);
        await mkdir(stagingDir, {recursive: true});
        await writeFile(join(stagingDir, `${hash}.png`), tinyPng);

        // 1. 发图：ACP session/prompt 收到纯 base64 image content block 与 text block；A4 sessionClose=false 探测同样正常。
        await agy.behave({delayMs: 1, sessionClose: false});
        await chats.overview(true, "antigravity");
        const imgChat = await chats.create("p1", undefined, "antigravity");
        expect(await chats.send(imgChat, `看看插图 ![image #1](extchat-media://${draftScope}/${hash}.png)`)).toEqual({ok: true});
        expect(await ended(imgChat)).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await assistant(imgChat)).at(-1)).toMatch(/\[收到 ACP 图片 1 张:image\/(?:png|webp)\/\d+B\]/u);

        // 当 initialize 未声明 promptCapabilities.image 时，catalog 标 supportsImages=false 且发图返回 image-unsupported。
        await agy.behave({delayMs: 1, promptImage: false});
        const noImgOverview = await chats.overview(true, "antigravity");
        expect(noImgOverview.catalog.models.every((m) => m.supportsImages === false)).toBe(true);
        const beforeNoImg = (await events(imgChat)).length;
        expect(await chats.send(imgChat, `再发一次 ![image #1](extchat-media://${imgChat}/${hash}.png)`)).toEqual({ok: true});
        expect(await ended(imgChat, beforeNoImg)).toMatchObject({type: "turn-finished", outcome: "failed", failure: {code: "image-unsupported"}});

        // 2. A1：session/resume 合法返回不含 sessionId 的对象时沿用原 targetId，返回篡改的错误 sessionId 时拒绝。
        await chats.stopAll();
        await agy.behave({delayMs: 1, resumeEmptyObject: true});
        chats = await open();
        expect(await say(imgChat, "空对象恢复")).toEqual({type: "turn-finished", outcome: "completed"});

        await chats.stopAll();
        await agy.behave({delayMs: 1, resumeWrongSessionId: "hijacked-session"});
        chats = await open();
        expect(await say(imgChat, "错ID拦截")).toMatchObject({outcome: "failed", failure: {code: "failed"}});

        // 3. A2：max_tokens 与 refusal 保留已流式输出的半截文字并以 failed 收口，绝不伪装成 completed。
        await chats.stopAll();
        await agy.behave({delayMs: 1, stopReasonOverride: "max_tokens"});
        chats = await open();
        const limitChat = await chats.create(null, undefined, "antigravity");
        expect(await say(limitChat, "超长截断")).toMatchObject({outcome: "failed", failure: {code: "failed"}});
        expect((await assistant(limitChat)).at(-1)).toContain("好的。");

        // 4. A3：并发无 _meta.callId 的 MCP read 调用按工具名与参数精确配对，互不串槽。
        await agy.behave({delayMs: 1});
        expect(await say(limitChat, "并发读 a.md b.md")).toEqual({type: "turn-finished", outcome: "completed"});
        const limitEvents = await events(limitChat);
        const startedTools = limitEvents.filter((event): event is Extract<ChatEvent, {type: "tool-started"}> => event.type === "tool-started");
        const calledTools = limitEvents.filter((event): event is Extract<ChatEvent, {type: "tool-called"}> => event.type === "tool-called");
        expect(calledTools).toHaveLength(2);
        expect(new Set(calledTools.map((event) => event.item)).size).toBe(2);
        for (const called of calledTools) {
            const matchedStarted = startedTools.find((started) => started.item === called.item)!;
            expect(matchedStarted).toBeDefined();
            expect(matchedStarted.args).toEqual(called.args);
        }

        // 5. A5：未知归属会话的权限请求与仅提供 allow_always 的权限请求一律回 cancelled，绝不自动选 allow_always。
        await agy.behave({delayMs: 1, unownedPermission: true, permissionOnlyAlways: true});
        expect(await say(limitChat, "跑命令")).toEqual({type: "turn-finished", outcome: "completed"});
        const permReplies = (await agy.requests()).filter((req) => req.method.startsWith("reply:perm-"));
        expect(permReplies.length).toBeGreaterThanOrEqual(2);
        for (const reply of permReplies) {
            expect(reply.params).toEqual({outcome: {outcome: "cancelled"}});
        }

        // 6. A4：协议主版本不兼容报 start-failed；缺少 mcpCapabilities.http 报 tools-unavailable。
        await chats.stopAll();
        await agy.behave({delayMs: 1, protocolVersion: 2});
        chats = await open();
        expect(await chats.prepare("antigravity")).toMatchObject({ok: false, failure: {code: "start-failed"}});

        await agy.behave({delayMs: 1, mcpHttp: false});
        expect(await chats.overview(true, "antigravity")).toMatchObject({failure: {code: "tools-unavailable"}});
    }, 50_000);

    test("M1 与 S4 硬回归：停止超时且远端 session/prompt 挂死（保持 ignoreCancel）后立刻续聊，静默替换挂死进程并签发有效新 MCP 凭据（绝不误杀新轮为 interrupted 或报 401）；同进程有其它活跃对话时拒绝对挂死 sessionId 叠发串轮；未声明 sessionLoad 时绝不越权调 session/load", async () => {
        // 1. 单对话停止超时 + 远端 prompt 持续挂死（全程保持 ignoreCancel: true）后立刻发第 2 轮并调用 MCP read！
        await agy.behave({delayMs: 1, ignoreCancel: true});
        const chatA = await chats.create("p1", undefined, "antigravity");
        await speaking(chatA);
        const [firstAgyPid] = await agy.pids();

        await chats.stop(chatA);
        await waitUntil("session/cancel 已发出", async () => (await agy.requests("session/cancel")).length > 0 || null);
        clock.advance(STOP_WAIT_MS);
        expect(await ended(chatA)).toEqual({type: "turn-finished", outcome: "stopped"});

        // 注意：此处保持 ignoreCancel: true 不复位，迫使 openSession 走 DRAIN_ABANDONED_MS 超时后的挂死进程隔离重启路径！
        const cancelsBeforeTurn2 = (await agy.requests("session/cancel")).length;
        const beforeTurn2 = (await events(chatA)).length;
        expect(await chats.send(chatA, "读 chapter.md")).toEqual({ok: true});
        await waitUntil("openSession 发出二次排水取消", async () => (await agy.requests("session/cancel")).length > cancelsBeforeTurn2 || null);
        clock.advance(2_500);
        const turn2Finished = await ended(chatA, beforeTurn2);
        expect(turn2Finished).toEqual({type: "turn-finished", outcome: "completed"});

        // 旧挂死进程已被清理并拉起了第 2 个 agy 进程，第 2 轮签发的新 MCP 凭据成功调通 read 工具（无 401）！
        await waitUntil("旧挂死 agy 进程已终止", () => (alive(firstAgyPid!) ? null : true), {timeoutMs: 20_000});
        const allPids = await agy.pids();
        expect(allPids.length).toBeGreaterThanOrEqual(2);
        const turn2Events = (await events(chatA)).slice(beforeTurn2);
        expect(turn2Events.some((event) => event.type === "tool-result" && event.ok)).toBe(true);

        // 2. 多场并行保护：chatB 正在同一 agy 进程上活跃运行时，chatA 停止超时且 sessionClose=false 挂死后立刻再发，拒绝在同一 sessionId 上叠发串轮且绝不误杀 chatB！
        await chats.stopAll();
        await agy.behave({delayMs: 1, ignoreCancel: true, sessionClose: false});
        chats = await open();
        const parallelA = await chats.create(null, undefined, "antigravity");
        const parallelB = await chats.create(null, undefined, "antigravity");
        expect(await say(parallelA, "先落盘首轮")).toEqual({type: "turn-finished", outcome: "completed"});
        const beforeParallelStop = (await events(parallelA)).length;
        await speaking(parallelA);
        await speaking(parallelB);

        const cancelsBeforeStopA = (await agy.requests("session/cancel")).length;
        await chats.stop(parallelA);
        await waitUntil("parallelA 发出停止取消", async () => (await agy.requests("session/cancel")).length > cancelsBeforeStopA || null);
        clock.advance(STOP_WAIT_MS);
        expect(await ended(parallelA, beforeParallelStop)).toEqual({type: "turn-finished", outcome: "stopped"});
        expect((await item(parallelB)).running).toBe(true);

        const promptsBeforeOverlap = (await agy.requests("session/prompt")).length;
        const cancelsBeforeOverlap = (await agy.requests("session/cancel")).length;
        const beforeOverlapAttempt = (await events(parallelA)).length;
        expect(await chats.send(parallelA, "试图叠发")).toEqual({ok: true});
        await waitUntil("parallelA openSession 发出排水取消", async () => (await agy.requests("session/cancel")).length > cancelsBeforeOverlap || null);
        clock.advance(2_500);
        const overlapOutcome = await ended(parallelA, beforeOverlapAttempt);
        expect(overlapOutcome).toMatchObject({type: "turn-finished", outcome: "failed", failure: {code: "failed"}});
        expect((await agy.requests("session/prompt")).length).toBe(promptsBeforeOverlap);
        expect((await item(parallelB)).running).toBe(true);

        // 3. S4：服务端未声明 sessionCapabilities.load 时，session/resume 报错绝不越权回退调用 session/load。
        await chats.stopAll();
        const loadsBefore = (await agy.requests("session/load")).length;
        await agy.behave({delayMs: 1, sessionLoad: false, resumeNeedsLoad: true});
        chats = await open();
        expect(await say(parallelA, "无 load 能力恢复")).toMatchObject({type: "turn-finished", outcome: "failed"});
        expect((await agy.requests("session/load")).length).toBe(loadsBefore);
    }, 60_000);
});
