/**
 * 外部调用的审批（docs/specs/agent/external.md 输出 17 到 20、验收 12 到 15）：命令行位置的客户端经真实链路调用，窗口经
 * `nbook.agent/external-approvals` 看到事项并应答；判定走产品的审批钩子，5 分钟的等待用场地的手动时钟推进。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {RELOAD_DELAY_MS} from "nbook/plugins/settings/backend/layer-owner";
import {LEDGER_POINT} from "nbook/plugins/files/shared/ledger";
import type {Ledger, LedgerEntry} from "nbook/plugins/files/shared/ledger";
import {createStoppingNotices} from "nbook/server/stopping";
import {serverStoppingKey} from "nbook/shared/host";

import {APPROVAL_WAIT_MS} from "./backend/external/approvals";
import type {Rule} from "./shared/permissions";
import {agentSessionsContract} from "./shared/remote";
import {createExternalApprovals} from "./web/external-approvals";
import type {ExternalApprovals} from "./web/external-approvals";
import {externalApprovalsContract} from "./shared/external-approvals";
import type {ExternalApprovalItem} from "./shared/external-approvals";
import {agentTool} from "./shared/points";
import {agentWorld} from "./testing/world";
import type {AgentWorld, ExternalClient} from "./testing/world";

const READ = "test.appr.read";
const WRITE = "test.appr.write";
const OTHER = "test.appr.other";

let root = "";
let counter = 0;
const worlds: AgentWorld[] = [];
/** 执行过的写入，按先后。`gate` 不为空时写入停在上面。 */
let executed: string[] = [];
let gate: Promise<void> | null = null;
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "external-approvals");
});
beforeEach(() => {
    executed = [];
    ledger = [];
    gate = null;
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const contributor: PluginDefinition = (() => {
    const parameters = {type: "object", additionalProperties: false, properties: {tag: {type: "string"}}, required: ["tag"]};
    const tools = [
        agentTool(READ, {description: "读", parameters, version: "1", effect: "read", concurrency: "shared", external: true}),
        agentTool(WRITE, {description: "写", parameters, version: "1", effect: "write", external: true}),
        agentTool(OTHER, {description: "另一个写", parameters, version: "1", effect: "write", external: true}),
    ];
    const write = {create: () => ({execute: async (args: Readonly<Record<string, unknown>>) => {
        executed.push(String(args["tag"]));
        await gate;
        return `wrote:${String(args["tag"])}`;
    }})};
    return {id: "test.appr", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: tools.map((tool) => tool.activationEvent),
        contributions: tools.map((tool) => tool.contribution),
        activate: () => ({contributions: {"agent.tools": {
            [READ]: {create: () => ({execute: async (args: Readonly<Record<string, unknown>>) => `read:${String(args["tag"])}`})},
            [WRITE]: write,
            [OTHER]: write,
        }}}),
    })]};
})();

/** 文件服务的记账者：以后的正文历史接在同一个位置，收到什么就能还原什么。 */
let ledger: LedgerEntry[] = [];
const LEDGER = "nbook.test-ledger";
const recorder: Ledger = {record: async (entry) => void ledger.push(entry)};
const ledgerPlugin: PluginDefinition = {id: LEDGER, entries: [defineEntry({
    id: "server",
    location: "server",
    activationEvents: ["onStartup"],
    contributions: [{capability: LEDGER_POINT, id: LEDGER, declaration: {}}],
    activate: () => ({contributions: {[LEDGER_POINT]: {[LEDGER]: recorder}}}),
})]};

interface Scene {
    readonly w: AgentWorld;
    readonly path: string;
    readonly approvals: ReturnType<typeof useApprovals>;
    /** 这个窗口的远程入口：窗口里那张卡的数据层用它。 */
    readonly remote: Awaited<ReturnType<AgentWorld["window"]>>["remote"];
    items(): Promise<readonly ExternalApprovalItem[]>;
    /** 等到恰好有 `count` 张卡。 */
    waiting(count: number): Promise<readonly ExternalApprovalItem[]>;
}

const useApprovals = (remote: Awaited<ReturnType<AgentWorld["window"]>>["remote"]) => remote.use(externalApprovalsContract);

