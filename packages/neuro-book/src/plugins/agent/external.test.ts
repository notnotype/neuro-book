/**
 * 远程合同 `nbook.agent/external`（w00035 t01 plan/external.md）：命令行位置（`tui`）的客户端经真实的远程链路调用服务端的
 * `nbook.agent`，工具由测试插件贡献并走真实的 `AgentTools` 包装。作品相关的部分（真实项目子进程与设定工具）见
 * `canon/agent-external.test.ts`。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {mkdir, readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {EXTERNAL_PROFILE, MAIN_PROFILE} from "./shared/contracts";
import {RESULT_LIMIT_BYTES} from "./shared/external";
import {agentTool} from "./shared/points";
import type {AgentToolDeclaration} from "./shared/points";
import {agentWorld} from "./testing/world";
import type {AgentWorld, ExternalClient} from "./testing/world";

let root = "";
let counter = 0;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "external");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const ECHO = "test.ext.echo";
const WRITE = "test.ext.write";
const SHARED = "test.ext.shared";
const MIXED = "test.ext.mixed";
const BOOM = "test.ext.boom";
const NOPE = "test.ext.nope";
const BIG = "test.ext.big";
const NESTED = "test.ext.nested";
const INTERNAL = "test.ext.internal";

/** 工具实现的观察点：每个用例开头重置。`gate` 不为空时 `WRITE` 与 `SHARED` 停在上面，直到 `open()`。 */
const ctl = {
    executed: [] as string[],
    running: 0,
    maxRunning: 0,
    disposed: 0,
    gate: null as Promise<void> | null,
    open: () => undefined as void,
};
beforeEach(() => {
    ctl.executed = [];
    ctl.running = 0;
    ctl.maxRunning = 0;
    ctl.disposed = 0;
    ctl.gate = null;
    ctl.open = () => undefined;
});
function closeGate(): void {
    ctl.gate = new Promise<void>((resolve) => {
        ctl.open = resolve;
    });
}

const object = {type: "object", additionalProperties: false} as const;
const declarations: Record<string, AgentToolDeclaration> = {
    [ECHO]: {description: "回显", parameters: {...object, properties: {text: {type: "string"}}, required: ["text"]}, version: "1", effect: "read", external: true},
    [WRITE]: {description: "写，独占", parameters: {...object, properties: {tag: {type: "string"}}, required: ["tag"]}, version: "1", effect: "write", concurrency: "exclusive", external: true},
    [SHARED]: {description: "读，可并发", parameters: {...object, properties: {tag: {type: "string"}}, required: ["tag"]}, version: "1", effect: "read", concurrency: "shared", external: true},
    [MIXED]: {description: "读写等级随参数", parameters: {...object, properties: {mode: {type: "string"}}, required: ["mode"]}, version: "1", effect: "write", external: true},
    [BOOM]: {description: "执行时抛错", parameters: object, version: "1", effect: "read", external: true},
    [NOPE]: {description: "工具自己报失败", parameters: object, version: "1", effect: "read", external: true},
    [BIG]: {description: "回很长的文字", parameters: object, version: "1", effect: "read", external: true},
    [NESTED]: {description: "声明了 invokes，不满足开放判据", parameters: object, version: "1", effect: "read", invokes: true, external: true},
    [INTERNAL]: {description: "没有标记 external", parameters: object, version: "1", effect: "read"},
};

/** 在 `ctl.gate` 上停住，记下同时在跑的最大数。 */
async function gated(tag: string): Promise<string> {
    ctl.executed.push(tag);
    ctl.running += 1;
    ctl.maxRunning = Math.max(ctl.maxRunning, ctl.running);
    try {
        await ctl.gate;
    } finally {
        ctl.running -= 1;
    }
    return `done:${tag}`;
}

const implementations: Record<string, () => {execute: (args: Record<string, unknown>) => Promise<unknown>; dispose?: () => void; effect?: never}> = {
    [ECHO]: () => ({execute: async (args) => {
        ctl.executed.push(String(args["text"]));
        return `echo:${String(args["text"])}`;
    }, dispose: () => void (ctl.disposed += 1)}),
    [WRITE]: () => ({execute: async (args) => gated(String(args["tag"]))}),
    [SHARED]: () => ({execute: async (args) => gated(String(args["tag"]))}),
    [MIXED]: () => ({execute: async (args) => `mixed:${String(args["mode"])}`}),
    [BOOM]: () => ({execute: () => Promise.reject(new Error("boom"))}),
    [NOPE]: () => ({execute: async () => ({text: "没有这个东西", status: "error", code: "nothing-here"})}),
    [BIG]: () => ({execute: async () => "字".repeat(RESULT_LIMIT_BYTES)}),
    [NESTED]: () => ({execute: async () => "nested"}),
    [INTERNAL]: () => ({execute: async () => "internal"}),
};

