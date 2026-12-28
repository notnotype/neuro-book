/**
 * 一个 bot 的几场聊天（docs/specs/bots/chats.md）：真实服务端内核、真实 `nbook.agent` 与插件存储、经 JSON 编解码的远程链路，模型是本机的
 * 假端点。测试名里的“验收”“输出”是 chats.md 的编号，别的 Spec 另写名字。
 */

import {describe, expect, test} from "bun:test";
import {Database} from "bun:sqlite";
import {cp, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {CHATS_PUSH_MS, countRuns, MAX_CHATS} from "./backend/chats";
import {COMPANION_PROFILE, DEFAULT_PRESET} from "./shared/contracts";
import type {BotItem} from "./shared/contracts";
import {bot, botsWorlds, chat, chats, editChats, events, isOpen, logOf, ok, record, say, storedChat, untilClosed} from "./testing/bots-world";
import type {StoredChats} from "./testing/bots-world";
import {createSideChats} from "./web/side-chats";

const world = botsWorlds("bot-chats");
const {fresh, open, withMain, clientIn, close} = world;

interface Outcome {
    readonly status: string;
    readonly code?: string;
}
const results = async (session: SessionApi): Promise<Outcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => {
    const data = event.data as unknown as Outcome;
    return {status: data.status, ...(data.code === undefined ? {} : {code: data.code})};
});
const write = (path: string, content = "x") => ({tool: "write", args: {path, content}});

describe("升级（验收 1）", () => {
    test("只有主对话的老状态根：主对话升级前的日志逐字节是升级后的前缀、对话逐条相同；未读、最后一句、看到、置顶不变；chats 只有主聊天；再开一场副聊天、主聊天再聊一轮也不动旧字节", async () => {
        const path = fresh();
        const fixture = join(import.meta.dir, "testing", "fixtures", "pre-chats");
        await cp(join(fixture, "state"), join(path, "state"), {recursive: true});
        await mkdir(join(path, "state", "bots", "lyra", "memory"), {recursive: true});
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        database.run(await readFile(join(fixture, "state", "storage", "user.sqlite.sql"), "utf8"));
        database.close();
        const before = await readFile(join(fixture, "state", "agent", "sessions", "bot-lyra", "session.jsonl"));
        const expected = JSON.parse(await readFile(join(fixture, "expected.json"), "utf8")) as BotItem;
        const oldEvents = before.toString("utf8").trimEnd().split("\n").slice(1).map((line) => JSON.parse(line) as {id: string; seq: number; type: string; data: unknown});
        const messages = (list: readonly {id: string; seq: number; type: string; data: unknown}[]) => list.filter((event) => ["input", "assistant", "toolStarted", "toolResult"].includes(event.type)).map(({id, seq, type, data}) => ({id, seq, type, data}));
        expect(messages(oldEvents).length).toBeGreaterThan(6);

        const at = await open(path);
        await waitUntil("重新持有、数完未读", async () => {
            const item = await bot(at.client);
            return item.main.state === "held" && item.unread !== null;
        });
        const {unread, last, seenSeq, latestSeq, pinnedAt} = expected;
        expect(await bot(at.client)).toMatchObject({unread, last, seenSeq, latestSeq, pinnedAt, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}});
        expect(await chats(at.client)).toEqual([{
            chatId: "main", sessionId: "bot-lyra", title: null, folded: false, project: null, createdAt: null, unread, unreadMore: false, seenSeq, latestSeq, last,
            activity: "idle", dispatched: {running: 0, waiting: 0}, main: {state: "held"}, unavailable: null, health: {personaChanged: false, memory: []},
        }]);
        const main = at.w.service.session("bot-lyra");
        const upgraded = async () => messages((await main.path()) as unknown as {id: string; seq: number; type: string; data: unknown}[]).filter((event) => event.seq <= oldEvents.at(-1)!.seq);
        expect(await upgraded()).toEqual(messages(oldEvents));

        ok(await at.client.createChat({botId: "lyra"}));
        await say(main, "升级后再说一句");
        await waitUntil("多一条未读", async () => (await bot(at.client)).unread === 2);
        expect(await upgraded()).toEqual(messages(oldEvents));
        await close(at.w);
        const after = await readFile(logOf(path, "bot-lyra"));
        expect(after.length).toBeGreaterThan(before.length);
        expect(after.subarray(0, before.length).equals(before)).toBe(true);
    });
});

