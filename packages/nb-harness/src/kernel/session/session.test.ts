/**
 * 纵切：存储、归约、队列、不带工具的循环、视图与会话的宿主面连起来跑（t20 第 2 片）。
 * 测试名里的编号是 docs/specs/harness/session.md 的输出条目与验收场景。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {AnyProfile, JsonValue, LogEvent, SessionEnv, SessionHeader} from "../api/index.js";
import {defineExtension, ext} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {nodeFiles, type FilePort} from "../log/files.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {createMemoryStore} from "../log/memory-store.js";
import {createTestClock} from "../testing/clock.js";
import {createTestModel} from "../testing/model.js";
import {createTestSession, defaultTestProfile} from "../testing/test-session.js";
import {closeSession, createSession, openSession} from "./session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-session");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const types = (events: readonly LogEvent[]) => events.map((event) => event.type);

describe("路径分页", () => {
    test("从指定叶子向前分页，回退后的新分支不改变旧路径；拼回无重复遗漏，拒绝其它会话与会话级节点", async () => {
        await using session = await createTestSession();
        session.model.script("第一答", "第二答", "第三答");
        await session.say("第一问");
        await session.say("第二问");
        const whole = await session.raw.path();
        const page = await session.raw.pathPage({leaf: whole.at(-1)!.id, limit: 3});
        expect(page?.events.map((event) => event.id)).toEqual(whole.slice(-3).map((event) => event.id));
        const beforeSecond = (await session.raw.rewindTargets()).find((target) => target.kind === "before-turn" && target.inputText === "第二问")!;
        expect((await session.raw.rewind({commandId: "rewind-for-page", to: beforeSecond.id})).ok).toBe(true);
        await session.say("第三问");
        const pages = [page!.events];
        let next = page!.next;
        while (next !== null) {
            const older = await session.raw.pathPage({leaf: next, limit: 3});
            expect(older).not.toBeNull();
            pages.push(older!.events);
            next = older!.next;
        }
        expect(pages.reverse().flat().map((event) => event.id)).toEqual(whole.map((event) => event.id));
        const sessionEvent = (await session.raw.log({afterSeq: 0})).events.find((event) => event.scope === "session")!;
        expect(await session.raw.pathPage({leaf: sessionEvent.id})).toBeNull();
        await using other = await createTestSession();
        expect(await other.raw.pathPage({leaf: whole[0]!.id})).toBeNull();
        expect(await session.raw.pathPage({leaf: null})).toEqual({events: [], next: null});
    });

    test("出站过滤隐藏整页仍向根推进；原 path 的完整结果不变", async () => {
        await using session = await createTestSession({outbound: {event: (event, issuer) => issuer.kind === "session" ? null : event, delta: (frame) => frame}});
        session.model.script("回答");
        await session.say("问题");
        const whole = await session.raw.path();
        const reader = session.raw.as({kind: "session", id: "reader"});
        const hidden = await reader.pathPage({limit: 2});
        expect(hidden?.events).toEqual([]);
        expect(hidden?.next).toBe(whole.at(-3)!.id);
        expect(await reader.path()).toEqual([]);
        expect((await session.raw.path()).map((event) => event.id)).toEqual(whole.map((event) => event.id));
    });
});

describe("runtime.md 输出 77：快照的模型", () => {
    test("解析到了给 id、窗口与推理档；解析不到给码", async () => {
        const info = {id: "lab/m", contextWindow: 1000, capabilities: {vision: false, thinking: true}, efforts: ["low", "high"]};
        await using session = await createTestSession({modelInfo: info});
        expect((await session.raw.snapshot()).model).toEqual({ok: true, id: "lab/m", contextWindow: 1000, efforts: ["low", "high"]});
        session.model.unavailable.set("turn", "no-credentials");
        expect((await session.raw.snapshot()).model).toEqual({ok: false, code: "no-credentials"});
    });

    test("解析不到时端口给了走到的角色与卡住的服务商：快照原样带上（没给时不写这两个键，见上一条）", async () => {
        await using session = await createTestSession({models: {resolve: () => ({ok: false, code: "no-credentials", role: "main", provider: "deepseek"})}});
        expect((await session.raw.snapshot()).model).toEqual({ok: false, code: "no-credentials", role: "main", provider: "deepseek"});
    });

    test("模型端口抛错（宿主正在停止）：快照照常给，算没有模型，写诊断", async () => {
        await using session = await createTestSession({models: {resolve: () => {
            throw new Error("models stopped");
        }}});
        const snapshot = await session.raw.snapshot();
        expect(snapshot.model).toEqual({ok: false, code: "no-model"});
        expect(snapshot.diagnostics.errors + snapshot.diagnostics.warnings).toBeGreaterThan(0);
    });
});

describe("runtime.md 输出 78：工具上下文", () => {
    test("后台会话的工具拿到 background；前台没有这个键", async () => {
        await using background = await createTestSession({background: true});
        expect(background.hostContexts.at(-1)?.background).toBe(true);
        await using foreground = await createTestSession();
        expect(foreground.hostContexts.at(-1)).not.toHaveProperty("background");
    });

    test("会话头有 owner 时工具拿到它，fork 出来的会话没有；上下文改不动", async () => {
        await using owned = await createTestSession({owner: {plugin: "nbook.bots", id: "lyra"}});
        const context = owned.hostContexts.at(-1)!;
        expect(context.owner).toEqual({plugin: "nbook.bots", id: "lyra"});
        expect(() => Object.assign(context, {owner: {plugin: "nbook.other", id: "x"}})).toThrow(TypeError);
        await using plain = await createTestSession();
        expect(plain.hostContexts.at(-1)).not.toHaveProperty("owner");
    });
});

describe.each([["内存存储", false], ["JSONL 存储", true]] as const)("一轮对话（%s）", (_name, jsonl) => {
    const options = () => (jsonl ? {store: {root}} : {});

    test("输出 18、runtime 输出 16：发送受理批含 runStarted 与取走输入；第一次请求前告诉模型工具集；回复写成 assistant，轮与运行收口", async () => {
        await using session = await createTestSession(options());
        session.model.script("你好，我在。");
        const report = await session.say("你好");
        expect(report.result).toMatchObject({reason: "completed", stopReason: "stop", text: "你好，我在。", error: null});
        expect(types(report.events)).toEqual(["inputQueued", "runStarted", "inputConsumed", "turnStarted", "input", "commandAccepted", "toolsAnnounced", "modelStarted", "assistant", "turnEnded", "runEnded"]);
        expect(report.events.find((event) => event.type === "input")?.position).toEqual({kind: "attachment", turn: (report.events.find((event) => event.type === "turnStarted")!.data as {turnId: string}).turnId});
        expect(report.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: event:input"]);
    });

    test("已提交的轮进下一次请求的历史；重开之后接着聊，历史还在", async () => {
        await using session = await createTestSession(options());
        session.model.script("一", "二", "三");
        await session.say("第一句");
        const second = await session.say("第二句");
        expect(second.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: event:input", "assistant: event:assistant", "user: event:input"]);
        await session.reopen();
        const third = await session.say("第三句");
        expect(third.requests[0]!.outline()).toHaveLength(6);
        expect(third.requests[0]!.raw.messages.at(-1)!.content).toMatchObject([{kind: "text", text: "第三句"}]);
        expect(third.result.text).toBe("三");
    });

    test("输出 17：重发同一个 commandId 只生效一次，重启之后同样；参数或指令不同得 command-id-conflict", async () => {
        await using session = await createTestSession(options());
        session.model.script("好");
        const first = await session.raw.send({commandId: "same", input: {text: "一次"}});
        if (!first.ok || first.value.runId === null) throw new Error("send failed");
        await session.raw.waitRun(first.value.runId);
        const again = await session.raw.send({commandId: "same", input: {text: "一次"}});
        expect(again).toEqual({ok: true, value: first.value, seq: first.seq, replayed: true});
        await session.reopen();
        const afterRestart = await session.raw.send({commandId: "same", input: {text: "一次"}});
        expect(afterRestart).toMatchObject({ok: true, value: first.value, replayed: true});
        // 同一个 commandId 带了别的参数或别的指令：调用方用重了 id，不当成重发。
        expect(await session.raw.send({commandId: "same", input: {text: "完全不同的第二问"}})).toEqual({ok: false, code: "command-id-conflict"});
        expect(await session.raw.setTitle({commandId: "same", title: "标题"})).toEqual({ok: false, code: "command-id-conflict"});
        expect((await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "commandAccepted")).toHaveLength(1);
    });
});

describe("指令与失败", () => {
    test("空输入不写日志", async () => {
        await using session = await createTestSession();
        const head = (await session.raw.snapshot()).head;
        expect(await session.raw.send({commandId: "c", input: {text: "  "}})).toEqual({ok: false, code: "empty-input"});
        expect((await session.raw.snapshot()).head).toBe(head);
    });

    test("模型失败：写 modelFailed，运行以 error 收口，结果带错误类别", async () => {
        await using session = await createTestSession();
        session.model.script({fail: "rate_limit"});
        const report = await session.say("你好");
        // 路径上以失败、收口结束；收口批里的会话级事件（关门，runtime.md 输出 117）不在路径上。
        expect(types(report.events.filter((event) => event.scope === "path")).slice(-3)).toEqual(["modelFailed", "turnEnded", "runEnded"]);
        expect(report.result).toMatchObject({reason: "error", stopReason: "error", error: {kind: "rate_limit"}});
    });

    test("验收 2：运行中入队的 followup 在这一轮结束后开下一轮，同一次运行，用量是两次回复的和", async () => {
        let entered!: () => void;
        const replying = new Promise<void>((resolve) => (entered = resolve));
        let open!: () => void;
        const holding = new Promise<void>((resolve) => (open = resolve));
        let held = false;
        // 第一条回复写下后在反应里停住：这时运行还在取输入，入队的排队进同一次运行。
        const hold = defineExtension({id: "lab.hold", on: {assistant: async () => {
            if (held) return;
            held = true;
            entered();
            await holding;
        }}});
        await using session = await createTestSession({extensions: [hold]});
        session.model.script({text: "答 B", usage: {input: 100, output: 7}}, {text: "答 A", usage: {input: 120, output: 3}});
        const sent = await session.raw.send({commandId: "b", input: {text: "B"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await replying;
        // 反应占着队列项：入队排在它之后、在“这一轮结束还有没有可取的”那一项之前受理。
        const queued = session.raw.enqueue({commandId: "q", input: {text: "A"}, mode: "followup"});
        open();
        expect(await queued).toMatchObject({ok: true, value: {placement: "taken"}});
        const result = await session.raw.waitRun(sent.value.runId);
        expect(session.requests.map((request) => request.raw.messages.at(-1)!.content[0])).toMatchObject([{text: "B"}, {text: "A"}]);
        expect(types(await session.events()).filter((type) => type === "runStarted" || type === "runEnded" || type === "turnStarted")).toEqual(["runStarted", "turnStarted", "turnStarted", "runEnded"]);
        expect(result.text).toBe("答 A");
        expect(result.usage).toMatchObject({input: 220, output: 10, complete: true});
    });

    test("验收 2：空闲时用户入队等于发送，开新运行", async () => {
        await using session = await createTestSession();
        session.model.script("答 A");
        const queued = await session.raw.enqueue({commandId: "q", input: {text: "A"}, mode: "followup"});
        if (!queued.ok || queued.value.runId === undefined) throw new Error("enqueue did not start a run");
        expect(queued.value.placement).toBe("taken");
        expect((await session.raw.waitRun(queued.value.runId)).text).toBe("答 A");
        expect((await session.raw.snapshot()).buffer).toEqual([]);
    });
});

describe("打开、恢复与只读", () => {
    function env(store: SessionEnv["store"], profile: AnyProfile, model = createTestModel()): SessionEnv {
        return {
            store,
            profiles: {resolve: (key) => (key === profile.id ? profile : undefined)},
            models: model.port,
            tools: {declarations: () => [], create: () => Promise.reject(new Error("no tools"))},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: () => Promise.reject(new Error("no sessions"))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        };
    }

    test("场景 2、输出 12：写失败后等运行的调用方以 log-broken 完成；关闭成功；重开看到 runEnded{interrupted}", async () => {
        let writes = 0;
        let failFrom = Number.POSITIVE_INFINITY;
        const failing: FilePort = {
            ...nodeFiles,
            async openAppend(path) {
                const file = await nodeFiles.openAppend(path);
                return {...file, async write(data, position) {
                    writes += 1;
                    if (writes >= failFrom) throw Object.assign(new Error("ENOSPC: no space left on device"), {code: "ENOSPC"});
                    await file.write(data, position);
                }};
            },
        };
        const model = createTestModel();
        model.script("不会写下的回复");
        const created = await createSession(env(createJsonlStore({root, files: failing}), defaultTestProfile, model), {profile: defaultTestProfile.id, id: "broken-write"});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        // 受理批写下之后，下一次写（modelStarted）失败。
        failFrom = writes + 2;
        const sent = await session.send({commandId: "c", input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send failed");
        const result = await session.waitRun(sent.value.runId);
        expect(result).toMatchObject({reason: "error", error: {kind: "local", code: "log-broken"}});
        expect((await session.snapshot()).status).toEqual({state: "broken", code: "log-broken"});
        expect(await session.send({commandId: "d", input: {text: "再来"}})).toEqual({ok: false, code: "log-broken"});
        await closeSession(session);

        const reopened = await openSession(env(createJsonlStore({root}), defaultTestProfile), "broken-write");
        if (!reopened.ok) throw new Error(reopened.code);
        const events = await reopened.value.path();
        expect(types(events).slice(-2)).toEqual(["turnEnded", "runEnded"]);
        expect(events.at(-1)!.data).toMatchObject({runId: sent.value.runId, reason: "interrupted"});
        expect(await reopened.value.runResult({runId: sent.value.runId})).toMatchObject({reason: "interrupted", stopReason: "aborted"});
        await closeSession(reopened.value);
    });

    test("打开时 Profile 哈希变了：受理任何指令之前写 profileChanged{code-updated}；它不算会话活动（session 输出 19）", async () => {
        const store = createJsonlStore({root});
        const v1 = defineProfile({id: "test.versioned", version: "1", name: "v", description: "v"});
        const v2 = defineProfile({id: "test.versioned", version: "2", name: "v", description: "v"});
        const created = await createSession(env(store, v1), {profile: v1.id, id: "versioned"});
        if (!created.ok) throw new Error(created.code);
        await closeSession(created.value);
        const same = await openSession(env(store, v1), "versioned");
        if (!same.ok) throw new Error(same.code);
        expect((await same.value.log({afterSeq: 0})).events.filter((event) => event.type === "profileChanged")).toHaveLength(1);
        await closeSession(same.value);
        const activity = async (): Promise<number> => {
            const entry = await store.entry("versioned");
            if (!entry.ok) throw new Error(entry.code);
            return entry.value.lastActivityAt;
        };
        const before = await activity();
        const updated = await openSession({...env(store, v2), clock: createTestClock(before + 60_000)}, "versioned");
        if (!updated.ok) throw new Error(updated.code);
        const changes = (await updated.value.log({afterSeq: 0})).events.filter((event) => event.type === "profileChanged");
        expect(changes.map((event) => (event.data as {reason: string}).reason)).toEqual(["created", "code-updated"]);
        expect((changes[1]!.data as {from: string}).from).toBe((changes[0]!.data as {hash: string}).hash);
        expect(changes[1]!.at).toBe(before + 60_000);
        expect(await activity()).toBe(before);
        await closeSession(updated.value);
    });

    test("session 输出 25：建会话期间调用方改了自己的参数，写下的仍是校验过的那份，重开读得懂", async () => {
        const store = createJsonlStore({root});
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const base = env(store, defaultTestProfile);
        const slow: SessionEnv = {...base, profiles: {resolve: async (key) => {
            await gate;
            return base.profiles.resolve(key);
        }}};
        const owner = {plugin: "nbook.bots", id: "good"};
        const creating = createSession(slow, {profile: defaultTestProfile.id, id: "mutated-owner", owner});
        // Profile 还在解析：这时改成会话头校验不过的值。
        owner.id = "with/slash";
        release();
        const created = await creating;
        if (!created.ok) throw new Error(created.code);
        expect((await created.value.snapshot()).header.owner).toEqual({plugin: "nbook.bots", id: "good"});
        await closeSession(created.value);
        const reopened = await openSession(env(store, defaultTestProfile), "mutated-owner");
        if (!reopened.ok) throw new Error(reopened.code);
        expect((await reopened.value.snapshot()).header.owner).toEqual({plugin: "nbook.bots", id: "good"});
        await closeSession(reopened.value);
    });

    test("会话头里的 Profile 解析不到：以只读打开，能查询，发送与应答得 read-only", async () => {
        const store = createJsonlStore({root});
        const created = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "orphan"});
        if (!created.ok) throw new Error(created.code);
        await closeSession(created.value);
        const other = defineProfile({id: "test.other", version: "1", name: "o", description: "o"});
        const opened = await openSession(env(store, other), "orphan");
        if (!opened.ok) throw new Error(opened.code);
        expect((await opened.value.snapshot()).readOnly).toEqual({code: "unknown-profile"});
        expect(await opened.value.send({commandId: "c", input: {text: "你好"}})).toEqual({ok: false, code: "read-only"});
        expect(await opened.value.resolve({commandId: "r", id: "any", decision: "answer", answer: {text: "答"}})).toEqual({ok: false, code: "read-only"});
        await closeSession(opened.value);
    });

    test("场景 2：打开时恢复批写失败以 log-broken 交回并释放锁，下次打开照常恢复；建会话时存储交回的失败照原码交回", async () => {
        const store = createMemoryStore();
        const event = (seq: number, type: string, parent: string | null, scope: "path" | "session", data: unknown): LogEvent => ({id: `e${seq}`, seq, at: seq, parent, scope, kind: "ctrl", type, version: 1, source: "kernel", data: data as never});
        // 进程停在模型请求中途：打开时要写恢复批。
        const created = await store.create({format: 1, id: "half-run", createdAt: 0, profile: defaultTestProfile.id, questions: "user"}, [
            event(1, "sessionCreated", null, "path", {initial: {}}),
            event(2, "profileChanged", null, "session", {profile: defaultTestProfile.id, hash: "old", from: null, reason: "created", manifest: []}),
            event(3, "runStarted", "e1", "path", {runId: "r", kind: "chat"}),
            event(4, "modelStarted", "e3", "path", {request: 1, purpose: "turn", model: "test/model", hash: "0".repeat(64), now: 0, invocation: "v", modifiedBy: []}),
        ]);
        if (!created.ok) throw new Error(created.code);
        await store.close(created.value);
        const failing: SessionEnv["store"] = {...store, append: async () => ({ok: false, code: "storage-failed", detail: {message: "injected"}})};
        expect(await openSession(env(failing, defaultTestProfile), "half-run")).toMatchObject({ok: false, code: "log-broken"});
        const reopened = await openSession(env(store, defaultTestProfile), "half-run");
        if (!reopened.ok) throw new Error(reopened.code);
        expect(types(await reopened.value.path()).slice(-2)).toEqual(["modelFailed", "runEnded"]);
        await closeSession(reopened.value);

        // 建会话那一批随会话头一起交给存储（输出 29）：存储的失败照原码交回，不是 log-broken；没拿到锁，也就没有要放的。
        const refusing: SessionEnv["store"] = {...store, create: async () => ({ok: false, code: "storage-failed", detail: {message: "injected"}})};
        expect(await createSession(env(refusing, defaultTestProfile), {profile: defaultTestProfile.id, id: "never-written"})).toEqual({ok: false, code: "storage-failed", detail: {message: "injected"}});
        const later = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "never-written"});
        if (!later.ok) throw new Error(later.code);
        await closeSession(later.value);
    });

    test("输出 29、验收 7：建会话交回时，日志里已经有会话头与建会话的那一批（一次写下，不先写只有会话头的日志）", async () => {
        const store = createJsonlStore({root});
        const seen: string[][] = [];
        const watching: SessionEnv["store"] = {...store, create: async (header, first, options) => {
            const created = await store.create(header, first, options);
            // 存储交回的那一刻文件里有什么：会话头一行没有 type。
            seen.push((await readFile(join(root, header.id, "session.jsonl"), "utf8")).trimEnd().split("\n").map((line) => (JSON.parse(line) as {type?: string}).type ?? "header"));
            return created;
        }};
        const created = await createSession(env(watching, defaultTestProfile), {profile: defaultTestProfile.id, id: "written-at-once"});
        if (!created.ok) throw new Error(created.code);
        expect(seen).toEqual([["header", "sessionCreated", "profileChanged", "wakeGate"]]);
        expect(types(await created.value.path())).toEqual(["sessionCreated"]);
        await closeSession(created.value);
    });

    test("输出 30、验收 8：只有会话头的日志打开得 session-incomplete；会话头不同的新建得 session-incomplete、文件不变；带原参数新建补成完整的会话", async () => {
        const store = createJsonlStore({root});
        const id = "header-only";
        const created = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id, project: "book"});
        if (!created.ok) throw new Error(created.code);
        await closeSession(created.value);
        // 退回旧版建会话崩在会话头之后的样子：日志只剩第一行。
        const path = join(root, id, "session.jsonl");
        const headerLine = (await readFile(path, "utf8")).split("\n")[0]!;
        await writeFile(path, `${headerLine}\n`);
        const header = JSON.parse(headerLine) as SessionHeader;

        expect(await openSession(env(store, defaultTestProfile), id)).toMatchObject({ok: false, code: "session-incomplete", detail: {header}});
        // 会话头与已有的不同（这里多了 background、少了 project）：不补，文件一个字节不改。
        for (const options of [{background: true, project: "book"}, {}] as const) {
            expect(await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id, ...options})).toMatchObject({ok: false, code: "session-incomplete", detail: {header}});
            expect(await readFile(path, "utf8")).toBe(`${headerLine}\n`);
        }
        // 带原参数重建（建立时刻不同）：整份换成这次的会话头与第一批。
        const later = {...env(store, defaultTestProfile), clock: createTestClock(header.createdAt + 60_000)};
        const completed = await createSession(later, {profile: defaultTestProfile.id, id, project: "book", initial: {again: true}});
        if (!completed.ok) throw new Error(completed.code);
        expect((await completed.value.snapshot()).header.createdAt).toBe(header.createdAt + 60_000);
        await closeSession(completed.value);
        const reopened = await openSession(env(store, defaultTestProfile), id);
        if (!reopened.ok) throw new Error(reopened.code);
        expect((await reopened.value.path()).filter((event) => event.type === "sessionCreated").map((event) => event.data)).toEqual([{initial: {again: true}}]);
        await closeSession(reopened.value);
        // 补好之后就是完整的会话：再建得 session-exists。
        expect(await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id, project: "book"})).toMatchObject({ok: false, code: "session-exists"});
    });

    test("输出 1、29、30：只会被拒的新建在宿主建资源之前交回：资源工厂抛错时非法 id、已有的会话、对不上的只有会话头照样得各自的码；新 id 才建资源", async () => {
        const store = createJsonlStore({root});
        const made = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "before-resources"});
        if (!made.ok) throw new Error(made.code);
        await closeSession(made.value);
        const headerOnly = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "before-resources-header"});
        if (!headerOnly.ok) throw new Error(headerOnly.code);
        await closeSession(headerOnly.value);
        const headerPath = join(root, "before-resources-header", "session.jsonl");
        const headerLine = (await readFile(headerPath, "utf8")).split("\n")[0]!;
        await writeFile(headerPath, `${headerLine}\n`);
        const damaged = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "before-resources-damaged"});
        if (!damaged.ok) throw new Error(damaged.code);
        await closeSession(damaged.value);
        const damagedPath = join(root, "before-resources-damaged", "session.jsonl");
        await writeFile(damagedPath, `${(await readFile(damagedPath, "utf8")).split("\n")[0]!}\n{not json\n`);

        let built = 0;
        const broken: SessionEnv = {...env(store, defaultTestProfile), resources: () => {
            built += 1;
            throw new Error("resources unavailable");
        }};
        const create = (options: {id: string; background?: true}) => createSession(broken, {profile: defaultTestProfile.id, ...options});
        expect(await create({id: "a/b"})).toEqual({ok: false, code: "invalid-session-id"});
        expect(await create({id: "before-resources"})).toEqual({ok: false, code: "session-exists"});
        // 读不懂的已有日志也是已有的会话，不覆盖（输出 1）。
        expect(await create({id: "before-resources-damaged"})).toEqual({ok: false, code: "session-exists"});
        expect(await create({id: "before-resources-header", background: true})).toMatchObject({ok: false, code: "session-incomplete", detail: {header: JSON.parse(headerLine) as JsonValue}});
        expect(built).toBe(0);
        // 能写的（新 id、会话头对上的只有会话头）照旧先建资源：抛错时什么都没写下。
        await expect(create({id: "before-resources-fresh"})).rejects.toThrow("resources unavailable");
        await expect(create({id: "before-resources-header"})).rejects.toThrow("resources unavailable");
        expect(await readFile(headerPath, "utf8")).toBe(`${headerLine}\n`);
        expect(await store.header("before-resources-fresh")).toMatchObject({ok: false, code: "session-not-found"});
    });

    test("场景 2、输出 12：建会话、打开会话时装上的扩展写坏了日志：以 log-broken 交回、放锁，后面的扩展不再装上；下次打开照常装上", async () => {
        const store = createMemoryStore();
        // 下一批 ping 写失败；装上的扩展等到这一批失败、再让出一轮事件循环（句柄此时已进损坏状态）才返回。
        let failNext: (() => void) | null = null;
        let pingFailed = Promise.resolve();
        const armFailure = () => {
            pingFailed = new Promise<void>((resolve) => {
                failNext = resolve;
            });
        };
        const failing: SessionEnv["store"] = {...store, append: async (handle, events) => {
            if (failNext !== null && events.some((event) => event.type === "lab.first/ping")) {
                failNext();
                failNext = null;
                return {ok: false, code: "storage-failed", detail: {message: "injected"}};
            }
            return store.append(handle, events);
        }};
        const mounts: string[] = [];
        const first = defineExtension({id: "lab.first", events: {ping: ext()}, mount: async (ctx) => {
            mounts.push("first");
            ctx.emit("ping");
            await pingFailed;
            await new Promise((resolve) => setTimeout(resolve, 0));
        }});
        const second = defineExtension({id: "lab.second", mount: () => {
            mounts.push("second");
        }});
        const profile = defineProfile({id: "lab.two", version: "1", name: "两个", description: "两个扩展", extensions: [first, second]}) as AnyProfile;
        armFailure();
        expect(await createSession(env(failing, profile), {profile: profile.id, id: "mount-broke"})).toMatchObject({ok: false, code: "log-broken"});
        expect(mounts).toEqual(["first"]);
        armFailure();
        // 打得开说明上一次放了锁；这一次同样坏在装上的时候。
        expect(await openSession(env(failing, profile), "mount-broke")).toMatchObject({ok: false, code: "log-broken"});
        expect(mounts).toEqual(["first", "first"]);
        const opened = await openSession(env(failing, profile), "mount-broke");
        if (!opened.ok) throw new Error(opened.code);
        expect(mounts).toEqual(["first", "first", "first", "second"]);
        expect(types(await opened.value.path())).toContain("lab.first/ping");
        await closeSession(opened.value);
    });

    test("输出 11：同一会话打开时再打开得 session-busy，关闭后能打开", async () => {
        const store = createJsonlStore({root});
        const created = await createSession(env(store, defaultTestProfile), {profile: defaultTestProfile.id, id: "busy"});
        if (!created.ok) throw new Error(created.code);
        expect(await openSession(env(store, defaultTestProfile), "busy")).toMatchObject({ok: false, code: "session-busy"});
        await closeSession(created.value);
        const opened = await openSession(env(store, defaultTestProfile), "busy");
        expect(opened.ok).toBe(true);
        if (opened.ok) await closeSession(opened.value);
    });
});