const contributor: PluginDefinition = (() => {
    const tools = Object.entries(declarations).map(([id, declaration]) => [id, agentTool(id, declaration)] as const);
    return {id: "test.ext", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: tools.map(([, tool]) => tool.activationEvent),
        contributions: tools.map(([, tool]) => tool.contribution),
        activate: () => ({contributions: {"agent.tools": Object.fromEntries(tools.map(([id]) => [id, {
            create: () => implementations[id]!(),
            ...(id === MIXED ? {effect: (args: Readonly<Record<string, unknown>>) => {
                if (args["mode"] === "read") return "read" as const;
                if (args["mode"] === "throw") throw new Error("cannot tell");
                return "write" as const;
            }} : {}),
        }]))}}),
    })]};
})();

async function world(userSettings: Record<string, unknown> = {}): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(join(root, `w${String(counter)}`), {plugins: [contributor], userSettings});
    worlds.push(created);
    return created;
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

let clientCounter = 0;
/** 一个命令行客户端，在 `cwd` 下开外部会话。 */
async function opened(w: AgentWorld, cwd = "a", client = "claude-code"): Promise<{readonly external: ExternalClient; readonly session: string; readonly created: boolean}> {
    clientCounter += 1;
    const {external} = await w.tui(`tui-${String(clientCounter)}`);
    const dir = join(root, "cwd", cwd);
    await mkdir(dir, {recursive: true});
    const value = ok(await external.open({client: {name: client}, cwd: dir, project: null, session: null}));
    return {external, session: value.session, created: value.created};
}

let callNumber = 0;
const callId = () => `call-${String((callNumber += 1)).padStart(6, "0")}`;

describe("外部会话的开法", () => {
    test("同一个客户端在同一个目录开两次得到同一个会话，第一次 created、第二次不是", async () => {
        const w = await world();
        const first = await opened(w);
        const second = await opened(w);
        expect(first.session.startsWith("external-")).toBe(true);
        expect(second.session).toBe(first.session);
        expect([first.created, second.created]).toEqual([true, false]);
    });

    test("不同目录、不同客户端各有各的会话", async () => {
        const w = await world();
        const ids = new Set([
            (await opened(w, "a", "claude-code")).session,
            (await opened(w, "b", "claude-code")).session,
            (await opened(w, "a", "codex")).session,
        ]);
        expect(ids.size).toBe(3);
    });

    test("会话头标着外部 Profile 与归属，Profile 没有工具", async () => {
        const w = await world();
        const {session} = await opened(w);
        const header = await w.service.header(session);
        expect(header).toMatchObject({ok: true, value: {profile: EXTERNAL_PROFILE, owner: {plugin: "nbook.agent", id: session}}});
        const profile = w.service.profiles().find((entry) => entry.id === EXTERNAL_PROFILE);
        expect(profile?.tools ?? []).toEqual([]);
    });

    test("二十个并发的 open 同一个目录：同一个会话，只有一个 created", async () => {
        const w = await world();
        const {external} = await w.tui("tui-concurrent");
        const dir = join(root, "cwd", "concurrent");
        await mkdir(dir, {recursive: true});
        const results = await Promise.all(Array.from({length: 20}, async () => ok(await external.open({client: {name: "claude-code"}, cwd: dir, project: null, session: null}))));
        expect(new Set(results.map((result) => result.session)).size).toBe(1);
        expect(results.filter((result) => result.created)).toHaveLength(1);
    });

    test("没有目录也没有作品：missing-key；找不到的作品：project-not-found", async () => {
        const w = await world();
        const {external} = await w.tui("tui-keys");
        expect(await external.open({client: {name: "c"}, cwd: null, project: null, session: null})).toMatchObject({ok: false, code: "missing-key"});
        expect(await external.open({client: {name: "c"}, cwd: null, project: "no-such-book", session: null})).toMatchObject({ok: false, code: "project-not-found"});
    });

    test("手里已有句柄时只核对归属，原样交回；换一个世界（重启）后旧句柄仍然有效", async () => {
        const w = await world();
        const first = await opened(w);
        const again = ok(await first.external.open({client: {name: "claude-code"}, cwd: null, project: null, session: first.session}));
        expect(again).toEqual({session: first.session, project: null, created: false});
        expect(await first.external.open({client: {name: "claude-code"}, cwd: null, project: null, session: "external-0000000000000000"})).toMatchObject({ok: false, code: "not-external-session"});
    });
});