describe("新开（输出 1、3、10，验收 2、3、7）", () => {
    test("验收 2：副聊天归属 bot、不进会话列表、不能改写历史；设置抄主聊天此刻的，之后各改各的；几场都在 chats 里，主聊天在第一个，新的在前", async () => {
        const at = await withMain();
        const main = at.w.service.session("bot-lyra");
        ok(await main.changeSettings({commandId: "s-1", patch: {core: {approvalMode: "ask", readOnly: true, effort: "high"}, "nbook.agent.modes": {mode: "discuss"}}}));
        at.w.settings.clock.advance(1_000);
        expect(ok(await at.client.createChat({botId: "lyra", title: "  聊新书  "}))).toEqual({chatId: "c1", sessionId: "bot-lyra.c1"});
        at.w.settings.clock.advance(1_000);
        expect(ok(await at.client.createChat({botId: "lyra", title: "   "}))).toEqual({chatId: "c2", sessionId: "bot-lyra.c2"});

        const listed = await chats(at.client);
        expect(listed.map((item) => [item.chatId, item.title])).toEqual([["main", null], ["c2", null], ["c1", "聊新书"]]);
        expect(listed[2]).toEqual({
            chatId: "c1", sessionId: "bot-lyra.c1", title: "聊新书", folded: false, project: null, createdAt: 1_000, unread: 0, unreadMore: false, seenSeq: 0, latestSeq: 0, last: null,
            activity: "idle", dispatched: {running: 0, waiting: 0}, main: null, unavailable: null, health: {personaChanged: false, memory: []},
        });
        expect((await bot(at.client)).chats.count).toBe(2);

        expect(ok(await at.w.service.header("bot-lyra.c1"))).toMatchObject({owner: {plugin: "nbook.bots", id: "lyra"}, profile: COMPANION_PROFILE});
        const sideSettings = async () => (await at.w.service.session("bot-lyra.c1").snapshot());
        const source = await main.snapshot();
        const copied = await sideSettings();
        expect(copied.settings).toMatchObject({approvalMode: "ask", readOnly: true, effort: "high", model: source.settings.model});
        expect(copied.extensionSettings["nbook.agent.modes"]?.mode).toBe("discuss");
        ok(await main.changeSettings({commandId: "s-2", patch: {core: {approvalMode: "yolo", readOnly: false}}}));
        expect((await sideSettings()).settings).toMatchObject({approvalMode: "ask", readOnly: true});

        const all = ok(await at.w.service.list({archived: undefined, background: undefined}));
        expect(all.map((entry) => entry.id).filter((id) => id.startsWith("bot-lyra"))).toEqual([]);
        const {client: sessions} = await at.w.window("s");
        expect(await sessions.rewind({sessionId: "bot-lyra.c1", commandId: "r-1", to: null})).toMatchObject({ok: false, code: "owned-session"});
    });

    test("验收 2、memory.md 输出 2：副聊天写自己 bot 的记忆不问、写得进去；它派的子代理写得 permission-denied；写别的 bot 的得 permission-denied；自己起一个像副聊天的会话 id 也写不了", async () => {
        const at = await withMain();
        const other = ok(await at.client.create({preset: DEFAULT_PRESET, name: "别的"})).botId;
        ok(await at.w.service.session("bot-lyra").changeSettings({commandId: "s-1", patch: {core: {approvalMode: "ask"}}}));
        ok(await at.client.createChat({botId: "lyra"}));
        const side = at.w.service.session("bot-lyra.c1");
        world.endpoint.script(write("bot://memory/a.md", "副聊天写的\n"), "好");
        await say(side, "记一笔");
        expect(await results(side)).toEqual([{status: "ok"}]);
        expect(await readFile(join(at.path, "state", "bots", "lyra", "memory", "a.md"), "utf8")).toBe("副聊天写的\n");
        expect((await side.path()).filter((event) => event.type === "toolStarted").map((event) => (event.data as {approval?: unknown}).approval)).toEqual([{by: "mode:scratch", cause: {kind: "own"}}]);

        // yolo：审批全放行，看写授权自己拦不拦。
        ok(await side.changeSettings({commandId: "s-2", patch: {core: {approvalMode: "yolo"}}}));
        world.endpoint.script(write(`bots://${other}/memory/b.md`), "好");
        await say(side, "写别人的");
        expect((await results(side)).at(-1)).toEqual({status: "error", code: "permission-denied"});
        world.endpoint.scriptFor("替我记一笔", write("bots://lyra/memory/c.md"), "写不了");
        world.endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "替我记一笔", initial: {role: "记录员"}}}, "好");
        await say(side, "派一个去写");
        const childId = ((await side.path()).findLast((event) => event.type === "toolResult")?.data as {details?: {sessionId?: string}}).details?.sessionId;
        if (childId === undefined) throw new Error("no child session");
        expect(await results(at.w.service.session(childId))).toEqual([{status: "error", code: "permission-denied"}]);

        // 别的插件建不出归属 lyra 的会话，但起得出一样的 id。
        ok(await at.w.service.create({profile: COMPANION_PROFILE, id: "bot-lyra.c9"}));
        const forged = at.w.service.session("bot-lyra.c9");
        ok(await forged.changeSettings({commandId: "s-3", patch: {core: {approvalMode: "yolo"}}}));
        world.endpoint.script(write("bots://lyra/memory/d.md"), "好");
        await say(forged, "写一笔");
        expect(await results(forged)).toEqual([{status: "error", code: "permission-denied"}]);
    });

    test("验收 3：占下序号、还没建会话时进程被杀：重启补成一场 c1、标题照给的、能用，再开得 c2", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra", title: "占过位"}));
        await close(first.w);
        // 改回“刚占下序号”的样子：记录是 creating，会话还没有。
        editChats(first.path, (items) => items.map((item) => ({...item, phase: "creating", title: "占过位"})));
        await rm(join(first.path, "state", "agent", "sessions", "bot-lyra.c1"), {recursive: true});

        const second = await open(first.path);
        await waitUntil("补建完", async () => (await chats(second.client)).length === 2);
        expect(await chat(second.client, "c1")).toMatchObject({title: "占过位", unavailable: null});
        expect(ok(await second.client.openChat({botId: "lyra", chatId: "c1"}))).toEqual({sessionId: "bot-lyra.c1"});
        await say(second.w.service.session("bot-lyra.c1"), "在吗");
        expect(ok(await second.client.createChat({botId: "lyra"})).chatId).toBe("c2");
        expect((await chats(second.client)).map((item) => item.chatId).sort()).toEqual(["c1", "c2", "main"]);
        await close(second.w);
        // 做完的一项不留标题：标题以会话的为准。
        expect(record<StoredChats>(first.path, "bot-chats")?.bots.lyra?.chats[0]).toEqual({chatId: "c1", sessionId: "bot-lyra.c1", createdAt: expect.any(Number), folded: false, project: null, phase: "active"});
    });

    test("验收 3：会话只写下了会话头时进程被杀：重启补成完整的会话，发得了话", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        editChats(first.path, (items) => items.map((item) => ({...item, phase: "creating"})));
        const log = logOf(first.path, "bot-lyra.c1");
        await writeFile(log, `${(await readFile(log, "utf8")).split("\n")[0]!}\n`);
        await rm(join(first.path, "state", "agent", "sessions", "bot-lyra.c1", "index.json"), {force: true});

        const second = await open(first.path);
        await waitUntil("补建完", async () => (await chats(second.client)).length === 2);
        const side = second.w.service.session("bot-lyra.c1");
        world.endpoint.script("在的");
        await say(side, "在吗");
        expect((await side.snapshot()).readOnly).toBeNull();
    });

    test("输出 3：补建时会话 id 已被别的会话占着：不动那个会话，这一场不留在记录里、写 bots.chat-create-failed，序号不再用", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        editChats(first.path, (items) => items.map((item) => ({...item, phase: "creating"})));
        const log = logOf(first.path, "bot-lyra.c1");
        const foreign = (await readFile(log, "utf8")).replace(`"owner":{"plugin":"nbook.bots","id":"lyra"}`, `"owner":{"plugin":"test.other","id":"lyra"}`);
        await writeFile(log, foreign);

        const second = await open(first.path);
        await waitUntil("补建失败", () => events(second.w, "bots.chat-create-failed").length === 1);
        expect(events(second.w, "bots.chat-create-failed")[0]).toMatchObject({level: "warn", data: {bot: "lyra", chat: "c1", code: "owner-mismatch"}});
        expect(ok(await second.client.createChat({botId: "lyra"})).chatId).toBe("c2");
        expect((await chats(second.client)).map((item) => item.chatId)).toEqual(["main", "c2"]);
        expect(await readFile(log, "utf8")).toBe(foreign);
    });

    test("输出 3：记录丢了、会话库里还留着以前的 c1：新开跳过它，不把旧的认回来", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await say(first.w.service.session("bot-lyra.c1"), "以前的话");
        await close(first.w);
        record<StoredChats>(first.path, "bot-chats", () => ({bots: {}}));
        const second = await open(first.path);
        expect(ok(await second.client.createChat({botId: "lyra"}))).toEqual({chatId: "c2", sessionId: "bot-lyra.c2"});
    });

    test("验收 5：第 101 场得 too-many-chats；bot 不在的四个方法都得 unknown-bot", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        editChats(first.path, () => Array.from({length: MAX_CHATS}, (_, index) => storedChat(index + 1)));
        const second = await open(first.path);
        expect((await chats(second.client)).length).toBe(MAX_CHATS + 1);
        expect(await second.client.createChat({botId: "lyra"})).toMatchObject({ok: false, code: "too-many-chats"});
        // 索引读不到的几场（会话目录没有）：未读是 null，不是 0。
        expect(await chat(second.client, "c5")).toMatchObject({unread: null, title: null});
        for (const result of [await second.client.chats({botId: "nope"}), await second.client.createChat({botId: "nope"}), await second.client.setFolded({botId: "nope", chatId: "c1", folded: true}), await second.client.removeChat({botId: "nope", chatId: "c1"}), await second.client.openChat({botId: "nope", chatId: "c1"}), await second.client.markSeen({botId: "nope", chatId: "c1", through: 1})]) {
            expect(result).toMatchObject({ok: false, code: "unknown-bot"});
        }
    });

    test("验收 7：新开与删除 bot 同时到，两种先后都一样：删除之后到的得 unknown-bot，结束后这个 bot 的聊天不在记录里、写不了记忆", async () => {
        const at = await withMain();
        for (const createFirst of [true, false]) {
            const botId = ok(await at.client.create({preset: DEFAULT_PRESET, name: "要删的"})).botId;
            ok(await at.client.createChat({botId}));
            const create = () => at.client.createChat({botId});
            const remove = () => at.client.remove({botId});
            const [created, removed] = createFirst ? await Promise.all([create(), remove()]) : await Promise.all([remove(), create()]).then(([a, b]) => [b, a] as const);
            expect(removed.ok).toBe(true);
            if (createFirst) expect(created).toMatchObject({ok: true, value: {chatId: "c2"}});
            else expect(created).toMatchObject({ok: false, code: "unknown-bot"});
            expect(await at.client.chats({botId})).toMatchObject({ok: false, code: "unknown-bot"});
        }
        await close(at.w);
        expect(Object.keys(record<StoredChats>(at.path, "bot-chats")?.bots ?? {})).toEqual([]);
    });
});