async function scene(userSettings: Record<string, unknown> = {}, options: {readonly path?: string} & Pick<NonNullable<Parameters<typeof agentWorld>[1]>, "capabilities"> = {}): Promise<Scene> {
    counter += 1;
    const path = options.path ?? join(root, `w${String(counter)}`);
    const w = await agentWorld(path, {plugins: [contributor, ledgerPlugin], userSettings: {"nbook.agent/externalApprovalMode": "ask", ...userSettings}, ...(options.capabilities === undefined ? {} : {capabilities: options.capabilities})});
    worlds.push(w);
    const {remote} = await w.window(`window-${String(counter)}`);
    const approvals = useApprovals(remote);
    const items = async (): Promise<readonly ExternalApprovalItem[]> => ok(await approvals.list({})).items;
    return {w, path, approvals, remote, items, waiting: async (count) => {
        let last: readonly ExternalApprovalItem[] = [];
        await waitUntil(`等 ${String(count)} 张审批卡`, async () => (last = await items()).length === count);
        return last;
    }};
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

let clientNumber = 0;
async function client(w: AgentWorld, name = "codex"): Promise<{readonly session: string; call(tool: string, args: Record<string, unknown>, extra?: {readonly callId?: string; readonly resend?: true; readonly signal?: AbortSignal}): ReturnType<ExternalClient["call"]>}> {
    clientNumber += 1;
    const {external} = await w.tui(`tui-${String(clientNumber)}`);
    const {session} = ok(await external.open({client: {name}, cwd: null, project: null, session: null}));
    return {session, call: (tool, args, extra = {}) => external.call({session, callId: extra.callId ?? crypto.randomUUID(), tool, args, ...(extra.resend === undefined ? {} : {resend: extra.resend})}, extra.signal === undefined ? undefined : {signal: extra.signal})};
}

describe("问用户", () => {
    test("写入要批准才执行；等待时同一会话的读照常返回，批准后执行并撤下卡片", async () => {
        const {w, approvals, items, waiting} = await scene();
        const codex = await client(w);
        const writing = codex.call(WRITE, {tag: "一"});
        const [item] = await waiting(1);
        expect(item).toMatchObject({client: "codex", project: null, tool: WRITE, args: {tag: "一"}, effect: "write"});
        expect(ok(await codex.call(READ, {tag: "旁边"}))).toMatchObject({status: "ok", text: "read:旁边"});
        expect(executed).toEqual([]);

        ok(await approvals.resolve({id: item!.id, decision: "allow"}));
        expect(ok(await writing)).toMatchObject({status: "ok", text: "wrote:一", effect: "write"});
        expect(await items()).toEqual([]);
        expect(await approvals.resolve({id: item!.id, decision: "deny"})).toMatchObject({ok: false, code: "unknown-interaction"});
    });

    test("拒绝带附言：得 user-denied 与附言，没有执行", async () => {
        const {w, approvals, waiting} = await scene();
        const writing = (await client(w)).call(WRITE, {tag: "x"});
        const [item] = await waiting(1);
        ok(await approvals.resolve({id: item!.id, decision: "deny", note: "第三段别动"}));
        const result = ok(await writing);
        expect(result).toMatchObject({status: "error", code: "user-denied"});
        expect(result.text).toContain("第三段别动");
        expect(executed).toEqual([]);
    });

    test("五分钟没有人应答：approval-expired，没有执行，卡片撤下", async () => {
        const {w, items, waiting} = await scene();
        const writing = (await client(w)).call(WRITE, {tag: "x"});
        await waiting(1);
        w.settings.clock.advance(APPROVAL_WAIT_MS - 1);
        expect(await items()).toHaveLength(1);
        w.settings.clock.advance(1);
        expect(ok(await writing)).toMatchObject({status: "error", code: "approval-expired"});
        expect(await items()).toEqual([]);
        expect(executed).toEqual([]);
    });

    test("调用方取消：卡片撤下，之后的批准不起作用", async () => {
        const {w, approvals, waiting} = await scene();
        const controller = new AbortController();
        const writing = (await client(w)).call(WRITE, {tag: "x"}, {signal: controller.signal});
        const [item] = await waiting(1);
        controller.abort();
        await writing;
        await waiting(0);
        expect(await approvals.resolve({id: item!.id, decision: "allow"})).toMatchObject({ok: false, code: "unknown-interaction"});
        expect(executed).toEqual([]);
    });

    test("等批准时用户关掉总开关：external-disabled，没有执行", async () => {
        const {w, items, waiting} = await scene();
        const writing = (await client(w)).call(WRITE, {tag: "x"});
        await waiting(1);
        const settings = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, unknown>;
        await writeFile(w.settings.userFile, JSON.stringify({...settings, "nbook.agent/externalCalls": false}));
        // 文件变化的重读按场地的手动时钟合并；推进的总量远小于五分钟，不会碰到到期。
        await waitUntil("卡片撤下", async () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            return (await items()).length === 0;
        });
        expect(await writing).toMatchObject({ok: false, code: "external-disabled"});
        expect(executed).toEqual([]);
    });

    test("改成放行写入：下一次判定就生效，已经在等的照旧等", async () => {
        const {w, approvals, items, waiting} = await scene();
        const asking = (await client(w)).call(WRITE, {tag: "在等"});
        const [card] = await waiting(1);
        // 同一次写入里另加一条拒绝读的规则当探针：探到它，说明这一版设置已经整份生效。
        const settings = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, unknown>;
        await writeFile(w.settings.userFile, JSON.stringify({...settings, "nbook.agent/externalApprovalMode": "allow-writes", "nbook.agent/permissionRules": [{tool: READ, action: "deny"}]}));
        const probe = await client(w, "probe");
        await waitUntil("设置生效", async () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            const read = ok(await probe.call(READ, {tag: "探"}));
            return read.status === "error" && read.code === "rule-denied";
        });
        // 同一会话的写入排在在等的那次后面，所以用另一个客户端。
        expect(ok(await (await client(w, "claude-code")).call(WRITE, {tag: "之后"}))).toMatchObject({status: "ok"});
        expect(executed).toEqual(["之后"]);
        expect((await items()).map((item) => item.id)).toEqual([card!.id]);
        ok(await approvals.resolve({id: card!.id, decision: "allow"}));
        expect(ok(await asking).status).toBe("ok");
        expect(executed).toEqual(["之后", "在等"]);
    });

    test("用户规则拒绝的不出卡：rule-denied；放行写入时也不出卡", async () => {
        const ruled = await scene({"nbook.agent/permissionRules": [{tool: WRITE, action: "deny", reason: "这个不许"}]});
        const denied = ok(await (await client(ruled.w)).call(WRITE, {tag: "x"}));
        expect(denied).toMatchObject({status: "error", code: "rule-denied"});
        expect(denied.text).toContain("这个不许");
        expect(executed).toEqual([]);

        const open = await scene({"nbook.agent/externalApprovalMode": "allow-writes"});
        expect(ok(await (await client(open.w)).call(WRITE, {tag: "y"}))).toMatchObject({status: "ok"});
        expect(executed).toEqual(["y"]);
    });

    test("没设过时是都放手：外部写入直接执行，不出卡", async () => {
        const w = await agentWorld(join(root, `default-${String(counter)}`), {plugins: [contributor, ledgerPlugin], userSettings: {}});
        worlds.push(w);
        expect(ok(await (await client(w)).call(WRITE, {tag: "z"}))).toMatchObject({status: "ok"});
        expect(executed).toEqual(["z"]);
    });
});

