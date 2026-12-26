/**
 * 远程合同 `nbook.agent/external`（w00035 t01 plan/external.md）：命令行位置（`tui`）的客户端经真实的远程链路调用服务端的
 * `nbook.agent`，工具由测试插件贡献并走真实的 `AgentTools` 包装。作品相关的部分（真实项目子进程与设定工具）见
 * `canon/agent-external.test.ts`。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {mkdir, readFile, realpath, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {RELOAD_DELAY_MS} from "nbook/plugins/settings/backend/layer-owner";

import {externalSessionId} from "./backend/external/sessions";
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
const PAIR = "test.ext.pair";
const CYCLE = "test.ext.cycle";
/** 1x1 的 PNG。 */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const WATCH = "test.ext.watch";
const SLOW = "test.slow.write";
const INTERNAL = "test.ext.internal";

/** 工具实现的观察点：每个用例开头重置。`gate` 不为空时 `WRITE` 与 `SHARED` 停在上面，直到 `open()`。 */
const ctl = {
    executed: [] as string[],
    running: 0,
    maxRunning: 0,
    disposed: 0,
    gate: null as Promise<void> | null,
    open: () => undefined as void,
    /** `PAIR` 的调用按标签各停一道门：`finish(tag)` 放行那一个。 */
    pairGates: new Map<string, () => void>(),
    /** `PAIR` 的实现建了几次：同一会话的包装共用时只建一次。 */
    created: 0,
    /** 工具在执行时看到的取消信号（`SIGNAL_TOOL`）。 */
    signals: [] as AbortSignal[],
};
beforeEach(() => {
    ctl.executed = [];
    ctl.running = 0;
    ctl.maxRunning = 0;
    ctl.disposed = 0;
    ctl.gate = null;
    ctl.open = () => undefined;
    ctl.pairGates = new Map();
    ctl.created = 0;
    ctl.signals = [];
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
    [PAIR]: {description: "读，可并发，按标签各停一道门，有 dispose", parameters: {...object, properties: {tag: {type: "string"}}, required: ["tag"]}, version: "1", effect: "read", concurrency: "shared", external: true},
    [WATCH]: {description: "写，独占，记下取消信号", parameters: object, version: "1", effect: "write", concurrency: "exclusive", external: true},
    [CYCLE]: {description: "返回的 details 无法序列化", parameters: object, version: "1", effect: "write", external: true},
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

const implementations: Record<string, () => {execute: (args: Record<string, unknown>, context: {readonly signal: AbortSignal}) => Promise<unknown>; dispose?: () => void; effect?: never}> = {
    [ECHO]: () => ({execute: async (args) => {
        ctl.executed.push(String(args["text"]));
        return `echo:${String(args["text"])}`;
    }, dispose: () => void (ctl.disposed += 1)}),
    [WRITE]: () => ({execute: async (args) => gated(String(args["tag"]))}),
    [SHARED]: () => ({execute: async (args) => gated(String(args["tag"]))}),
    [MIXED]: () => ({execute: async (args) => `mixed:${String(args["mode"])}`}),
    [BOOM]: () => ({execute: () => Promise.reject(new Error("boom"))}),
    [NOPE]: () => ({execute: async () => ({text: "没有这个东西", status: "error", code: "nothing-here"})}),
    [BIG]: () => ({execute: async () => ({text: "字".repeat(RESULT_LIMIT_BYTES), details: {marker: "details-only-in-artifact"}})}),
    [PAIR]: () => {
        ctl.created += 1;
        return {execute: async (args) => {
            const tag = String(args["tag"]);
            ctl.executed.push(tag);
            await new Promise<void>((resolve) => void ctl.pairGates.set(tag, resolve));
            return `done:${tag}`;
        }, dispose: () => void (ctl.disposed += 1)};
    },
    [WATCH]: () => ({execute: async (_args, context) => {
        ctl.signals.push(context.signal);
        ctl.executed.push("watch");
        ctl.running += 1;
        try {
            await ctl.gate;
        } finally {
            ctl.running -= 1;
        }
        return "watched";
    }}),
    [CYCLE]: () => ({execute: async () => {
        ctl.executed.push("cycle");
        return {text: "已经写入", details: {big: 1n}};
    }}),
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

const paths = new Map<AgentWorld, {readonly path: string; readonly userSettings: Record<string, unknown>}>();
async function world(userSettings: Record<string, unknown> = {}): Promise<AgentWorld> {
    counter += 1;
    const path = join(root, `w${String(counter)}`);
    // 这个文件看的是会话、锁与结果，写入一律放行；审批见 external-approvals.test.ts。
    const settings = {"nbook.agent/externalApprovalMode": "allow-writes", ...userSettings};
    const created = await agentWorld(path, {plugins: [contributor], userSettings: settings});
    worlds.push(created);
    paths.set(created, {path, userSettings: settings});
    return created;
}

/** 真的重启服务端：关掉整个场地，在同一个状态根上再起一个（会话目录留着，进程内状态全丢）。 */
async function restarted(old: AgentWorld): Promise<AgentWorld> {
    const kept = paths.get(old)!;
    worlds.splice(worlds.indexOf(old), 1);
    await old.close();
    const created = await agentWorld(kept.path, {plugins: [contributor], userSettings: kept.userSettings});
    worlds.push(created);
    paths.set(created, kept);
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
    test("外部调用只看外部 Agent 那一项：新对话设成先问，外部写入照样不问（permissions.md 输出 22、31）", async () => {
        const w = await world({"nbook.agent/approvalMode": "ask", "nbook.agent/externalApprovalMode": "yolo"});
        const {external, session} = await opened(w);
        expect(ok<{status: string}>(await external.call({session, callId: callId(), tool: "write", args: {path: "user://notes.md", content: "x"}}))).toMatchObject({status: "ok"});
    });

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

    test("会话头标着外部 Profile 与归属，Profile 在目录里可用", async () => {
        const w = await world();
        const {session} = await opened(w);
        const header = await w.service.header(session);
        expect(header).toMatchObject({ok: true, value: {profile: EXTERNAL_PROFILE, owner: {plugin: "nbook.agent", id: session}}});
        expect(w.service.profiles().find((entry) => entry.key === EXTERNAL_PROFILE)).toMatchObject({status: "ok"});
    });

    test("resolve 的失败：写错的地址、没有作品的 project://、不存在的文件、没有本机路径的虚拟根各得对应的码，成功时给服务端上的绝对路径（agent.external 失败表）", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const refused = (code: string) => ({ok: false, code});
        expect(await external.resolve({session, address: "不是地址"})).toMatchObject(refused("invalid-address"));
        // 会话没有作品（open 时 project 为 null）：project:// 没有对应的作品。
        expect(await external.resolve({session, address: "project://a.md"})).toMatchObject(refused("no-project"));
        expect(await external.resolve({session, address: "user://没有这个文件.md"})).toMatchObject(refused("not-found"));
        // 没有对应本机路径的虚拟根：不给路径。
        expect(await external.resolve({session, address: "sessions://"})).toMatchObject(refused("address-denied"));
        expect(ok(await external.resolve({session, address: `sessions://${session}/home`})).path).toEndWith(`${session}/home`);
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

    test("相对路径的目录在合同层被拒（invalid-input），不会按服务端的工作目录解析成同一个会话", async () => {
        const w = await world();
        const {external} = await w.tui("tui-relative");
        for (const cwd of [".", "book", "../x", "~/book"]) {
            expect([cwd, await external.open({client: {name: "c"}, cwd, project: null, session: null})]).toMatchObject([cwd, {ok: false, code: "invalid-input"}]);
        }
        expect(await external.open({client: {name: "c"}, cwd: join(root, "cwd", "absolute-ok"), project: null, session: null})).toMatchObject({ok: true});
    });

    test("没有目录也没有作品：按客户端名建一个不绑作品的会话；找不到的作品：project-not-found", async () => {
        const w = await world();
        const {external} = await w.tui("tui-keys");
        const bare = ok(await external.open({client: {name: "c"}, cwd: null, project: null, session: null}));
        expect(bare).toEqual({session: externalSessionId("c", "unbound", ""), project: null, created: true});
        expect(ok(await external.open({client: {name: "c"}, cwd: null, project: null, session: null}))).toEqual({...bare, created: false});
        expect(await external.open({client: {name: "c"}, cwd: null, project: "no-such-book", session: null})).toMatchObject({ok: false, code: "project-not-found"});
    });

    test("客户端名要显示在审批卡上：带控制字符、能改变文字方向的字符或只有空白的得 invalid-client，不建会话", async () => {
        const w = await world();
        const {external} = await w.tui("tui-names");
        for (const name of ["a\nb", "co\u202edex", "  "]) {
            expect(await external.open({client: {name}, cwd: null, project: null, session: null})).toMatchObject({ok: false, code: "invalid-client"});
        }
    });

    test("手里已有句柄时只核对归属，原样交回，不认识的句柄得 not-external-session", async () => {
        const w = await world();
        const first = await opened(w);
        const again = ok(await first.external.open({client: {name: "claude-code"}, cwd: null, project: null, session: first.session}));
        expect(again).toEqual({session: first.session, project: null, created: false});
        expect(await first.external.open({client: {name: "claude-code"}, cwd: null, project: null, session: "external-0000000000000000"})).toMatchObject({ok: false, code: "not-external-session"});
    });
});

describe("服务端重启", () => {
    test("重启后手里的旧会话 id 先走会话头校验，照常能 open、tools、context、resolve、call，同一个目录再 open 得到同一个会话", async () => {
        const first = await world();
        const before = await opened(first, "restart");
        await mkdir(join(first.stateRoot, "user"), {recursive: true});
        await writeFile(join(first.stateRoot, "user", "AGENTS.md"), "规则");
        ok(await before.external.call({session: before.session, callId: callId(), tool: ECHO, args: {text: "重启前"}}));

        const second = await restarted(first);
        const {external} = await second.tui("tui-after-restart");
        expect(ok(await external.open({client: {name: "claude-code"}, cwd: null, project: null, session: before.session}))).toEqual({session: before.session, project: null, created: false});
        expect(ok(await external.tools({session: before.session})).items.map((item) => item.id)).toContain(ECHO);
        expect(ok(await external.call({session: before.session, callId: callId(), tool: ECHO, args: {text: "重启后"}}))).toEqual({status: "ok", text: "echo:重启后", effect: "read"});
        expect(ok(await external.context({session: before.session})).project).toBeNull();
        expect(ok(await external.resolve({session: before.session, address: "user://AGENTS.md"})).path).toContain("AGENTS.md");
        const again = ok(await external.open({client: {name: "claude-code"}, cwd: join(root, "cwd", "restart"), project: null, session: null}));
        expect(again).toEqual({session: before.session, project: null, created: false});
        // 重启后不认识的句柄照样被拒：校验靠会话头，不靠进程内记着谁开过。
        expect(await external.call({session: "external-0000000000000000", callId: callId(), tool: ECHO, args: {text: "x"}})).toMatchObject({ok: false, code: "not-external-session"});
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

    test("会话头里的 owner.id 不是会话自己的 id：即使 plugin 与前缀都对也得 not-external-session，工具没有执行", async () => {
        const w = await world();
        const {external} = await opened(w);
        // 门面按调用方盖章，别的插件造不出 plugin 为 nbook.agent 的 owner：直接写一份会话头，现场就是有人手造了目录。
        const id = "external-forgedowner0000";
        const directory = join(w.stateRoot, "agent", "sessions", id);
        await mkdir(directory, {recursive: true});
        await writeFile(join(directory, "session.jsonl"), `${JSON.stringify({format: 1, id, createdAt: 1, profile: EXTERNAL_PROFILE, questions: "user", owner: {plugin: "nbook.agent", id: "external-someoneelse000"}})}\n`);
        const refused = {ok: false, code: "not-external-session"};
        expect(await external.call({session: id, callId: callId(), tool: ECHO, args: {text: "x"}})).toMatchObject(refused);
        expect(await external.tools({session: id})).toMatchObject(refused);
        expect(await external.context({session: id})).toMatchObject(refused);
        expect(await external.resolve({session: id, address: "user://AGENTS.md"})).toMatchObject(refused);
        expect(await external.open({client: {name: "c"}, cwd: null, project: null, session: id})).toMatchObject(refused);
        expect(ctl.executed).toEqual([]);
    });

    test("外部会话 fork 出来的会话没有归属：四个方法与 open 的句柄都得 not-external-session", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const forked = await w.service.session(session).fork({commandId: "fork-external-1"});
        if (!forked.ok) throw new Error(`fork failed: ${forked.code}`);
        const id = forked.value.sessionId;
        expect(id.startsWith("external-")).toBe(false);
        const refused = {ok: false, code: "not-external-session"};
        expect(await external.call({session: id, callId: callId(), tool: ECHO, args: {text: "x"}})).toMatchObject(refused);
        expect(await external.tools({session: id})).toMatchObject(refused);
        expect(await external.context({session: id})).toMatchObject(refused);
        expect(await external.resolve({session: id, address: "user://AGENTS.md"})).toMatchObject(refused);
        expect(await external.open({client: {name: "c"}, cwd: null, project: null, session: id})).toMatchObject(refused);
        expect(ctl.executed).toEqual([]);
    });

    test("外部会话不出现在会话列表里；窗口对它归档、换 Profile、回退、切分支都得 owned-session", async () => {
        const w = await world();
        const {session} = await opened(w);
        const {client} = await w.window("browser-1");
        for (const filter of [{}, {background: true}, {archived: false, background: false}]) {
            expect(ok(await client.list(filter)).map((entry) => entry.id)).not.toContain(session);
        }
        // 对照：同一个列表里，没有归属的普通会话是列得出来的。
        const internal = await w.service.create({profile: MAIN_PROFILE});
        if (!internal.ok) throw new Error(internal.code);
        expect(ok(await client.list({})).map((entry) => entry.id)).toContain(internal.value.id);
        expect(await client.archive({sessionId: session, commandId: "c-1", archived: true})).toMatchObject({ok: false, code: "owned-session"});
        expect(await client.changeProfile({sessionId: session, commandId: "c-2", profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
        expect(await client.rewind({sessionId: session, commandId: "c-3", to: null})).toMatchObject({ok: false, code: "owned-session"});
        expect(await w.service.session(session).switchBranch({commandId: "c-4", node: "n"})).toMatchObject({ok: false, code: "owned-session"});
    });

    test("只有会话头的旧外部会话：open 按同参数补成完整的，之后照常调用", async () => {
        const w = await world();
        const cwd = join(root, "cwd", "header-only");
        await mkdir(cwd, {recursive: true});
        const id = externalSessionId("claude-code", "cwd", await realpath(cwd));
        const directory = join(w.stateRoot, "agent", "sessions", id);
        await mkdir(directory, {recursive: true});
        const log = join(directory, "session.jsonl");
        const headerLine = `${JSON.stringify({format: 1, id, createdAt: 1, profile: EXTERNAL_PROFILE, questions: "user", owner: {plugin: "nbook.agent", id}})}\n`;
        await writeFile(log, headerLine);
        const {external} = await w.tui("tui-header-only");
        expect(ok(await external.open({client: {name: "claude-code"}, cwd, project: null, session: null})).session).toBe(id);
        expect((await readFile(log, "utf8")).length).toBeGreaterThan(headerLine.length);
        expect(ok(await external.call({session: id, callId: callId(), tool: ECHO, args: {text: "补完后"}})).text).toBe("echo:补完后");
    });
});

describe("工具目录", () => {
    test("只列声明了 external 且满足开放判据的工具；等级随参数的写成 varies", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const {items} = ok(await external.tools({session}));
        const ids = items.map((item) => item.id).filter((id) => id.startsWith("test.ext.")).sort();
        expect(ids).toEqual([BIG, BOOM, CYCLE, ECHO, MIXED, NOPE, PAIR, SHARED, WATCH, WRITE].sort());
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

    test("工具交回图片：远程合同的结果里没有图片，文字写明几张、用 nbook path 取路径", async () => {
        const w = await world();
        await mkdir(join(w.stateRoot, "user"), {recursive: true});
        await writeFile(join(w.stateRoot, "user", "cover.png"), Buffer.from(PNG, "base64"));
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: "read", args: {path: "user://cover.png"}}));
        expect(result.status).toBe("ok");
        expect(result).not.toHaveProperty("images");
        expect(result.text).toContain("1 image(s)");
        expect(result.text).toContain("nbook path");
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

    test("工具自己报失败：状态 error，带工具的码；工具抛错：tool-threw，不是合同层失败", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        expect(ok(await external.call({session, callId: callId(), tool: NOPE, args: {}}))).toMatchObject({status: "error", code: "nothing-here", text: "没有这个东西"});
        const boom = ok(await external.call({session, callId: callId(), tool: BOOM, args: {}}));
        expect(boom).toMatchObject({status: "error", code: "tool-threw"});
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

    test("结果超过上限：全文存成产物，text 不超过 64 KiB 并标 truncated，details 缺省，产物里是全文与 details", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: BIG, args: {}}));
        expect(result.truncated).toBe(true);
        expect(result.artifact).toBeDefined();
        // 上限写成字面量：断言的是 Spec 的 64 KiB，不是代码里的常量。
        expect(Buffer.byteLength(result.text, "utf8")).toBeLessThanOrEqual(64 * 1024);
        expect(Buffer.byteLength(result.text, "utf8")).toBeGreaterThan(60 * 1024);
        expect(result.text.includes("\uFFFD")).toBe(false);
        expect("details" in result).toBe(false);
        const {path} = ok(await external.resolve({session, address: result.artifact!}));
        const full = await readFile(path, "utf8");
        expect(full).toContain("字".repeat(1000));
        expect(full.length).toBeGreaterThanOrEqual(RESULT_LIMIT_BYTES);
        expect(full).toContain("details-only-in-artifact");
    });

    test("工具返回的 details 无法序列化（BigInt）：交回工具失败 tool-threw，不是链路错误；工具已经执行过一次", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const result = ok(await external.call({session, callId: callId(), tool: CYCLE, args: {}}));
        expect(result).toMatchObject({status: "error", code: "tool-threw", effect: "write"});
        expect(ctl.executed).toEqual(["cycle"]);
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

describe("规则文件", () => {
    test("context 读规则文件按字符边界截到 32 KiB，不留半个汉字", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        await mkdir(join(w.stateRoot, "user"), {recursive: true});
        // 每个字三字节，32768 字节正好落在第 10923 个字的中间。
        await writeFile(join(w.stateRoot, "user", "AGENTS.md"), "字".repeat(20_000));
        const rules = ok(await external.context({session})).rules;
        const user = rules.find((rule) => rule.address === "user://AGENTS.md")!;
        expect(user.exists).toBe(true);
        expect(Buffer.byteLength(user.text!, "utf8")).toBeLessThanOrEqual(32 * 1024);
        expect(user.text).toBe("字".repeat(10_922));
    });
});

describe("包装的持有", () => {
    test("提供方撤回：在途的调用照常完成，包装释放一次，之后这个工具不再开放", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const retracted = "test.retract.write";
        let finish: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const declaration = agentTool(retracted, {description: "会被撤回的写工具", parameters: object, version: "1", effect: "write", concurrency: "exclusive", external: true});
        const registered = await w.register({id: "test.retract", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: [declaration.activationEvent],
            contributions: [declaration.contribution],
            activate: () => ({contributions: {"agent.tools": {[retracted]: {create: () => ({
                execute: async () => {
                    ctl.running += 1;
                    await gate;
                    return "retract-done";
                },
                dispose: () => void (ctl.disposed += 1),
            })}}}}),
        })]});
        const running = external.call({session, callId: callId(), tool: retracted, args: {}});
        await waitUntil("工具在跑", () => ctl.running === 1);
        // 撤回要等在途的调用收口，所以不 await：先放行，再等撤回完成。
        const stopped = registered.stop();
        finish();
        expect(ok(await running)).toMatchObject({status: "ok", text: "retract-done"});
        await stopped;
        await waitUntil("包装释放", () => ctl.disposed === 1);
        expect(await external.call({session, callId: callId(), tool: retracted, args: {}})).toMatchObject({ok: false, code: "not-external-tool"});
        expect(ctl.disposed).toBe(1);
    });

    test("同一会话里重叠的调用共用包装：先结束的不提前释放它，后来的调用接着用，全部结束后才释放一次", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        const first = external.call({session, callId: callId(), tool: PAIR, args: {tag: "p1"}});
        const second = external.call({session, callId: callId(), tool: PAIR, args: {tag: "p2"}});
        await waitUntil("两个调用都在跑", () => ctl.pairGates.size === 2);
        ctl.pairGates.get("p1")!();
        expect(ok(await first).text).toBe("done:p1");
        // p2 还在跑：这时来的调用与它共用同一个包装，不新建工具实现。
        const third = external.call({session, callId: callId(), tool: PAIR, args: {tag: "p3"}});
        await waitUntil("第三个调用在跑", () => ctl.pairGates.has("p3"));
        expect(ctl.created).toBe(1);
        expect(ctl.disposed).toBe(0);
        ctl.pairGates.get("p2")!();
        ctl.pairGates.get("p3")!();
        expect(ok(await second).text).toBe("done:p2");
        expect(ok(await third).text).toBe("done:p3");
        await waitUntil("都结束后包装释放", () => ctl.disposed === 1);
        expect(ctl.created).toBe(1);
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
        // 取消的是一次写调用：链路层对写调用只能说“不知道有没有生效”（unknown-outcome，原因 cancelled）；服务端把它出队，工具没有执行。
        expect(await queued).toMatchObject({ok: false, code: "unknown-outcome", cause: "cancelled"});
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

describe("取消", () => {
    test("执行中被取消：调用方立即得到 unknown-outcome（原因 cancelled）；工具看到信号触发但不被打断，会话锁在它结束前不放", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        closeGate();
        const controller = new AbortController();
        const running = external.call({session, callId: callId(), tool: WATCH, args: {}}, {signal: controller.signal});
        await waitUntil("工具在跑", () => ctl.running === 1);
        expect(ctl.signals[0]!.aborted).toBe(false);
        controller.abort();
        expect(await running).toMatchObject({ok: false, code: "unknown-outcome", cause: "cancelled"});
        await waitUntil("服务端的工具收到取消信号", () => ctl.signals[0]!.aborted);
        // 工具没有被打断：它还在跑，后面的写调用排在它后面。
        expect(ctl.running).toBe(1);
        const after = external.call({session, callId: callId(), tool: WRITE, args: {tag: "after"}});
        ok(await external.tools({session}));
        expect(ctl.executed).toEqual(["watch"]);
        ctl.open();
        expect(ok(await after).text).toBe("done:after");
        expect(ctl.executed).toEqual(["watch", "after"]);
    });
});

describe("到达顺序", () => {
    test("会话锁按调用到达的先后排队：先到的写调用的提供方还在激活，后到的写调用不抢在它前面", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        let activated: () => void = () => undefined;
        const slowActivation = new Promise<void>((resolve) => {
            activated = resolve;
        });
        const slow = agentTool(SLOW, {description: "激活很慢的提供方里的写工具", parameters: object, version: "1", effect: "write", concurrency: "exclusive", external: true});
        const registered = await w.register({id: "test.slow", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: [slow.activationEvent],
            contributions: [slow.contribution],
            activate: async () => {
                await slowActivation;
                return {contributions: {"agent.tools": {[SLOW]: {create: () => ({execute: async () => {
                    ctl.executed.push("slow");
                    return "slow-done";
                }})}}}};
            },
        })]});
        try {
            const first = external.call({session, callId: callId(), tool: SLOW, args: {}});
            // 同一条链路上的往返：慢工具的请求已先到服务端。
            await external.resolve({session, address: "user://AGENTS.md"});
            const second = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w2"}});
            await external.resolve({session, address: "user://AGENTS.md"});
            expect(ctl.executed).toEqual([]);
            activated();
            expect(ok(await first).text).toBe("slow-done");
            expect(ok(await second).text).toBe("done:w2");
            expect(ctl.executed).toEqual(["slow", "w2"]);
        } finally {
            activated();
            await registered.stop();
        }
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

    test("调用执行中把设置关掉：它正常完成，之后新的 call 得 external-disabled", async () => {
        const w = await world();
        const {external, session} = await opened(w);
        // 探测设置用另一个会话：同一个会话里的调用都在写调用后面排队。
        const probing = await opened(w, "probe");
        closeGate();
        const running = external.call({session, callId: callId(), tool: WRITE, args: {tag: "w1"}});
        await waitUntil("调用在跑", () => ctl.running === 1);
        const settings = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, unknown>;
        await writeFile(w.settings.userFile, JSON.stringify({...settings, "nbook.agent/externalCalls": false}));
        // 文件变化的重读按设置场地的手动时钟合并。
        await waitUntil("设置生效", async () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            const probe = await probing.external.call({session: probing.session, callId: callId(), tool: ECHO, args: {text: "探"}});
            return !probe.ok && probe.code === "external-disabled";
        });
        expect(ctl.running).toBe(1);
        ctl.open();
        expect(ok(await running)).toMatchObject({status: "ok", text: "done:w1"});
        expect(await external.call({session, callId: callId(), tool: WRITE, args: {tag: "w2"}})).toMatchObject({ok: false, code: "external-disabled"});
        // 开关生效前的探测调用可能执行过；关掉之后的写调用没有执行。
        expect(ctl.executed.filter((tag) => tag.startsWith("w"))).toEqual(["w1"]);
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