describe("未读、看到与打开（输出 5、6，验收 4）", () => {
    test("验收 4：重启不打开副聊天；跑完一轮、没有引用 30 秒后关上；未读 1、最后一句是那一轮的首句，算它们不打开会话；看到之后为 0，主聊天的未读不变，重启后仍是 0", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        world.endpoint.script("主聊天的一句");
        await say(first.w.service.session("bot-lyra"), "你好");
        await waitUntil("主聊天一条未读", async () => (await bot(first.client)).unread === 1);
        await close(first.w);

        const second = await open(first.path);
        await waitUntil("主聊天持有", async () => (await bot(second.client)).main.state === "held");
        expect(await isOpen(second.path, "bot-lyra")).toBe(true);
        expect(await isOpen(second.path, "bot-lyra.c1")).toBe(false);
        expect(events(second.w, "bots.chat-opened")).toEqual([]);

        const side = second.w.service.session("bot-lyra.c1");
        world.endpoint.script("副聊天的首句\n第二行");
        await say(side, "你好");
        expect(events(second.w, "bots.chat-opened").map((item) => [item.level, item.data])).toEqual([["info", {bot: "lyra", chat: "c1", session: "bot-lyra.c1", events: expect.any(Number), ms: expect.any(Number)}]]);
        await untilClosed(second, "bot-lyra.c1");
        await waitUntil("副聊天一条未读", async () => (await chat(second.client, "c1")).unread === 1);
        // 不拿 `toMatchObject` 核对它：Bun 会把 `expect.any` 写回被测对象，下面拿 `latestSeq` 比就什么都相等。
        const counted = await chat(second.client, "c1");
        expect(counted.latestSeq).toBeGreaterThan(1);
        expect([counted.unreadMore, counted.seenSeq, counted.last?.text]).toEqual([false, 0, "副聊天的首句"]);
        expect(await bot(second.client)).toMatchObject({unread: 1, last: {text: "主聊天的一句"}, chats: {count: 1, unreadOthers: 1}});

        // 截到最新：给多大都只到 latestSeq；再报小的不退。
        expect(ok(await second.client.markSeen({botId: "lyra", chatId: "c1", through: 1_000_000}))).toEqual({seenSeq: counted.latestSeq});
        expect(ok(await second.client.markSeen({botId: "lyra", chatId: "c1", through: 1}))).toEqual({seenSeq: counted.latestSeq});
        expect(await chat(second.client, "c1")).toMatchObject({unread: 0, seenSeq: counted.latestSeq});
        expect(await bot(second.client)).toMatchObject({unread: 1, chats: {unreadOthers: 0}});
        expect(await isOpen(second.path, "bot-lyra.c1")).toBe(false);
        expect(events(second.w, "bots.chat-opened")).toHaveLength(1);
        // 不带 chatId 的仍是主聊天。
        ok(await second.client.markSeen({botId: "lyra", through: 1_000_000}));
        expect(await bot(second.client)).toMatchObject({unread: 0});
        await close(second.w);

        const third = await open(first.path);
        expect(await chat(third.client, "c1")).toMatchObject({unread: 0, seenSeq: counted.latestSeq, last: {text: "副聊天的首句"}});
        expect(events(third.w, "bots.chat-opened")).toEqual([]);
        expect(await third.client.markSeen({botId: "lyra", chatId: "c7", through: 1})).toMatchObject({ok: false, code: "unknown-chat"});
        expect(await third.client.openChat({botId: "lyra", chatId: "c7"})).toMatchObject({ok: false, code: "unknown-chat"});
        expect(ok(await third.client.openChat({botId: "lyra", chatId: "main"}))).toEqual({sessionId: "bot-lyra"});
    });

    test("输出 6：只数正常完成、有回复的运行；留着的 20 次全没看过时 unreadMore；都看过、读不到索引、旧索引没有 seq 时的样子", () => {
        const run = (seq: number, extra: Readonly<Record<string, unknown>> = {}) => ({runId: `r${String(seq)}`, startedAt: seq, endedAt: seq * 10, reason: "completed", line: `第 ${String(seq)} 句`, seq, ...extra});
        const runs = (list: readonly object[]) => ({runs: list}) as unknown as Parameters<typeof countRuns>[0];
        expect(countRuns(null, 7)).toEqual({unread: null, unreadMore: false, latestSeq: 7, last: null});
        expect(countRuns(runs([]), 7)).toEqual({unread: 0, unreadMore: false, latestSeq: 7, last: null});
        expect(countRuns(runs([run(3), run(5, {reason: "aborted"}), run(6, {line: undefined}), run(8)]), 3)).toEqual({unread: 1, unreadMore: false, latestSeq: 8, last: {text: "第 8 句", at: 80}});
        expect(countRuns(runs([run(3, {seq: undefined})]), 0)).toEqual({unread: 0, unreadMore: false, latestSeq: 0, last: null});
        const twenty = Array.from({length: 20}, (_, index) => run(index + 10));
        expect(countRuns(runs(twenty), 5)).toMatchObject({unread: 20, unreadMore: true});
        expect(countRuns(runs(twenty), 10)).toMatchObject({unread: 19, unreadMore: false});
        expect(countRuns(runs(twenty.slice(1)), 5)).toMatchObject({unread: 19, unreadMore: false});
    });
});