describe("本次运行期间都批准", () => {
    test("等着的同一个工具一起批准，别的工具照旧等；之后不再问；别的客户端与重启之后照问", async () => {
        const {w, path, approvals, items, waiting} = await scene();
        const codex = await client(w);
        const both = [codex.call(WRITE, {tag: "1"}), codex.call(WRITE, {tag: "2"})];
        await waiting(2);
        const other = codex.call(OTHER, {tag: "3"});
        const cards = await waiting(3);
        ok(await approvals.resolve({id: cards.find((card) => card.args["tag"] === "1")!.id, decision: "allow-session"}));
        expect((await Promise.all(both)).map((result) => ok(result).status)).toEqual(["ok", "ok"]);
        const [left] = await waiting(1);
        expect(left!.tool).toBe(OTHER);
        ok(await approvals.resolve({id: left!.id, decision: "deny"}));
        await other;

        expect(ok(await codex.call(WRITE, {tag: "4"})).status).toBe("ok");
        expect(await items()).toEqual([]);

        const claude = (await client(w, "claude-code")).call(WRITE, {tag: "5"});
        const [asked] = await waiting(1);
        expect(asked!.client).toBe("claude-code");
        ok(await approvals.resolve({id: asked!.id, decision: "deny"}));
        await claude;

        worlds.splice(worlds.indexOf(w), 1);
        await w.close();
        const again = await scene({}, {path});
        const after = (await client(again.w)).call(WRITE, {tag: "6"});
        const [card] = await again.waiting(1);
        ok(await again.approvals.resolve({id: card!.id, decision: "deny"}));
        expect(ok(await after)).toMatchObject({code: "user-denied"});
    });
});