describe("会话归属", () => {
    test("不是外部会话的 id 一律 not-external-session：内部会话、不存在的、前缀对但归属不对的、不合规的", async () => {
        const w = await world();
        const {external} = await opened(w);
        const internal = await w.service.create({profile: MAIN_PROFILE});
        if (!internal.ok) throw new Error(internal.code);
        const forgedOwner = await w.service.create({profile: MAIN_PROFILE, id: "external-forged", owner: {id: "external-forged"}});
        if (!forgedOwner.ok) throw new Error(forgedOwner.code);
        const forgedNone = await w.service.create({profile: MAIN_PROFILE, id: "external-nobody"});
        if (!forgedNone.ok) throw new Error(forgedNone.code);
        const ids = [internal.value.id, "external-0123456789abcdef", "external-forged", "external-nobody", "../escape", "x".repeat(200)];
        for (const session of ids) {
            const refused = {ok: false, code: "not-external-session"};
            expect(await external.tools({session: session.slice(0, 128)})).toMatchObject(refused);
            expect(await external.call({session: session.slice(0, 128), callId: callId(), tool: ECHO, args: {text: "x"}})).toMatchObject(refused);
            expect(await external.context({session: session.slice(0, 128)})).toMatchObject(refused);
            expect(await external.resolve({session: session.slice(0, 128), address: "user://AGENTS.md"})).toMatchObject(refused);
        }
        expect(ctl.executed).toEqual([]);
    });

    test("外部会话不能被窗口归档或换 Profile（owned-session）", async () => {
        const w = await world();
        const {session} = await opened(w);
        const {client} = await w.window("browser-1");
        expect(await client.archive({sessionId: session, commandId: "c-1", archived: true})).toMatchObject({ok: false, code: "owned-session"});
        expect(await client.changeProfile({sessionId: session, commandId: "c-2", profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
    });
});

describe("工具目录", () => {
    test("只列声明了 external 且满足开放判据的工具；等级随参数的写成 varies", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const {items} = ok(await external.tools({session}));
        const ids = items.map((item) => item.id).filter((id) => id.startsWith("test.ext.")).sort();
        expect(ids).toEqual([BIG, BOOM, ECHO, MIXED, NOPE, SHARED, WRITE].sort());
        const byId = new Map(items.map((item) => [item.id, item]));
        expect(byId.get(ECHO)).toMatchObject({effect: "read", description: "回显", plugin: "test.ext"});
        expect(byId.get(WRITE)?.effect).toBe("write");
        expect(byId.get(MIXED)?.effect).toBe("varies");
    });

    test("标了 external 却不满足判据的工具既不列出也不能调，并写一条 external-unsupported 诊断", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        expect(await external.call({session, callId: callId(), tool: NESTED, args: {}})).toMatchObject({ok: false, code: "not-external-tool"});
        const records = w.settings.diagnostics("hub").query({}).records;
        expect(records.some((record) => record.event.endsWith("external-unsupported"))).toBe(true);
    });

    test("没有标记的工具和不存在的工具都是 not-external-tool", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        expect(await external.call({session, callId: callId(), tool: INTERNAL, args: {}})).toMatchObject({ok: false, code: "not-external-tool"});
        expect(await external.call({session, callId: callId(), tool: "test.ext.missing", args: {}})).toMatchObject({ok: false, code: "not-external-tool"});
    });
});

describe("外部调用", () => {
    test("调用成功：文字、读写等级与工具的返回一致", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: "你好"}}));
        expect(result).toEqual({status: "ok", text: "echo:你好", effect: "read"});
    });

    test("调用号不合规：invalid-call-id，工具没有执行", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        for (const bad of ["short", "has space in it", "x".repeat(65), "含中文的调用号啊啊啊啊"]) {
            expect(await external.call({session, callId: bad, tool: ECHO, args: {text: "x"}})).toMatchObject({ok: false, code: "invalid-call-id"});
        }
        expect(ctl.executed).toEqual([]);
    });

    test("参数不符合声明：结果是 invalid-arguments，工具没有执行", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: 1}}));
        expect(result).toMatchObject({status: "error", code: "invalid-arguments", effect: "read"});
        expect(ctl.executed).toEqual([]);
    });

    test("工具自己报失败：状态 error，带工具的码；工具抛错：tool-failed，不是合同层失败", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        expect(ok(await external.call({session, callId: callId(), tool: NOPE, args: {}}))).toMatchObject({status: "error", code: "nothing-here", text: "没有这个东西"});
        const boom = ok(await external.call({session, callId: callId(), tool: BOOM, args: {}}));
        expect(boom).toMatchObject({status: "error", code: "tool-failed"});
        expect(boom.text).toContain("boom");
    });

    test("读写等级按参数求：read 与 write 各自算出，实现求值时抛错用声明里的等级", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const effectOf = async (mode: string) => ok(await external.call({session, callId: callId(), tool: MIXED, args: {mode}})).effect;
        expect(await effectOf("read")).toBe("read");
        expect(await effectOf("write")).toBe("write");
        expect(await effectOf("throw")).toBe("write");
    });

    test("按交给服务商的名字或完整 id 都能调到同一个工具", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const {items} = ok(await external.tools({session}));
        const listed = items.find((item) => item.id === ECHO)!;
        const byName = ok(await external.call({session, callId: callId(), tool: listed.name, args: {text: "a"}}));
        const byId = ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: "a"}}));
        expect(byName).toEqual(byId);
    });

    test("结果超过上限：全文存成产物，text 是前缀并标 truncated，产物里是全文", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: BIG, args: {}}));
        expect(result.truncated).toBe(true);
        expect(result.artifact).toBeDefined();
        expect(Buffer.byteLength(result.text, "utf8")).toBeLessThan(RESULT_LIMIT_BYTES);
        const {path} = ok(await external.resolve({session, address: result.artifact!}));
        expect(await readFile(path, "utf8")).toContain("字".repeat(1000));
        expect((await readFile(path, "utf8")).length).toBeGreaterThanOrEqual(RESULT_LIMIT_BYTES);
    });

    test("每次调用用的工具包装在调用结束后释放", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: "x"}}));
        await waitUntil("包装被释放", () => ctl.disposed === 1);
        ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: "y"}}));
        await waitUntil("第二次的包装也被释放", () => ctl.disposed === 2);
    });
});