describe("收起、变化与合计（输出 4、7、8，验收 5）", () => {
    test("验收 5：一个窗口收起，另一个窗口收到 chatsChanged 后读到新值，重启后还在；没变时不推；主聊天不能收起、不能删除", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        const other = await clientIn(first.w);
        const pushed: string[] = [];
        const subscribed = ok(await other.events.chatsChanged.subscribe({}, ({botId}) => pushed.push(botId)));
        expect(ok(await first.client.setFolded({botId: "lyra", chatId: "c1", folded: true}))).toEqual({folded: true});
        await waitUntil("另一个窗口收到", () => pushed.length === 1);
        expect(pushed).toEqual(["lyra"]);
        expect((await chat(other, "c1")).folded).toBe(true);
        // 没变的一次不推：之后新开的一场走同一条推送，收到的正好多它一次。
        ok(await first.client.setFolded({botId: "lyra", chatId: "c1", folded: true}));
        ok(await first.client.createChat({botId: "lyra"}));
        await waitUntil("收到新开", () => pushed.length >= 2);
        expect(pushed).toEqual(["lyra", "lyra"]);

        expect(await first.client.setFolded({botId: "lyra", chatId: "main", folded: true})).toMatchObject({ok: false, code: "main-chat"});
        expect(await first.client.removeChat({botId: "lyra", chatId: "main"})).toMatchObject({ok: false, code: "main-chat"});
        expect(await first.client.setFolded({botId: "lyra", chatId: "c9", folded: true})).toMatchObject({ok: false, code: "unknown-chat"});
        subscribed.release();
        await close(first.w);
        const second = await open(first.path);
        expect(await chat(second.client, "c1")).toMatchObject({folded: true});
        expect(await chat(second.client, "c2")).toMatchObject({folded: false});
    });

    test("输出 2、7、8：副聊天在跑、在等你、派出的在跑，chats 与 list() 的合计都跟着变，头像上的“等你”含任何一场；chatsChanged 两次之间至少隔 1 秒", async () => {
        const at = await withMain();
        ok(await at.client.createChat({botId: "lyra"}));
        const side = at.w.service.session("bot-lyra.c1");
        ok(await side.changeSettings({commandId: "s-1", patch: {core: {approvalMode: "ask"}}}));
        await waitUntil("先前的改动推完", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return true;
        });
        const pushed: string[] = [];
        const summaries: BotItem["chats"][] = [];
        const changed = ok(await at.client.events.chatsChanged.subscribe({}, ({botId}) => pushed.push(botId)));
        const listed = ok(await at.client.events.botsChanged.subscribe({}, (bots) => summaries.push(bots.find((item) => item.id === "lyra")!.chats)));

        world.endpoint.scriptFor("慢慢查", "查完了");
        const held = world.endpoint.holdFor("慢慢查");
        world.endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "慢慢查", initial: {role: "查资料"}}}, write("bot://persona.md", "换人设"), "好");
        const sent = ok(await side.send({commandId: "m-1", input: {text: "派一个去查，再改人设"}}));
        await held.arrived;
        await waitUntil("在跑", async () => {
            const item = await chat(at.client, "c1");
            return item.activity === "running" && item.dispatched.running === 1;
        });
        expect((await bot(at.client)).chats).toEqual({count: 1, unreadOthers: 0, waiting: 0, dispatched: {running: 1, waiting: 0}});
        // 头一次变化不等间隔：时钟不走也推。
        at.w.settings.clock.advance(0);
        await waitUntil("头一次推", () => pushed.length === 1);
        held.release();
        await waitUntil("在等你", async () => (await chat(at.client, "c1")).activity === "waiting");
        expect((await bot(at.client)).chats).toEqual({count: 1, unreadOthers: 0, waiting: 1, dispatched: {running: 0, waiting: 0}});
        await waitUntil("合计推给了窗口", () => summaries.some((item) => item.waiting === 1));
        // 之后的变化攒着：差 1 毫秒时还没推，到点才推。推送与答复走同一条连接、按先后到，拿到答复时之前推的已经收到。
        const settled = async (): Promise<number> => {
            await chat(at.client, "c1");
            return pushed.length;
        };
        expect(await settled()).toBe(1);
        at.w.settings.clock.advance(CHATS_PUSH_MS - 1);
        expect(await settled()).toBe(1);
        at.w.settings.clock.advance(1);
        await waitUntil("到点推", () => pushed.length === 2);
        // 收起是用户自己做的，不等间隔。
        ok(await at.client.setFolded({botId: "lyra", chatId: "c1", folded: true}));
        await waitUntil("收起推到", () => pushed.length === 3);
        // 改 bot 的名字会引起重算，几场聊天的内容没变：不推。
        const listedBefore = summaries.length;
        ok(await at.client.rename({botId: "lyra", name: "小璃"}));
        await waitUntil("改名推给了窗口", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return summaries.length > listedBefore;
        });
        at.w.settings.clock.advance(CHATS_PUSH_MS);
        expect(await settled()).toBe(3);
        // 主聊天自己的那几项不受影响。
        expect(await chat(at.client, "main")).toMatchObject({activity: "idle", dispatched: {running: 0, waiting: 0}});

        const asked = (await side.path()).findLast((event) => event.type === "interactionRequested")!.data as unknown as {id: string};
        ok(await side.resolve({commandId: "a-1", id: asked.id, decision: "deny"}));
        await side.waitRun(sent.runId!);
        // 索引变化按间隔推（agent/sessions.md 输出 37）。
        await waitUntil("跑完", async () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return (await chat(at.client, "c1")).activity === "idle" && (await bot(at.client)).chats.unreadOthers === 1;
        });
        await waitUntil("再推一次", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return pushed.length > 3;
        });
        changed.release();
        listed.release();
    });
});