describe("内置的读写工具", () => {
    test("write 用户文件：预览看得到改前改后；批准后文件写入，记账者收到外部会话与改前改后的内容", async () => {
        const {w, approvals, waiting} = await scene();
        const file = join(w.stateRoot, "user", "notes.md");
        await mkdir(join(w.stateRoot, "user"), {recursive: true});
        await writeFile(file, "旧的一行\n");
        const codex = await client(w);
        expect(ok(await codex.call("read", {path: "user://notes.md"})).text).toContain("旧的一行");

        const writing = codex.call("write", {path: "user://notes.md", content: "新的一行\n"});
        const [item] = await waiting(1);
        expect(JSON.stringify(ok(await approvals.preview({id: item!.id})))).toContain("旧的一行");
        ok(await approvals.resolve({id: item!.id, decision: "allow"}));
        expect(ok(await writing).status).toBe("ok");
        expect(await readFile(file, "utf8")).toBe("新的一行\n");
        const decode = (bytes: Uint8Array | null | undefined): string | null => (bytes == null ? null : new TextDecoder().decode(bytes));
        expect(ledger.map((entry) => ({path: entry.path, source: entry.source, before: decode(entry.before?.bytes), after: decode(entry.after?.bytes)}))).toEqual([
            {path: "notes.md", source: expect.objectContaining({kind: "agent", session: codex.session}), before: "旧的一行\n", after: "新的一行\n"},
        ]);
    });

    test("edit 重发不再执行：resend-refused，文件只改了一次", async () => {
        const {w, approvals, waiting} = await scene();
        const file = join(w.stateRoot, "user", "notes.md");
        await mkdir(join(w.stateRoot, "user"), {recursive: true});
        await writeFile(file, "甲\n");
        const codex = await client(w);
        const callId = "call-edit-1";
        const args = {path: "user://notes.md", old_string: "甲", new_string: "甲乙"};
        ok(await codex.call("read", {path: "user://notes.md"}));
        const editing = codex.call("edit", args, {callId});
        ok(await approvals.resolve({id: (await waiting(1))[0]!.id, decision: "allow"}));
        expect(ok(await editing)).toMatchObject({status: "ok"});
        expect(ok(await codex.call("edit", args, {callId, resend: true}))).toMatchObject({status: "error", code: "resend-refused"});
        expect(await readFile(file, "utf8")).toBe("甲乙\n");
    });
});

