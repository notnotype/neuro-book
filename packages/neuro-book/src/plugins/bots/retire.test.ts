/**
 * 删掉的聊天与 bot 不再运行（docs/specs/bots/chats.md 输出 11、12，bots.md 输出 23）：真实服务端内核、真实 `nbook.agent`，模型是本机的假端点。
 */

import {describe, expect, test} from "bun:test";
import {readdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createJsonlStore} from "@notnotype/nb-harness/kernel";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {CHATS_PUSH_MS} from "./backend/chats";
import {DEFAULT_PRESET, mainSessionId} from "./shared/contracts";
import {botsWorlds, chats, editChats, events, logOf, ok, record, say, storedChat, untilClosed} from "./testing/bots-world";
import type {Opened, StoredChats} from "./testing/bots-world";

const world = botsWorlds("bot-retire");
const {fresh, open, withMain, close} = world;

/** 一个会话的日志里某种事件的个数：删掉的 bot 的会话门面上拿不到，读文件。 */
async function countOf(path: string, sessionId: string, type: string): Promise<number> {
    const text = await readFile(logOf(path, sessionId), "utf8");
    return text.split("\n").filter((line) => line !== "" && (JSON.parse(line) as {type?: string}).type === type).length;
}

const spawn = (prompt: string) => ({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt, initial: {role: "查资料"}, async: true}});
const undeliverable = (at: Opened) => at.w.settings.diagnostics("hub").query({}).records.filter((item) => item.event.endsWith("job-receipt-undeliverable"));

/** 占住一个关着的会话的日志：别处打开它得 `session-busy`。交回放开。 */
async function occupy(path: string, sessionId: string): Promise<() => Promise<void>> {
    const store = createJsonlStore({root: join(path, "state", "agent", "sessions")});
    const opened = await store.open(sessionId);
    if (!opened.ok) throw new Error(opened.code);
    return () => store.close(opened.value);
}

/** 建第二个 bot（剩一个时删不掉），开好它的主对话。 */
async function second(at: Opened): Promise<{readonly botId: string; readonly main: string}> {
    const {botId} = ok(await at.client.create({preset: DEFAULT_PRESET, name: "小满"}));
    ok(await at.client.ensureMain({botId}));
    return {botId, main: mainSessionId(botId)};
}