describe("删除（输出 11、12）", () => {
    test("删掉一场在跑的副聊天：以用户的身份停下这一轮，交回时 chats 里没有它，别的照常；会话日志留着，写不了记忆，序号不复用，重启后也不回来", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        ok(await first.client.createChat({botId: "lyra"}));
        const side = first.w.service.session("bot-lyra.c1");
        const held = world.endpoint.hold();
        ok(await side.send({commandId: "m-1", input: {text: "慢慢说"}}));
        await held.arrived;
        expect(await first.client.removeChat({botId: "lyra", chatId: "c1"})).toEqual({ok: true, value: {}});
        held.release();
        expect((await chats(first.client)).map((item) => item.chatId)).toEqual(["main", "c2"]);
        await waitUntil("停下", () => !first.w.service.running().includes("bot-lyra.c1"));
        expect((await side.path()).filter((event) => event.type === "runEnded").map((event) => event.data)).toEqual([expect.objectContaining({reason: "aborted", stoppedBy: {kind: "user"}})]);
        expect(await first.client.removeChat({botId: "lyra", chatId: "c1"})).toMatchObject({ok: false, code: "unknown-chat"});
        expect(await first.client.openChat({botId: "lyra", chatId: "c1"})).toMatchObject({ok: false, code: "unknown-chat"});
        expect(ok(await first.client.createChat({botId: "lyra"})).chatId).toBe("c3");
        await close(first.w);
        expect((await readFile(logOf(first.path, "bot-lyra.c1"), "utf8")).includes("慢慢说")).toBe(true);
        const second = await open(first.path);
        expect((await chats(second.client)).map((item) => item.chatId).sort()).toEqual(["c2", "c3", "main"]);
    });

    test("写下 removing 之后进程被杀：重启后不列、写不了 bot 的目录，记录里拿掉它；bot 已经不在的那些聊天记录也收拾掉", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        editChats(first.path, (items) => items.map((item) => (item.chatId === "c1" ? {...item, phase: "removing"} : item)));
        record<StoredChats>(first.path, "bot-chats", (value) => ({bots: {...value.bots, gone: {nextSeq: 2, chats: [{...storedChat(1), sessionId: "bot-gone.c1"}]}}}));
        const second = await open(first.path);
        expect((await chats(second.client)).map((item) => item.chatId)).toEqual(["main", "c2"]);
        // 写入链上的下一件做完时，启动时排进去的收拾已经做完。
        ok(await second.client.setFolded({botId: "lyra", chatId: "c2", folded: true}));
        await close(second.w);
        const stored = record<StoredChats>(first.path, "bot-chats")!;
        expect(Object.keys(stored.bots)).toEqual(["lyra"]);
        expect(stored.bots.lyra!.chats.map((item) => item.chatId)).toEqual(["c2"]);
    });
});