describe("窗口里的卡", () => {
    /** 产品的数据层接在真实窗口上；`saveRules` 决定写用户规则成不成。 */
    async function cards(s: Scene, saveRules: "saved" | "failed" = "saved"): Promise<{readonly view: ExternalApprovals; readonly notices: string[]; readonly rules: Rule[]; shows(count: number): Promise<unknown>}> {
        const notices: string[] = [];
        const rules: Rule[] = [];
        const stop = new AbortController();
        stops.push(stop);
        const view = createExternalApprovals({
            shownChat: () => null,
            remote: s.approvals,
            sessions: s.remote.use(agentSessionsContract),
            card: () => undefined,
            translate: (ref) => ref.key,
            rememberRules: async (added) => {
                rules.push(...added);
                return saveRules === "saved" ? {ok: true} as never : {ok: false, code: "write-failed"} as never;
            },
            notify: (message) => void notices.push(message.key),
            report: (message) => {
                throw new Error(message);
            },
        });
        await view.start(stop.signal);
        return {view, notices, rules, shows: (count) => waitUntil(`卡上有 ${String(count)} 个事项`, () => view.items.value.length === count)};
    }
    const stops: AbortController[] = [];
    afterEach(() => {
        for (const stop of stops.splice(0)) stop.abort();
    });

    test("事项自己出现，带来源、为什么问与改前改后；大改动分段读回来也是全的", async () => {
        const s = await scene();
        const file = join(s.w.stateRoot, "user", "notes.md");
        await mkdir(join(s.w.stateRoot, "user"), {recursive: true});
        const before = "旧的一行，很长的正文。\n".repeat(7_700);
        await writeFile(file, before);
        const {view, shows} = await cards(s);
        const codex = await client(s.w);
        const long = "新的一行，很长的正文。\n".repeat(7_700);
        ok(await codex.call("read", {path: "user://notes.md"}));
        const writing = codex.call("write", {path: "user://notes.md", content: long});
        await shows(1);
        await waitUntil("预览读完", () => view.items.value[0]?.preview.state === "ready");
        const [item] = view.items.value;
        // 这么大的预览放不进一条消息，走的是分段读。
        expect(ok(await s.approvals.preview({id: item!.id}))).toMatchObject({kind: "oversized"});
        expect(item).toMatchObject({toolId: "nbook.agent.write", tool: "write", source: {kind: "external", name: "codex"}});
        expect(item!.source?.place).toBeUndefined();
        expect(item!.remember).not.toBe(false);
        expect(item!.reason).not.toBe("");
        expect(item!.preview).toMatchObject({files: [{kind: "diff", before, after: long}]});
        await view.answer(item!.id, {decision: "deny", note: "太长"});
        expect(ok(await writing)).toMatchObject({status: "error", code: "user-denied"});
        expect(view.items.value).toEqual([]);
    });

    test("以后都允许：写进用户规则，同工具在等的一起批准；规则存不下也批准，只是告诉用户", async () => {
        for (const saved of ["saved", "failed"] as const) {
            executed = [];
            const s = await scene();
            const {view, shows, rules, notices} = await cards(s, saved);
            const first = (await client(s.w)).call(WRITE, {tag: "一"});
            await shows(1);
            const second = (await client(s.w)).call(OTHER, {tag: "二"});
            await shows(2);
            const write = view.items.value.find((item) => item.toolId === WRITE)!;
            await view.answer(write.id, {decision: "allow-always"});
            expect(ok(await first).status).toBe("ok");
            expect(rules).toEqual([{tool: WRITE, action: "allow"}]);
            expect(notices).toEqual(saved === "saved" ? [] : [expect.stringContaining("ruleNotSaved")]);
            // 别的工具的事项还在。
            expect(view.items.value.map((item) => item.toolId)).toEqual([OTHER]);
            await view.answer(view.items.value[0]!.id, {decision: "allow"});
            expect(ok(await second).status).toBe("ok");
        }
    });

    test("别的窗口先答了：这边的卡随之消失，再点不报错、不改结果", async () => {
        const s = await scene();
        const {view, shows, notices} = await cards(s);
        const writing = (await client(s.w)).call(WRITE, {tag: "x"});
        await shows(1);
        const {id} = view.items.value[0]!;
        const elsewhere = s.approvals.resolve({id, decision: "deny"});
        await view.answer(id, {decision: "allow"});
        ok(await elsewhere);
        expect(ok(await writing)).toMatchObject({status: "error", code: "user-denied"});
        expect(executed).toEqual([]);
        expect(notices).toEqual([]);
        expect(view.items.value).toEqual([]);
    });

    test("多窗口并发防呆：另一窗口已拒绝后迟到的“以后都允许”绝不写入永久规则；同批提交既有“本会话都批准”又有显式“拒绝”时拒绝项绝不被放行", async () => {
        const s = await scene();
        const {view, shows, rules} = await cards(s);
        const codex = await client(s.w);
        const first = codex.call(WRITE, {tag: "已拒项"});
        await shows(1);
        const firstId = view.items.value[0]!.id;
        // 窗口 A 先拒绝，窗口 B 迟到点 allow-always（包括直调服务端 allow-always）。
        ok(await s.approvals.resolve({id: firstId, decision: "deny"}));
        expect(await s.approvals.resolve({id: firstId, decision: "allow-always"})).toMatchObject({ok: false, code: "unknown-interaction"});
        await view.answer(firstId, {decision: "allow-always"});
        expect(ok(await first)).toMatchObject({status: "error", code: "user-denied"});
        expect(rules).toEqual([]);
        const diskSettings = JSON.parse(await readFile(s.w.settings.userFile, "utf8")) as Record<string, unknown>;
        expect(diskSettings["nbook.agent/permissionRules"]).toBeUndefined();

        // 同批两张同工具审批卡：第 1 张选 allow-session，第 2 张显式选 deny，同步批量提交。
        const batchOne = codex.call(WRITE, {tag: "放行项"});
        const batchTwo = codex.call(WRITE, {tag: "拒绝项"});
        await shows(2);
        const allowCard = view.items.value.find((item) => (item.args as Record<string, unknown> | null)?.["tag"] === "放行项")!;
        const denyCard = view.items.value.find((item) => (item.args as Record<string, unknown> | null)?.["tag"] === "拒绝项")!;
        await Promise.all([
            view.answer(allowCard.id, {decision: "allow-session"}),
            view.answer(denyCard.id, {decision: "deny", note: "这一条不行"}),
        ]);
        expect(ok(await batchOne)).toMatchObject({status: "ok", text: "wrote:放行项"});
        expect(ok(await batchTwo)).toMatchObject({status: "error", code: "user-denied"});
        expect(executed).toEqual(["放行项"]);
    });

    test("等待批准期间目标文件被外部修改（TOCTOU）：点批准不覆盖新内容，而是重新挂出最新差异的审批卡", async () => {
        const s = await scene();
        const file = join(s.w.stateRoot, "user", "toctou.md");
        await mkdir(join(s.w.stateRoot, "user"), {recursive: true});
        await writeFile(file, "最初版本\n");
        const codex = await client(s.w);
        const writing = codex.call("write", {path: "user://toctou.md", content: "Agent 新稿\n"});
        const [initialCard] = await s.waiting(1);

        // 用户查看旧预览后、点击批准前，文件在盘上被作者改成了别的字。
        expect(JSON.stringify(ok(await s.approvals.preview({id: initialCard!.id})))).toContain("最初版本");
        await writeFile(file, "作者中途手改的新段\n");

        ok(await s.approvals.resolve({id: initialCard!.id, decision: "allow"}));
        // 绝没有直接覆盖作者的手改稿，而是重新出一张新 id 的审批卡展示针对“作者中途手改的新段”的最新 diff。
        expect(await readFile(file, "utf8")).toBe("作者中途手改的新段\n");
        const [repromptCard] = await waitUntil("重新出卡核对新基线", async () => {
            const list = await s.items();
            return list.length === 1 && list[0]!.id !== initialCard!.id ? list : null;
        });
        expect(JSON.stringify(ok(await s.approvals.preview({id: repromptCard!.id})))).toContain("作者中途手改的新段");

        // 第二次确认无误后批准，文件才真正落盘。
        ok(await s.approvals.resolve({id: repromptCard!.id, decision: "allow"}));
        expect(ok(await writing)).toMatchObject({status: "ok"});
        expect(await readFile(file, "utf8")).toBe("Agent 新稿\n");
    });
});