describe("删除 bot 时（验收 5，bots.md 输出 23）", () => {
    test("主对话空闲、后台子代理在跑：删掉 bot 之后子代理停下，它的结果不再叫醒主对话", async () => {
        const at = await open(fresh());
        const {botId, main} = await second(at);
        const held = world.endpoint.holdFor("慢慢查");
        world.endpoint.script(spawn("慢慢查"), "派出去了");
        await say(at.w.service.session(main), "派一个去查");
        await held.arrived;
        expect(at.w.service.running()).not.toContain(main);
        ok(await at.client.remove({botId}));
        // 交回时子代理已经停下，不等它自己跑完。
        expect(at.w.service.running()).toEqual([]);
        held.release();
        await waitUntil("回执有了去处", async () => (await countOf(at.path, main, "runStarted")) > 1 || undeliverable(at).length > 0);
        expect(await countOf(at.path, main, "runStarted")).toBe(1);
        expect(await countOf(at.path, main, "retired")).toBe(1);
        expect(undeliverable(at)).toHaveLength(1);
    });

    test("主对话正在跑、又派了后台子代理：都停下，主对话那一轮以用户的身份停，不再开新的", async () => {
        const at = await open(fresh());
        const {botId, main} = await second(at);
        const child = world.endpoint.holdFor("慢慢查");
        world.endpoint.scriptFor("派一个去查", spawn("慢慢查"));
        const own = world.endpoint.holdFor("派一个去查", 2);
        ok(await at.w.service.session(main).send({commandId: "m-1", input: {text: "派一个去查"}}));
        await Promise.all([child.arrived, own.arrived]);
        ok(await at.client.remove({botId}));
        expect(at.w.service.running()).toEqual([]);
        for (const hold of [child, own]) hold.release();
        await waitUntil("子代理的回执有了去处", () => undeliverable(at).length > 0);
        expect(await countOf(at.path, main, "runStarted")).toBe(1);
        expect(await countOf(at.path, main, "runEnded")).toBe(1);
    });

    test("副聊天派的后台子代理在跑：删掉 bot 之后它也停下", async () => {
        const at = await open(fresh());
        const {botId, main} = await second(at);
        ok(await at.client.createChat({botId}));
        const held = world.endpoint.holdFor("慢慢查");
        world.endpoint.script(spawn("慢慢查"), "派出去了");
        await say(at.w.service.session(`${main}.c1`), "派一个去查");
        await held.arrived;
        ok(await at.client.remove({botId}));
        expect(at.w.service.running()).toEqual([]);
        held.release();
    });

    test("chats.md 验收 7：新开与删除 bot 同时到，两种先后都一样：这个 bot 名下没有一个没退役的会话", async () => {
        const at = await withMain();
        for (const createFirst of [true, false]) {
            const {botId} = await second(at);
            ok(await at.client.createChat({botId}));
            const calls = [() => at.client.createChat({botId}), () => at.client.remove({botId})];
            await Promise.all((createFirst ? calls : calls.reverse()).map((call) => call()));
            const sessions = (await readdir(join(at.path, "state", "agent", "sessions"))).filter((id) => id === mainSessionId(botId) || id.startsWith(`${mainSessionId(botId)}.`));
            expect(sessions).toHaveLength(createFirst ? 3 : 2);
            for (const id of sessions) expect([id, await countOf(at.path, id, "retired")]).toEqual([id, 1]);
        }
    });

    test("写下删除标记之后、退役之前进程被杀：重启时先让主对话与副聊天退役，再改成墓碑", async () => {
        const first = await open(fresh());
        const {botId, main} = await second(first);
        ok(await first.client.createChat({botId}));
        await close(first.w);
        await writeFile(join(first.path, "state", "bots", botId, ".removed.json"), "");
        const again = await open(first.path);
        for (const id of [main, `${main}.c1`]) expect([id, await countOf(first.path, id, "retired")]).toEqual([id, 1]);
        expect(await readdir(join(first.path, "state", "bots"))).toContain(`.removed-${botId}`);
        expect(events(again.w, "bots.removed-recovered")).toHaveLength(1);
        await close(again.w);
        expect(Object.keys(record<StoredChats>(first.path, "bot-chats")!.bots)).toEqual([]);
    });

    test("重启收拾时主对话退役不了：副聊天照样退役，但不改成墓碑；再下一次启动补做", async () => {
        const first = await open(fresh());
        const {botId, main} = await second(first);
        ok(await first.client.createChat({botId}));
        await close(first.w);
        await writeFile(join(first.path, "state", "bots", botId, ".removed.json"), "");
        const release = await occupy(first.path, main);
        const again = await open(first.path);
        ok(await again.client.list({}));
        await release();
        expect(await countOf(first.path, main, "retired")).toBe(0);
        expect(await countOf(first.path, `${main}.c1`, "retired")).toBe(1);
        expect(await readdir(join(first.path, "state", "bots"))).toContain(botId);
        await close(again.w);
        const third = await open(first.path);
        ok(await third.client.list({}));
        expect(await countOf(first.path, main, "retired")).toBe(1);
        expect(await readdir(join(first.path, "state", "bots"))).toContain(`.removed-${botId}`);
    });

    test("一场副聊天这次退役不了：bot 照样删掉、交回成功，目录留着删除标记；重启时补做，做完才成墓碑", async () => {
        const first = await open(fresh());
        const {botId, main} = await second(first);
        ok(await first.client.createChat({botId}));
        await close(first.w);
        const again = await open(first.path);
        const release = await occupy(first.path, `${main}.c1`);
        ok(await again.client.remove({botId}));
        await release();
        expect(ok(await again.client.list({})).map((item) => item.id)).toEqual(["lyra"]);
        expect(await countOf(first.path, `${main}.c1`, "retired")).toBe(0);
        expect(await readdir(join(first.path, "state", "bots"))).toContain(botId);
        expect(events(again.w, "bots.remove-failed").map((item) => item.data)).toEqual([{bot: botId, step: "retire"}]);
        await close(again.w);
        const third = await open(first.path);
        expect(await countOf(first.path, `${main}.c1`, "retired")).toBe(1);
        expect(await readdir(join(first.path, "state", "bots"))).toContain(`.removed-${botId}`);
        expect(await third.client.chats({botId})).toMatchObject({ok: false, code: "unknown-bot"});
    });
});