describe("读不懂的记录（输出 9，验收 6；bots.md 输出 6）", () => {
    test("验收 6：一场读不懂、一场带不认识的 backend：这两场不能用、写不了记忆，同一个 bot 的别的一场与别的 bot 照常；之后的写入不改写它们；能删除", async () => {
        const first = await withMain();
        const other = ok(await first.client.create({preset: DEFAULT_PRESET, name: "别的"})).botId;
        for (const botId of ["lyra", "lyra", "lyra", "lyra", other]) ok(await first.client.createChat({botId}));
        await close(first.w);
        const broken = {...storedChat(1), folded: "是", 多余: {a: 1}};
        const external = {...storedChat(2), backend: {kind: "external", ref: "abc"}};
        const foreign = {...storedChat(4), sessionId: "bot-lyra-2.c1"};
        const nameless = {chatId: 5};
        editChats(first.path, (items) => [broken, external, items[2]!, foreign, nameless]);

        const second = await open(first.path);
        const listed = await chats(second.client);
        expect(Object.fromEntries(listed.map((item) => [item.chatId, item.unavailable]))).toEqual({main: null, c1: {code: "record-invalid"}, c2: {code: "unsupported-backend"}, c3: null, c4: {code: "record-invalid"}});
        expect(events(second.w, "bots.chat-record-invalid").map((item) => [item.level, (item.data as {bot: string}).bot])).toEqual(Array.from({length: 4}, () => ["warn", "lyra"]));
        expect(await second.client.openChat({botId: "lyra", chatId: "c1"})).toMatchObject({ok: false, code: "chat-unavailable", detail: {code: "record-invalid"}});
        expect(await second.client.openChat({botId: "lyra", chatId: "c2"})).toMatchObject({ok: false, code: "chat-unavailable", detail: {code: "unsupported-backend"}});
        expect(await second.client.setFolded({botId: "lyra", chatId: "c2", folded: true})).toMatchObject({ok: false, code: "chat-unavailable"});
        expect(ok(await second.client.openChat({botId: "lyra", chatId: "c3"}))).toEqual({sessionId: "bot-lyra.c3"});
        expect(ok(await second.client.openChat({botId: other, chatId: "c1"}))).toEqual({sessionId: `bot-${other}.c1`});
        const attempt = async (sessionId: string): Promise<Outcome | undefined> => {
            const session = second.w.service.session(sessionId);
            ok(await session.changeSettings({commandId: `y-${sessionId}`, patch: {core: {approvalMode: "yolo"}}}));
            world.endpoint.script(write("bot://memory/x.md"), "好");
            await say(session, "写");
            return (await results(session)).at(-1);
        };
        expect(await attempt("bot-lyra.c1")).toEqual({status: "error", code: "permission-denied"});
        expect(await attempt("bot-lyra.c2")).toEqual({status: "error", code: "permission-denied"});
        expect(await attempt("bot-lyra.c3")).toEqual({status: "ok"});
        // 指着别的 bot 的会话的那一项：不让它写 lyra 的目录。
        expect(await attempt(`bot-${other}.c1`)).toEqual({status: "ok"});

        ok(await second.client.setFolded({botId: "lyra", chatId: "c3", folded: true}));
        // 指着别的 bot 的会话的一项删得掉，那个会话在跑的不停。
        const held = world.endpoint.hold();
        const running = ok(await second.w.service.session(`bot-${other}.c1`).send({commandId: "m-1", input: {text: "慢慢说"}}));
        await held.arrived;
        ok(await second.client.removeChat({botId: "lyra", chatId: "c4"}));
        expect(second.w.service.running()).toContain(`bot-${other}.c1`);
        held.release();
        await second.w.service.session(`bot-${other}.c1`).waitRun(running.runId!);
        ok(await second.client.removeChat({botId: "lyra", chatId: "c2"}));
        await close(second.w);
        expect(record<StoredChats>(first.path, "bot-chats")!.bots.lyra!.chats).toEqual([broken, {...storedChat(3), createdAt: expect.any(Number), folded: true} as never, nameless]);
    });

    test("输出 9：整份聊天记录读不懂：只有主聊天、照常能用，写 bots.chats-unreadable；新开、收起、删除得 storage-failed，不改写它", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        record<unknown>(first.path, "bot-chats", () => ({bots: ["不是对象"]}));
        const second = await open(first.path);
        expect(events(second.w, "bots.chats-unreadable")).toHaveLength(1);
        expect((await chats(second.client)).map((item) => item.chatId)).toEqual(["main"]);
        expect(ok(await second.client.ensureMain({botId: "lyra"}))).toEqual({sessionId: "bot-lyra"});
        for (const result of [await second.client.createChat({botId: "lyra"}), await second.client.setFolded({botId: "lyra", chatId: "c1", folded: true}), await second.client.removeChat({botId: "lyra", chatId: "c1"})]) expect(result).toMatchObject({ok: false, code: "storage-failed"});
        await close(second.w);
        expect(record<unknown>(first.path, "bot-chats")).toEqual({bots: ["不是对象"]});
    });

    test("状态与转换：bot 记录里有读不出 id 的一项时，不收拾 bot 不在的那些聊天：没主的可能正是它的", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        record<{readonly bots: readonly unknown[]}>(first.path, "bots", (value) => ({bots: [...value.bots, {名字: "没有 id"}]}));
        record<StoredChats>(first.path, "bot-chats", (value) => ({bots: {...value.bots, lost: {nextSeq: 2, chats: [{...storedChat(1), sessionId: "bot-lost.c1"}]}}}));
        const second = await open(first.path);
        // 写入链上的下一件做完时，启动时排进去的收拾已经做完。
        ok(await second.client.setFolded({botId: "lyra", chatId: "c1", folded: true}));
        await close(second.w);
        expect(Object.keys(record<StoredChats>(first.path, "bot-chats")!.bots).sort()).toEqual(["lost", "lyra"]);
    });

    test("bots.md 输出 6：bot 记录里一项带 runtime、一项读不懂：这两个 bot 列出来但不能用，别的 bot 照常；之后的写入原样留着它们", async () => {
        const first = await withMain();
        const external = ok(await first.client.create({preset: DEFAULT_PRESET, name: "外部的"})).botId;
        const broken = ok(await first.client.create({preset: DEFAULT_PRESET, name: "坏的"})).botId;
        ok(await first.client.createChat({botId: external}));
        await close(first.w);
        type StoredBots = {readonly bots: readonly Record<string, unknown>[]};
        const edited = record<StoredBots>(first.path, "bots", (value) => ({bots: value.bots.map((item) => (item.id === external ? {...item, runtime: {kind: "codex", ref: "x"}} : item.id === broken ? {...item, createdAt: "昨天"} : item))}))!;

        const second = await open(first.path);
        await waitUntil("判出不可用", async () => (await bot(second.client, external)).main.state === "unavailable" && (await bot(second.client, broken)).main.state === "unavailable");
        expect((await bot(second.client, external)).main).toMatchObject({state: "unavailable", code: "unsupported-runtime"});
        expect((await bot(second.client, broken)).main).toMatchObject({state: "unavailable", code: "record-invalid"});
        expect(events(second.w, "bots.record-item-invalid").length).toBeGreaterThan(0);
        expect(await second.client.createChat({botId: external})).toMatchObject({ok: false, code: "bot-unavailable", detail: {code: "unsupported-runtime"}});
        expect(await second.client.openChat({botId: external, chatId: "c1"})).toMatchObject({ok: false, code: "bot-unavailable"});
        expect(await second.client.ensureMain({botId: broken})).toMatchObject({ok: false, code: "bot-unavailable", detail: {code: "record-invalid"}});
        expect(ok(await second.client.ensureMain({botId: "lyra"}))).toEqual({sessionId: "bot-lyra"});
        expect((await chat(second.client, "c1", external)).unavailable).toEqual({code: "unsupported-runtime"});
        expect(await second.client.rename({botId: broken, name: "改名"})).toMatchObject({ok: false, code: "storage-failed"});
        const added = ok(await second.client.create({preset: DEFAULT_PRESET, name: "新的"})).botId;
        await close(second.w);
        const after = record<StoredBots>(first.path, "bots")!;
        expect(after.bots.filter((item) => item.id !== added)).toEqual([...edited.bots]);
    });
});