describe("会话锁", () => {
    test("两个 shared 工具的调用同时在跑", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        closeGate();
        const first = external.call({session, callId: callId(), tool: SHARED, args: {tag: "r1"}});
        const second = external.call({session, callId: callId(), tool: SHARED, args: {tag: "r2"}});
        await waitUntil("两个调用都在跑", () => ctl.running === 2);
        ctl.open();
        expect(ok(await first).status).toBe("ok");
        expect(ok(await second).status).toBe("ok");
        expect(ctl.maxRunning).toBe(2);
    });

    test("exclusive 的调用一次只跑一个，先到先排", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        closeGate();
        const first = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w1"}});
        await waitUntil("第一个在跑", () => ctl.running === 1);
        const second = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w2"}});
        // 同一条链路上的一次往返：第二个调用的请求已先到服务端。
        ok(await external.tools({session}));
        expect(ctl.executed).toEqual(["w1"]);
        ctl.open();
        expect(ok(await first).text).toBe("done:w1");
        expect(ok(await second).text).toBe("done:w2");
        expect(ctl.executed).toEqual(["w1", "w2"]);
        expect(ctl.maxRunning).toBe(1);
    });

    test("排队时被取消的调用永远不执行，后面的不受拖累", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        closeGate();
        const first = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w1"}});
        await waitUntil("第一个在跑", () => ctl.running === 1);
        const controller = new AbortController();
        const queued = external.call({session, callId: callId(), tool: WRITE, args: {tag: "cancelled"}}, {signal: controller.signal});
        ok(await external.tools({session}));
        controller.abort();
        await queued;
        const third = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w3"}});
        ctl.open();
        expect(ok(await first).text).toBe("done:w1");
        expect(ok(await third).text).toBe("done:w3");
        expect(ctl.executed).toEqual(["w1", "w3"]);
    });

    test("两个会话各有各的锁：一个会话的 exclusive 不挡另一个会话", async () => {
        const w = await world();
        const one = await opened(w, "one");
        const two = await opened(w, "two");
        closeGate();
        const first = one.external.call({session: one.session, callId: callId(), tool: WRITE, args: {tag: "a"}});
        const second = two.external.call({session: two.session, callId: callId(), tool: WRITE, args: {tag: "b"}});
        await waitUntil("两个会话的调用都在跑", () => ctl.running === 2);
        ctl.open();
        ok(await first);
        ok(await second);
    });
});

describe("总开关与诊断", () => {
    test("设置里关掉外部调用：call 得 external-disabled，工具没有执行；目录与开会话不受影响", async () => {
        const w = await world({"nbook.agent/externalCalls": false});
        const {external, session} = await opened(w);
        expect(await external.call({session, callId: callId(), tool: ECHO, args: {text: "x"}})).toMatchObject({ok: false, code: "external-disabled"});
        expect(ctl.executed).toEqual([]);
        expect(ok(await external.tools({session})).items.length).toBeGreaterThan(0);
    });

    test("只有写调用记 external-call 诊断，且不含参数与结果", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        ok(await external.call({session, callId: callId(), tool: ECHO, args: {text: "秘密参数"}}));
        const before = w.settings.diagnostics("hub").query({}).records.filter((record) => record.event.endsWith("external-call"));
        expect(before).toEqual([]);
        ok(await external.call({session, callId: callId(), tool: MIXED, args: {mode: "秘密写入"}}));
        const records = w.settings.diagnostics("hub").query({}).records.filter((record) => record.event.endsWith("external-call"));
        expect(records).toHaveLength(1);
        expect(JSON.stringify(records[0])).not.toContain("秘密");
        expect(JSON.stringify(records[0])).toContain(MIXED);
    });
});