describe("删除一场副聊天时（chats.md 输出 11，验收 8）", () => {
    test("它派出的后台子代理停下，回执不叫醒它；读得到、能从它分叉；别的指令得 session-retired，日志除了退役不再多；重启后也一样", async () => {
        const at = await withMain();
        ok(await at.client.createChat({botId: "lyra"}));
        const side = at.w.service.session("bot-lyra.c1");
        const held = world.endpoint.holdFor("慢慢查");
        world.endpoint.script(spawn("慢慢查"), "派出去了");
        await say(side, "派一个去查");
        await held.arrived;
        ok(await at.client.removeChat({botId: "lyra", chatId: "c1"}));
        expect(at.w.service.running()).toEqual([]);
        held.release();
        await waitUntil("回执送不进去", () => undeliverable(at).length > 0);
        const log = await readFile(logOf(at.path, "bot-lyra.c1"), "utf8");
        expect(log.split("\n").filter((line) => line.includes("\"runStarted\""))).toHaveLength(1);
        for (const result of [await side.send({commandId: "m-2", input: {text: "在吗"}}), await side.start({commandId: "m-3"}), await side.setTitle({commandId: "m-4", title: "改名"})]) expect(result).toMatchObject({ok: false, code: "session-retired"});
        expect((await side.path()).some((event) => event.type === "assistant")).toBe(true);
        expect(await readFile(logOf(at.path, "bot-lyra.c1"), "utf8")).toBe(log);
        await close(at.w);
        expect(await readFile(join(at.path, "state", "agent", "jobs", "ledger.json"), "utf8")).toContain("bot-lyra.c1");

        const again = await open(at.path);
        // 账本里留着那件没送出去的回执：补发得到已退役，直接去掉，不留到再下一次。
        await waitUntil("账本清空", async () => !(await readdir(join(at.path, "state", "agent", "jobs"))).includes("ledger.json"));
        expect(again.w.settings.diagnostics("hub").query({}).records.filter((item) => item.event.endsWith("job-ledger-replay-failed"))).toEqual([]);
        const reopened = again.w.service.session("bot-lyra.c1");
        expect((await reopened.snapshot()).readOnly).toEqual({code: "session-retired"});
        expect(await reopened.send({commandId: "m-5", input: {text: "在吗"}})).toMatchObject({ok: false, code: "session-retired"});
        expect(await readFile(logOf(at.path, "bot-lyra.c1"), "utf8")).toBe(log);
    });

    test("退役之后、写下 removing 之前进程被杀：重启后不列、打不开，记录里拿掉它", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        ok(await first.client.createChat({botId: "lyra"}));
        ok(await first.client.removeChat({botId: "lyra", chatId: "c1"}));
        await close(first.w);
        editChats(first.path, (items) => [storedChat(1), ...items]);
        const again = await open(first.path);
        expect((await chats(again.client)).map((item) => item.chatId)).toEqual(["main", "c2"]);
        expect(await again.client.openChat({botId: "lyra", chatId: "c1"})).toMatchObject({ok: false, code: "unknown-chat"});
        // 写入链上的下一件做完时，启动时排进去的收拾已经做完。
        ok(await again.client.setFolded({botId: "lyra", chatId: "c2", folded: true}));
        await close(again.w);
        expect(record<StoredChats>(first.path, "bot-chats")!.bots.lyra!.chats.map((item) => item.chatId)).toEqual(["c2"]);
        expect(await countOf(first.path, "bot-lyra.c1", "retired")).toBe(1);
    });

    test("退役不了：得 chat-remove-failed，什么都没变、照样能聊；之后再删就成", async () => {
        const at = await withMain();
        ok(await at.client.createChat({botId: "lyra"}));
        await untilClosed(at, "bot-lyra.c1");
        const release = await occupy(at.path, "bot-lyra.c1");
        expect(await at.client.removeChat({botId: "lyra", chatId: "c1"})).toEqual({ok: false, code: "chat-remove-failed", detail: {code: "session-busy"}});
        await release();
        at.w.settings.clock.advance(CHATS_PUSH_MS);
        expect((await chats(at.client)).map((item) => item.chatId)).toEqual(["main", "c1"]);
        await say(at.w.service.session("bot-lyra.c1"), "还在吗");
        ok(await at.client.removeChat({botId: "lyra", chatId: "c1"}));
        expect((await chats(at.client)).map((item) => item.chatId)).toEqual(["main"]);
    });

    test("日志读不懂的一场：没有会话可退役，照样删得掉，日志原样留着", async () => {
        const first = await withMain();
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        await writeFile(logOf(first.path, "bot-lyra.c1"), "不是日志\n");
        const again = await open(first.path);
        ok(await again.client.removeChat({botId: "lyra", chatId: "c1"}));
        expect((await chats(again.client)).map((item) => item.chatId)).toEqual(["main"]);
        expect(events(again.w, "bots.session-retire-skipped").map((item) => (item.data as {session: string}).session)).toEqual(["bot-lyra.c1"]);
        expect(await readFile(logOf(first.path, "bot-lyra.c1"), "utf8")).toBe("不是日志\n");
    });
});
