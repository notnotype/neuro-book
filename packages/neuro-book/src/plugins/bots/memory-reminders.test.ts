/**
 * 几场聊天共用一份记忆（docs/specs/bots/memory.md 输出 11–13，验收 9–12）：真实服务端内核、真实 `nbook.agent`、文件服务与插件存储，模型是
 * 本机的假端点。
 */

import {describe, expect, test} from "bun:test";
import {readFile, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import {CHATS_PUSH_MS} from "./backend/chats";
import {HEALTH_DEBOUNCE_MS} from "./backend/health";
import {MAX_LINES, mergeLines} from "./backend/memory-news";
import {bot, botsWorlds, chat, editChats, events, isOpen, ok, record, say, storedChat, untilClosed} from "./testing/bots-world";
import type {Opened} from "./testing/bots-world";
import type zhCN from "./locales/zh-CN.json";
import {DEFAULT_PRESET} from "./shared/contracts";
import {BOTS_TEXT_NAMESPACE} from "./shared/text";
import {createOwnerProvider} from "./web/plugin";
import {createSideChats} from "./web/side-chats";
import {createBotsStore} from "./web/store";
import {botsCatalogs} from "./web/text";

const world = botsWorlds("memory-reminders");
const {withMain, open, close} = world;

const A = "bot-lyra.c1";
const B = "bot-lyra.c2";
const memoryFile = (at: Opened, name: string): string => join(at.path, "state", "bots", "lyra", "memory", name);
const personaFile = (at: Opened): string => join(at.path, "state", "bots", "lyra", "persona.md");
const session = (at: Opened, id: string): SessionApi => at.w.service.session(id);

/** 有主聊天与两场副聊天“甲”“乙”的世界，三场都开着。 */
async function withChats(): Promise<Opened> {
    const at = await withMain();
    ok(await at.client.createChat({botId: "lyra", title: "甲"}));
    ok(await at.client.createChat({botId: "lyra", title: "乙"}));
    return at;
}

interface Outcome {
    readonly status: string;
    readonly code?: string;
}
/** 让一场聊天里的模型调一次工具；交回这次的结果。 */
async function call(at: Opened, id: string, tool: string, args: Readonly<Record<string, unknown>>): Promise<Outcome> {
    world.endpoint.script({tool, args}, "好");
    await say(session(at, id), "做");
    return (await session(at, id).path()).findLast((event) => event.type === "toolResult")!.data as unknown as Outcome;
}
const write = (at: Opened, id: string, path: string, content: string): Promise<Outcome> => call(at, id, "write", {path, content});

/** 还没被取走的提醒，按行。 */
const pending = async (at: Opened, id: string): Promise<string[]> => (await session(at, id).snapshot()).notices.flatMap((notice) => notice.text.split("\n"));
const untilPending = (at: Opened, id: string, count: number): Promise<true> => waitUntil(`${id} 有 ${String(count)} 行提醒`, async () => (await pending(at, id)).length === count);
const runs = async (at: Opened, id: string): Promise<number> => (await session(at, id).path()).filter((event) => event.type === "runStarted").length;
const lastRequest = () => world.endpoint.requests.at(-1)!;
const occurrences = (text: string, part: string): number => text.split(part).length - 1;
/** 关着的聊天要补发的，读存储里那份。 */
const waiting = (at: Opened): Record<string, {readonly lines: readonly string[]}> => record<{chats: Record<string, {lines: string[]}>}>(at.path, "bot-memory-news")?.chats ?? {};

describe("别的聊天改了记忆（输出 12）", () => {
    test("验收 9：都开着：别的几场不被唤起，下一次请求的末尾带上它，之前的消息不变；改用全局地址写结果相同；连写几次只有一条、每个文件一行", async () => {
        const at = await withChats();
        await say(session(at, B), "你好");
        const before = lastRequest();
        expect(JSON.stringify(before.messages)).toContain("几场聊天共用这些文件，改已有的用 edit。");
        expect(await write(at, A, "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await untilPending(at, B, 1);
        await untilPending(at, "bot-lyra", 1);
        expect(await runs(at, B)).toBe(1);
        // 写的那场自己不收：没有待取的，也没有已经在这一轮里取走的。
        expect(await pending(at, A)).toEqual([]);
        expect(JSON.stringify((await session(at, A).log({afterSeq: 0, limit: 2_000})).events)).not.toContain("改了记忆");

        await say(session(at, B), "接着聊");
        const line = "聊天「甲」改了记忆：bot://memory/x.md";
        const after = lastRequest();
        expect(after.messages.slice(0, before.messages.length)).toEqual([...before.messages]);
        expect(JSON.stringify(after.messages.at(-1))).toContain(line);
        expect(occurrences(JSON.stringify(after.messages), line)).toBe(1);
        expect(await pending(at, B)).toEqual([]);

        for (const path of ["bots://lyra/memory/x.md", "bot://memory/y.md", "bot://memory/x.md"]) expect(await write(at, A, path, path)).toMatchObject({status: "ok"});
        await untilPending(at, B, 2);
        expect(await pending(at, B)).toEqual([line, "聊天「甲」改了记忆：bot://memory/y.md"]);
        expect((await session(at, B).snapshot()).notices).toHaveLength(1);

        // 主聊天与没有标题的写的，各自的写法。
        ok(await at.client.createChat({botId: "lyra"}));
        expect(await write(at, "bot-lyra", "bot://memory/main.md", "主")).toMatchObject({status: "ok"});
        expect(await write(at, "bot-lyra.c3", "bot://memory/side.md", "副")).toMatchObject({status: "ok"});
        await untilPending(at, B, 4);
        expect((await pending(at, B)).slice(2)).toEqual(["聊天「主聊天」改了记忆：bot://memory/main.md", "聊天「未命名」改了记忆：bot://memory/side.md"]);
    });

    test("按真实位置：经链接改到别的记忆的写那个记忆；经链接改到人设的、改人设的、没写成的都不提醒", async () => {
        const at = await withChats();
        await writeFile(memoryFile(at, "x.md"), "原来");
        await symlink("x.md", memoryFile(at, "link.md"));
        await symlink("../persona.md", memoryFile(at, "who.md"));
        ok(await session(at, A).changeSettings({commandId: "yolo", patch: {core: {approvalMode: "yolo"}}}));
        expect(await write(at, A, "bot://memory/x.md", "没读过")).toMatchObject({status: "error", code: "stale-write"});
        await call(at, A, "read", {path: "bot://memory/who.md"});
        expect(await write(at, A, "bot://memory/who.md", "新人设")).toMatchObject({status: "ok"});
        expect(await readFile(personaFile(at), "utf8")).toBe("新人设");
        expect(await write(at, A, "bot://persona.md", "更新的人设")).toMatchObject({status: "ok"});
        await call(at, A, "read", {path: "bot://memory/link.md"});
        expect(await write(at, A, "bot://memory/link.md", "经链接写的")).toMatchObject({status: "ok"});
        await untilPending(at, B, 1);
        expect(await pending(at, B)).toEqual(["聊天「甲」改了记忆：bot://memory/x.md"]);
    });

    test("验收 10：关着的不为它打开；重启之后给它发话，第一次请求就带上，之后不再重复", async () => {
        const first = await withChats();
        await untilClosed(first, B);
        await untilClosed(first, A);
        expect(await write(first, "bot-lyra", "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        expect(await write(first, "bot-lyra", "bot://memory/y.md", "一")).toMatchObject({status: "ok"});
        await waitUntil("记下两行", () => waiting(first)[B]?.lines.length === 2);
        expect(await isOpen(first.path, B)).toBe(false);
        await close(first.w);

        const at = await open(first.path);
        await say(session(at, B), "在吗");
        const line = "聊天「主聊天」改了记忆：bot://memory/x.md";
        expect(JSON.stringify(lastRequest().messages.at(-1))).toContain(line);
        expect(JSON.stringify(lastRequest().messages.at(-1))).toContain("bot://memory/y.md");
        await waitUntil("补发过的删掉", () => waiting(at)[B] === undefined);
        // 没发话的那场还记着。
        expect(waiting(at)[A]?.lines).toHaveLength(2);
        await untilClosed(at, B);
        await say(session(at, B), "还在吗");
        expect(occurrences(JSON.stringify(lastRequest().messages), line)).toBe(1);
        expect(events(at.w, "bots.memory-news-failed")).toEqual([]);
    });

    test("打开着时留下、没取走就关上的：重新打开时与关着期间的并成一条", async () => {
        const at = await withChats();
        expect(await write(at, "bot-lyra", "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await untilPending(at, B, 1);
        await untilClosed(at, B);
        expect(await write(at, "bot-lyra", "bot://memory/y.md", "一")).toMatchObject({status: "ok"});
        await waitUntil("记下", () => waiting(at)[B] !== undefined);
        await say(session(at, B), "在吗");
        const text = JSON.stringify(lastRequest().messages);
        for (const name of ["x.md", "y.md"]) expect(occurrences(text, `改了记忆：bot://memory/${name}`)).toBe(1);
    });

    test("删掉的聊天不再记；还没建出主对话的 bot 不记主聊天", async () => {
        const at = await open(world.fresh());
        for (const title of ["甲", "乙", "丙"]) ok(await at.client.createChat({botId: "lyra", title}));
        for (const id of [B, "bot-lyra.c3"]) await untilClosed(at, id);
        ok(await at.client.removeChat({botId: "lyra", chatId: "c2"}));
        expect(await write(at, A, "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await waitUntil("最后一场记下", () => waiting(at)["bot-lyra.c3"] !== undefined);
        expect(Object.keys(waiting(at))).toEqual(["bot-lyra.c3"]);
        expect(ok(await at.client.list({}))[0]!.main.state).toBe("none");
    });

    test("聊天记录里指着别的 bot 的会话的一项（用不了）：不往那个会话发，也不替它记", async () => {
        const first = await withMain();
        const other = ok(await first.client.create({preset: DEFAULT_PRESET, name: "别的"})).botId;
        const foreign = `bot-${other}.c1`;
        ok(await first.client.createChat({botId: other}));
        ok(await first.client.createChat({botId: "lyra"}));
        await close(first.w);
        // 排在前面：轮到后面那场记下时，它已经处理过了。
        editChats(first.path, (items) => [storedChat(2, {sessionId: foreign}), ...items]);
        const at = await open(first.path);
        await session(at, foreign).snapshot();
        expect(await write(at, "bot-lyra", "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await waitUntil("能用的那场记下", () => waiting(at)[A] !== undefined);
        expect(await pending(at, foreign)).toEqual([]);
        expect(Object.keys(waiting(at))).toEqual([A]);
    });

    test("写完立即停止：给关着的那场的提醒存下了，重启后带上", async () => {
        const first = await withChats();
        await untilClosed(first, B);
        expect(await write(first, A, "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await close(first.w);
        const at = await open(first.path);
        await say(session(at, B), "在吗");
        expect(JSON.stringify(lastRequest().messages.at(-1))).toContain("聊天「甲」改了记忆：bot://memory/x.md");
    });

    test("提醒发不出去（那一场的提醒到了上限）：写记忆照常，写诊断；记着，下一次打开时补发", async () => {
        const at = await withChats();
        const other = session(at, B).as({kind: "host", source: {plugin: "test.agent-probe", label: "占位"}});
        for (let index = 0; index < 64; index += 1) ok(await other.notice({commandId: `full-${String(index)}`, text: `占位 ${String(index)}`, wake: false}));
        expect(await write(at, A, "bot://memory/x.md", "一")).toMatchObject({status: "ok"});
        await waitUntil("记下", () => waiting(at)[B] !== undefined);
        expect(events(at.w, "bots.memory-news-failed").map((item) => item.data)).toEqual([{session: B, code: "notice-budget"}]);
        await say(session(at, B), "清掉占位");
        await untilClosed(at, B);
        await say(session(at, B), "在吗");
        expect(JSON.stringify(lastRequest().messages.at(-1))).toContain("聊天「甲」改了记忆：bot://memory/x.md");
    });

    test("合并：不重复、保持先后；超出 50 行或太长的不列，末行写明，之后再并也还写着", () => {
        const lines = (from: number, count: number): string[] => Array.from({length: count}, (_, index) => `第 ${String(from + index)} 行`);
        expect(mergeLines(["甲", "乙"], ["乙", "丙"])).toEqual(["甲", "乙", "丙"]);
        expect(mergeLines(lines(0, MAX_LINES))).toEqual(lines(0, MAX_LINES));
        const over = mergeLines(lines(0, MAX_LINES), ["多的"]);
        expect(over).toEqual([...lines(0, MAX_LINES), "另有改动没有列出"]);
        expect(mergeLines(over, ["再多的"])).toEqual(over);
        const long = mergeLines(Array.from({length: 10}, (_, index) => `${String(index)}${"长".repeat(1_000)}`));
        expect(long.at(-1)).toBe("另有改动没有列出");
        expect(Buffer.byteLength(long.join("\n"))).toBeLessThan(17 * 1024);
    });
});

describe("不盖掉别的聊天刚写的（输出 13）", () => {
    test("验收 11：读过之后别的聊天改了，得 stale-write、文件是那场写的样子，重读之后写成功；用户在编辑器里改过、经链接写同样", async () => {
        const at = await withChats();
        expect(await write(at, A, "bot://memory/x.md", "甲写的")).toMatchObject({status: "ok"});
        await call(at, B, "read", {path: "bot://memory/x.md"});
        expect(await write(at, A, "bots://lyra/memory/x.md", "甲又写的")).toMatchObject({status: "ok"});
        expect(await write(at, B, "bot://memory/x.md", "乙写的")).toMatchObject({status: "error", code: "stale-write"});
        expect(await readFile(memoryFile(at, "x.md"), "utf8")).toBe("甲又写的");
        await call(at, B, "read", {path: "bot://memory/x.md"});
        expect(await write(at, B, "bot://memory/x.md", "乙写的")).toMatchObject({status: "ok"});

        await writeFile(memoryFile(at, "x.md"), "用户改的");
        await symlink("x.md", memoryFile(at, "link.md"));
        expect(await write(at, B, "bot://memory/link.md", "乙又写的")).toMatchObject({status: "error", code: "stale-write"});
        expect(await readFile(memoryFile(at, "x.md"), "utf8")).toBe("用户改的");
        // 人设也在这个根下。
        await call(at, B, "read", {path: "bot://persona.md"});
        await writeFile(personaFile(at), "用户改的人设");
        ok(await session(at, B).changeSettings({commandId: "yolo", patch: {core: {approvalMode: "yolo"}}}));
        expect(await write(at, B, "bot://persona.md", "乙写的人设")).toMatchObject({status: "error", code: "stale-write"});
    });
});

describe("人设已变，按场（输出 11，验收 12）", () => {
    test("副聊天开着时改人设：它与主聊天都出；在它里面应用之后它的消失，主聊天的还在；关上之后没有状态，重新打开照旧比", async () => {
        const at = await withChats();
        const until = async (what: string, check: () => Promise<boolean>): Promise<void> => {
            await waitUntil(what, () => {
                at.w.settings.clock.advance(HEALTH_DEBOUNCE_MS);
                return check();
            });
        };
        const changed = async (chatId: string): Promise<boolean> => (await chat(at.client, chatId)).health.personaChanged;
        const pushed: string[] = [];
        const subscribed = ok(await at.client.events.chatsChanged.subscribe({}, ({botId}) => pushed.push(botId)));
        const stop = new AbortController();
        const side = createSideChats({bots: at.client, report: () => undefined, signal: stop.signal});
        expect(side.healthOf("lyra", A)).toBeNull();
        await side.open("lyra", A);
        expect(side.healthOf("lyra", A)).toEqual({personaChanged: false, memory: []});

        await writeFile(personaFile(at), "我是新的星璃。\n");
        await until("三场都报", async () => (await changed("c1")) && (await changed("c2")) && (await changed("main")));
        expect((await bot(at.client)).health.personaChanged).toBe(true);
        await waitUntil("窗口跟着变", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return side.healthOf("lyra", A)?.personaChanged === true;
        });
        expect(pushed.length).toBeGreaterThan(0);
        const store = createBotsStore({bots: at.client, report: () => undefined, signal: stop.signal});
        const provider = createOwnerProvider(store, side, boundText<typeof zhCN>(testTextPort("zh-CN", {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE), at.client);
        const shown = (sessionId: string): string[] => (provider.reminders?.({ownerId: "lyra", sessionId}) ?? []).map((reminder) => reminder.text);
        expect(shown(A)).toEqual(["人设改过了"]);
        await waitUntil("主聊天的也到了", () => shown("bot-lyra").length === 1);

        ok(await session(at, A).reload({commandId: "apply"}));
        await until("应用的那场消失", async () => !(await changed("c1")));
        expect(await changed("c2")).toBe(true);
        expect((await bot(at.client)).health.personaChanged).toBe(true);
        await waitUntil("窗口里也消失", () => {
            at.w.settings.clock.advance(CHATS_PUSH_MS);
            return shown(A).length === 0;
        });
        expect(shown(B)).toEqual(["人设改过了"]);
        expect(shown("bot-lyra")).toEqual(["人设改过了"]);

        await untilClosed(at, B);
        expect(await changed("c2")).toBe(false);
        await session(at, B).snapshot();
        await until("打开后照旧比", () => changed("c2"));
        stop.abort();
        subscribed.release();
    });
});