describe("窗口一侧（agent/conversation.md 输出 53）", () => {
    test("按会话 id 打开一场、它的“看到”跟着 chatsChanged 变、报“看到”；别的会话 id 得 unknown-chat", async () => {
        const at = await withMain();
        ok(await at.client.createChat({botId: "lyra"}));
        ok(await at.client.createChat({botId: "lyra"}));
        const reports: string[] = [];
        const stop = new AbortController();
        const side = createSideChats({bots: at.client, report: (code) => reports.push(code), signal: stop.signal});
        expect(side.seenOf("lyra", "bot-lyra.c1")).toBeNull();
        expect(await side.open("lyra", "bot-lyra.c1")).toEqual({ok: true, sessionId: "bot-lyra.c1"});
        expect(side.seenOf("lyra", "bot-lyra.c1")).toBe(0);
        // 主聊天不归这里管：它有自己的“看到”。
        expect(await side.open("lyra", "bot-lyra")).toEqual({ok: false, code: "unknown-chat"});
        expect(await side.open("lyra", "bot-lyra.c9")).toEqual({ok: false, code: "unknown-chat"});

        for (const id of ["bot-lyra.c1", "bot-lyra.c2"]) await say(at.w.service.session(id), "你好");
        await waitUntil("索引跟上", async () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return (await chats(at.client)).filter((item) => item.unread === 1).length === 2;
        });
        const {latestSeq} = await chat(at.client, "c1");
        side.markSeen("lyra", "bot-lyra.c1", latestSeq);
        await waitUntil("看到记下、窗口读回", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return side.seenOf("lyra", "bot-lyra.c1") === latestSeq;
        });
        expect(await chat(at.client, "c1")).toMatchObject({unread: 0});
        expect(await chat(at.client, "c2")).toMatchObject({unread: 1, seenSeq: 0});
        expect(side.seenOf("lyra", "bot-lyra.c2")).toBe(0);
        expect(reports).toEqual([]);
        stop.abort();
    });

    test("名单跟着一个 bot 的聊天（输出 2、3、11）：没跟着时是在读；新开、删除交回时名单里已经有它、没有它；别的窗口新开的随事件到；读不到留着上一次的", async () => {
        const at = await withMain();
        const stop = new AbortController();
        const side = createSideChats({bots: at.client, report: () => undefined, signal: stop.signal});
        const ids = (): string[] => side.list("lyra").items.map((item) => item.chatId);
        expect(side.list("lyra")).toEqual({state: {kind: "loading"}, items: []});
        side.follow("lyra");
        await waitUntil("读到主聊天", () => side.list("lyra").state.kind === "ready");
        expect(ids()).toEqual(["main"]);

        expect(await side.create("lyra")).toEqual({ok: true, sessionId: "bot-lyra.c1"});
        expect(ids()).toEqual(["main", "c1"]);
        ok(await at.client.createChat({botId: "lyra"}));
        await waitUntil("别的窗口新开的到了", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return ids().includes("c2");
        });

        expect(await side.remove("lyra", "c1")).toEqual({ok: true});
        expect(ids()).toEqual(["main", "c2"]);
        // 再删一次（两个窗口同时删）：它确实不在了，算成。
        expect(await side.remove("lyra", "c1")).toEqual({ok: true});
        expect(await side.create("nobody")).toEqual({ok: false, code: "unknown-bot"});

        side.reload("nobody");
        await waitUntil("读不到写上码", () => side.list("nobody").state.kind === "failed");
        expect(side.list("nobody").state).toEqual({kind: "failed", code: "unknown-bot"});
        stop.abort();
    });

    test("F9：聊天清单加载失败后再次 follow 重试，会立刻清掉旧失败回到 loading 并在重试完成后恢复 ready", async () => {
        const at = await withMain();
        ok(await at.client.createChat({botId: "lyra"}));
        const stop = new AbortController();
        let failOnce = true;
        let releaseRetry: (() => void) | null = null;
        const retryGate = new Promise<void>((resolve) => {
            releaseRetry = resolve;
        });
        const bots: typeof at.client = {
            ...at.client,
            chats: async (input) => {
                if (failOnce) {
                    failOnce = false;
                    return {ok: false, code: "disconnected"};
                }
                await retryGate;
                return at.client.chats(input);
            },
        };
        const side = createSideChats({bots, report: () => undefined, signal: stop.signal});
        side.follow("lyra");
        await waitUntil("首次失败记成 failed", () => side.list("lyra").state.kind === "failed");

        // 重试触发瞬间必须同步离开 failed 进入 loading，外部等待方才不会在第一帧按旧失败放弃。
        side.follow("lyra");
        expect(side.list("lyra").state.kind).toBe("loading");
        releaseRetry?.();
        await waitUntil("重试后恢复 ready 并带回副聊天", () => side.list("lyra").state.kind === "ready" && side.list("lyra").items.some((item) => item.chatId === "c1"));
        stop.abort();
    });
});