describe("重发与停止", () => {
    test("有卡在等时直接关应用：调用当场结束，关闭不等满五分钟，没有执行", async () => {
        const {w, waiting} = await scene();
        const asking = (await client(w)).call(WRITE, {tag: "在等"});
        await waiting(1);
        worlds.splice(worlds.indexOf(w), 1);
        // 手动时钟不走：等待只能由关闭结束，放不开的话这里会一直挂到用例超时。
        await w.close();
        expect((await asking).ok).toBe(false);
        expect(executed).toEqual([]);
    });

    test("重发的写入没有得到批准：unknown-outcome，不说成没有写", async () => {
        const {w, approvals, waiting} = await scene();
        const codex = await client(w);
        const callId = "call-again-1";
        const first = codex.call(WRITE, {tag: "x"}, {callId});
        ok(await approvals.resolve({id: (await waiting(1))[0]!.id, decision: "allow"}));
        await first;
        const again = codex.call(WRITE, {tag: "x"}, {callId, resend: true});
        ok(await approvals.resolve({id: (await waiting(1))[0]!.id, decision: "deny"}));
        expect(ok(await again)).toMatchObject({status: "error", code: "unknown-outcome"});
    });

    test("服务端开始停止：在等的与还在排队的写入都得 agent-stopping，不再出卡", async () => {
        const notices = createStoppingNotices(() => undefined);
        const {w, approvals, items, waiting} = await scene({}, {capabilities: [{id: "host.server-stopping", key: serverStoppingKey, create: () => notices.provision}]});
        let open: () => void = () => undefined;
        gate = new Promise((resolve) => {
            open = resolve;
        });
        const codex = await client(w);
        const running = codex.call(WRITE, {tag: "在跑"});
        ok(await approvals.resolve({id: (await waiting(1))[0]!.id, decision: "allow"}));
        await waitUntil("第一个写入开始执行", () => executed.length === 1);
        const queued = codex.call(WRITE, {tag: "排队"});
        const asking = (await client(w, "claude-code")).call(WRITE, {tag: "在等"});
        await waiting(1);

        notices.notify();
        expect(await asking).toMatchObject({ok: false, code: "agent-stopping"});
        open();
        expect(ok(await running).status).toBe("ok");
        expect(await queued).toMatchObject({ok: false, code: "agent-stopping"});
        expect(await items()).toEqual([]);
        expect(executed).toEqual(["在跑"]);
    });
});
