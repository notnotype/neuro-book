/**
 * bot 服务的启动先后（docs/specs/bots/bots.md 输出 4 与“时序与寿命”）：`ensureMain` 等后台任务建好 bot 再做，建出来时推一次变化。缺省
 * 预设的文件核对要卡在半路，真实插件激活里造不出这个时刻：预设表与建 bot 用真的（真实文件、按入口同一个查找），记录存储与主对话用照
 * 合同写的替身（真实的存储与持有由 `bots.test.ts` 测）。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {chmod, copyFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {entryInside} from "nbook/plugin-platform/backend/plugin-files";
import {updateRecord} from "nbook/shared/storage";
import type {RecordHandle, RecordSnapshot, StorageService, WriteResult} from "nbook/shared/storage";

import {DEFAULT_PRESET} from "../shared/contracts";
import type {BotPresetDeclaration} from "../shared/contracts";
import {AvatarWrites, createAvatarRoutes} from "./avatar";
import {BotService} from "./bots";
import {locateBuiltinBots} from "./builtin-root";
import {BotsStopping} from "./main";
import type {MainConversations} from "./main";
import {PinnedBots} from "./pinned";
import {PresetTable} from "./presets";
import {BotStore} from "./store";
import type {BotRecord, ReadBots, StoredChange} from "./store";
import type {UnreadTracker} from "./unread";
import {memoryRecord} from "./testing/memory-record";
import type {MemoryRecord} from "./testing/memory-record";
import {NO_CHATS} from "./testing/no-chats";

/**
 * 会话库里没有任何会话：`header` 照 `AgentService` 的合同交回 `session-not-found`，`running()` 是空的；没有运行时删除不取会话视图
 * （真实的会话库由 `bots.test.ts` 测）。
 */
const NO_SESSIONS: Pick<AgentService, "header" | "running" | "session" | "retire" | "stopDescendants"> = {
    retire: async () => ({ok: false, code: "session-not-found"}),
    stopDescendants: async () => ({ok: false, code: "session-not-found"}),
    header: async () => ({ok: false, code: "session-not-found"}),
    running: () => [],
    session: (id) => {
        throw new Error(`没有运行时不该取会话 ${id} 的视图`);
    },
};

type PinnedValue = {pinned: Record<string, number>};

/** 置顶记录（内存，照存储合同）上的置顶：不给 `record` 时是一份空的，给了时几次重启共用它。 */
const pinsOn = (record: MemoryRecord<PinnedValue> = memoryRecord<PinnedValue>({status: "missing"})): PinnedBots =>
    new PinnedBots({storage: record.storage, clock: {now: () => 7, schedule: () => () => undefined}, report: () => undefined});

let tmp = "";
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-bots", "service");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

describe("bot 服务的启动先后", () => {
    test("输出 4、10、时序与寿命：后台任务建好 bot 之前到的 ensureMain 与 rename 等它；建出来时推一次变化，list 里有它与算过的头像", async () => {
        const builtin = join(tmp, "builtin");
        await mkdir(join(builtin, "lyra"), {recursive: true});
        await writeFile(join(builtin, "lyra", "persona.md"), "人设");
        await writeFile(join(builtin, "lyra", "avatar.webp"), "图");
        let open!: () => void;
        const checking = new Promise<void>((resolve) => {
            open = resolve;
        });
        const presets = new PresetTable({report: () => undefined, locate: async (_plugin, path, kind) => {
            await checking;
            const found = await entryInside(builtin, path.split("/"), kind);
            return typeof found === "object" && "path" in found ? found.path : null;
        }});
        let saved: BotRecord[] = [];
        const store = {
            read: async (): Promise<ReadBots> => ({ok: true, bots: saved}),
            add: async (bot: BotRecord): Promise<ReadBots> => {
                saved = [...saved, bot];
                return {ok: true, bots: saved};
            },
            rename: async (botId: string, name: string): Promise<StoredChange> => {
                const current = saved.find((bot) => bot.id === botId);
                if (current === undefined) return {ok: false, code: "unknown-bot"};
                if (current.name === name) return {ok: true, changed: false};
                saved = saved.map((bot) => (bot.id === botId ? {...bot, name} : bot));
                return {ok: true, changed: true};
            },
        } as unknown as BotStore;
        const ensured: string[] = [];
        const main = {
            state: () => ({state: "none"}),
            ensure: async (bot: BotRecord) => {
                ensured.push(bot.id);
                return {ok: true, sessionId: `bot-${bot.id}`};
            },
        } as unknown as MainConversations;
        const root = join(tmp, "user-bots");
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const service = new BotService({store, root, presets, main, unread, chats: NO_CHATS, pinned: pinsOn(), agent: NO_SESSIONS, avatarWrites: new AvatarWrites(), inform: () => undefined, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
        const pushed: string[][] = [];
        service.onChanged(() => pushed.push(service.list().map((bot) => bot.id)));
        // `bots://` 的根跟着它推（memory.md 输出 1）：记下读到的（空的）记录、建出 bot、改名各一次。
        let recordsPushed = 0;
        service.onRecordsChanged(() => {
            recordsPushed += 1;
        });

        const early = service.ensureMain("lyra");
        const renaming = service.rename("lyra", " 小璃 ");
        let settled = false;
        void Promise.race([early, renaming]).then(() => {
            settled = true;
        });
        const declaration: BotPresetDeclaration = {name: "星璃", avatar: "lyra/avatar.webp", profile: "nbook.bots.companion", persona: "lyra/persona.md"};
        presets.receiver.published!({id: DEFAULT_PRESET, plugin: "nbook.bots", declaration} as unknown as ContributionHandle<BotPresetDeclaration>, undefined);
        service.start();
        for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(settled).toBe(false);
        expect(service.list()).toEqual([]);
        // 读到的（空的）记录先记下、推一次，再等缺省预设的核对；读记录前的恢复要列目录，等它推到而不是数轮次。
        await waitUntil("记下读到的空记录", () => recordsPushed === 1);

        open();
        expect(await early).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(await renaming).toEqual({ok: true, name: "小璃"});
        expect(recordsPushed).toBe(3);
        // 预设头像不是图片（这里只写了一个字）：路由给不出图，版本为 null。
        expect(service.list()).toEqual([{id: "lyra", name: "小璃", main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: null, custom: false}, profile: "nbook.bots.companion", pinnedAt: null, health: {personaChanged: false, memory: []}, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}}]);
        expect(pushed.at(-1)).toEqual(["lyra"]);
        expect(saved).toEqual([{id: "lyra", name: "小璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 7}]);
        expect((await readdir(join(root, "lyra"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        // 没有记忆种子时 memory/ 是空的（bots.md 输出 5）。
        expect(await readdir(join(root, "lyra", "memory"))).toEqual([]);
        expect(ensured[0]).toBe("lyra");
        await service.stop();
    });

    test("输出 7、时序与寿命：读完记录之后先算出每个 bot 的头像版本再交出列表：start 之前订阅，每次推送与 loaded 之前取到的列表里，有项时头像版本都已算出", async () => {
        // 预设头像是真实的内置 WebP，算出的版本是字符串；没算过的是 null，区分得开。
        const root = join(tmp, "avatar-before-list");
        await mkdir(join(root, "lyra"), {recursive: true});
        await copyFile(join(locateBuiltinBots()!, "lyra", "avatar.webp"), join(root, "lyra", "avatar.webp"));
        const store = {read: async (): Promise<ReadBots> => ({ok: true, bots: [{id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 1}]})} as unknown as BotStore;
        const main = {state: () => ({state: "none"}), ensure: async () => ({ok: true, sessionId: "bot-lyra"})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const service = new BotService({store, root, presets: new PresetTable({report: () => undefined, locate: async () => null}), main, unread, chats: NO_CHATS, pinned: pinsOn(), agent: NO_SESSIONS, avatarWrites: new AvatarWrites(), inform: () => undefined, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
        const seen: (string | null)[][] = [];
        const look = (): void => {
            const items = service.list();
            if (items.length > 0) seen.push(items.map((item) => item.avatar.version));
        };
        service.onChanged(look);
        let loaded = false;
        void service.loaded().then(() => {
            loaded = true;
        });
        service.start();
        // 读记录与算头像之间隔着几次文件操作：每轮事件循环取一次列表，直到交出列表。
        while (!loaded) {
            look();
            await new Promise((resolve) => setImmediate(resolve));
        }
        look();
        expect(seen.length).toBeGreaterThan(0);
        for (const versions of seen) expect(versions.map((version) => typeof version)).toEqual(["string"]);
        await service.stop();
    });

    test("输出 10：写入结果不确定（unknown-outcome）之后，list 与 botsChanged 跟上存储里读回的名字：重读失败时下一次改同一个名字补上，重读到别的名字时当场跟上", async () => {
        // 真实的 BotStore 接一个照存储合同写的内存记录：`update` 用共用的 `updateRecord`；`save` 可以让它“写下了、回执丢了、紧接着的重读
        // 失败”或“没写下、回执也丢了”。真实存储在本机造不出 unknown-outcome。
        type Value = {bots: BotRecord[]};
        let value: Value = {bots: [{id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 1}]};
        let revision = 1;
        let nextSave: "written-unreadable" | "lost" | null = null;
        let failReads = 0;
        const snapshot = async (): Promise<RecordSnapshot<Value>> => {
            if (failReads > 0) {
                failReads -= 1;
                return {status: "error", code: "io-error", detail: "读不了"};
            }
            return {status: "ok", value: structuredClone(value), revision: String(revision)};
        };
        const handle = {
            read: snapshot,
            save: async (next: Value, options: {readonly expect: string | null}): Promise<WriteResult> => {
                if (options.expect !== String(revision)) return {ok: false, code: "conflict", detail: "别人先写了"};
                const mode = nextSave;
                nextSave = null;
                if (mode !== "lost") {
                    value = structuredClone(next);
                    revision += 1;
                }
                if (mode === "written-unreadable") failReads = 1;
                if (mode !== null) return {ok: false, code: "unknown-outcome", detail: "回执丢了"};
                return {ok: true, revision: String(revision)};
            },
        };
        const record = {...handle, update: (change: (current: Value | null) => Value) => updateRecord(handle, change)} as unknown as RecordHandle<Value>;
        const storage = {open: async () => ({ok: true, handle: record})} as unknown as StorageService;
        const store = await BotStore.open(storage);
        if (!(store instanceof BotStore)) throw new Error(store.detail);

        const root = join(tmp, "unknown-outcome");
        const presets = new PresetTable({report: () => undefined, locate: async () => null});
        const main = {state: () => ({state: "none"}), ensure: async () => ({ok: true, sessionId: "bot-lyra"})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const service = new BotService({store, root, presets, main, unread, chats: NO_CHATS, pinned: pinsOn(), agent: NO_SESSIONS, avatarWrites: new AvatarWrites(), inform: () => undefined, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
        const pushed: string[] = [];
        service.onChanged(() => pushed.push(service.list()[0]?.name ?? ""));
        service.start();
        await service.loaded();
        expect(service.list()[0]?.name).toBe("星璃");

        // 写下了、回执丢了、重读也失败：结果是 storage-failed，list 还是旧名字（这时与存储不一致）。
        nextSave = "written-unreadable";
        expect(await service.rename("lyra", "小璃")).toMatchObject({ok: false, code: "storage-failed"});
        expect(value.bots[0]?.name).toBe("小璃");
        expect(service.list()[0]?.name).toBe("星璃");
        // 用户照失败提示再交一次同一个名字：存储里已是它、不再写，list 与推送跟上。
        const revisionBefore = revision;
        expect(await service.rename("lyra", "小璃")).toEqual({ok: true, name: "小璃"});
        expect(revision).toBe(revisionBefore);
        expect(service.list()[0]?.name).toBe("小璃");
        expect(pushed.at(-1)).toBe("小璃");

        // 先绕过服务把存储改成“阿璃”（与 list 不一致）；再改名“小星”时没写下、回执丢了，重读到“阿璃”：失败，但 list 与推送跟上“阿璃”。
        value = {bots: [{...value.bots[0]!, name: "阿璃"}]};
        revision += 1;
        nextSave = "lost";
        expect(await service.rename("lyra", "小星")).toMatchObject({ok: false, code: "storage-failed"});
        expect(service.list()[0]?.name).toBe("阿璃");
        expect(pushed.at(-1)).toBe("阿璃");
        await service.stop();
    });

    test("失败与恢复：后台任务在记下记录之前出错时，改名得 storage-failed、头像写入得 500 write-failed，不说没有这个 bot", async () => {
        const store = {read: async (): Promise<ReadBots> => {
            throw new Error("磁盘坏了");
        }} as unknown as BotStore;
        const presets = new PresetTable({report: () => undefined, locate: async () => null});
        const main = {state: () => ({state: "none"}), ensure: async () => ({ok: true, sessionId: "bot-lyra"})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const reported: string[] = [];
        const service = new BotService({store, root: join(tmp, "start-failed"), presets, main, unread, chats: NO_CHATS, pinned: pinsOn(), agent: NO_SESSIONS, avatarWrites: new AvatarWrites(), inform: () => undefined, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: (code) => reported.push(code)});
        service.start();
        await service.loaded();
        expect(reported).toEqual(["start-failed"]);
        expect(service.list()).toEqual([]);
        expect(await service.rename("lyra", "小璃")).toMatchObject({ok: false, code: "storage-failed"});
        expect(await service.remove("lyra")).toMatchObject({ok: false, code: "storage-failed"});

        const app = createAvatarRoutes({root: join(tmp, "start-failed"), known: (id) => service.has(id), unreadable: () => service.unreadable(), loaded: () => service.loaded(), signal: new AbortController().signal, writes: new AvatarWrites(), written: (id) => service.avatarWritten(id), presetAvatar: () => null, report: () => undefined});
        const removed = await app.request("/avatar/lyra", {method: "DELETE"});
        expect([removed.status, ((await removed.json()) as {error: {code: string}}).error.code]).toEqual([500, "write-failed"]);
        await service.stop();
    });
});

describe("bots:// 的根跟着记录变（memory.md 输出 1）", () => {
    /** 照合同写的记录存储：`read` 等测试放行；建与改名写进内存。 */
    function gatedStore(first: ReadBots) {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        let saved: BotRecord[] = first.ok ? [...first.bots] : [];
        const store = {
            read: async (): Promise<ReadBots> => {
                await gate;
                return first.ok ? {ok: true, bots: saved} : first;
            },
            add: async (bot: BotRecord): Promise<ReadBots> => {
                saved = [...saved, bot];
                return {ok: true, bots: saved};
            },
            rename: async (botId: string, name: string): Promise<StoredChange> => {
                const current = saved.find((bot) => bot.id === botId);
                if (current === undefined) return {ok: false, code: "unknown-bot"};
                if (current.name === name) return {ok: true, changed: false};
                saved = saved.map((bot) => (bot.id === botId ? {...bot, name} : bot));
                return {ok: true, changed: true};
            },
        } as unknown as BotStore;
        return {store, release};
    }

    function service(store: BotStore, root: string, presets = new PresetTable({report: () => undefined, locate: async () => null})): BotService {
        const main = {state: () => ({state: "none"}), ensure: async (bot: BotRecord) => ({ok: true, sessionId: `bot-${bot.id}`})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        return new BotService({store, root, presets, main, unread, chats: NO_CHATS, pinned: pinsOn(), agent: NO_SESSIONS, avatarWrites: new AvatarWrites(), inform: () => undefined, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
    }

    test("先订阅、再放行后台读记录：读到时推一次；改名推一次，改成同一个名字不推；头像变化与 changed() 不推；退订之后不再推", async () => {
        const root = join(tmp, "records-changed");
        await mkdir(join(root, "lyra"), {recursive: true});
        const {store, release} = gatedStore({ok: true, bots: [{id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 1}]});
        const bots = service(store, root);
        let pushed = 0;
        const stop = bots.onRecordsChanged(() => {
            pushed += 1;
        });
        bots.start();
        for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(pushed).toBe(0);
        release();
        await bots.loaded();
        expect(pushed).toBe(1);
        expect(bots.list().map((bot) => bot.name)).toEqual(["星璃"]);

        expect(await bots.rename("lyra", "小璃")).toEqual({ok: true, name: "小璃"});
        expect(pushed).toBe(2);
        expect(await bots.rename("lyra", "小璃")).toEqual({ok: true, name: "小璃"});
        // 头像与未读、主对话状态的变化走 onChanged，不推根。
        await writeFile(join(root, "lyra", "avatar-user.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]));
        await bots.avatarWritten("lyra");
        bots.changed();
        expect(pushed).toBe(2);
        stop();
        expect(await bots.rename("lyra", "星璃")).toEqual({ok: true, name: "星璃"});
        expect(pushed).toBe(2);
        await bots.stop();
    });

    test("记录读不懂：照样推一次（订阅者重列，看到的是空的）", async () => {
        const root = join(tmp, "records-unreadable");
        await mkdir(root, {recursive: true});
        const {store, release} = gatedStore({ok: false, unreadable: true, detail: "版本不认识"});
        const bots = service(store, root);
        let pushed = 0;
        bots.onRecordsChanged(() => {
            pushed += 1;
        });
        bots.start();
        release();
        await bots.loaded();
        expect(pushed).toBe(1);
        expect(bots.list()).toEqual([]);
        await bots.stop();
    });
});

describe("Profile 目录变化时重判（main-conversation.md 输出 10）", () => {
    test("订阅在交出列表之前；目录每变一次对每个 bot 排一次重判（recheck，重判哪些状态由主对话定），BotsStopping 不写诊断、别的错写诊断；stop 先退订", async () => {
        const root = join(tmp, "catalog-recheck");
        await mkdir(join(root, "lyra"), {recursive: true});
        await mkdir(join(root, "nova"), {recursive: true});
        const records: BotRecord[] = [
            {id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 1},
            {id: "nova", name: "诺瓦", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 2},
        ];
        const store = {read: async (): Promise<ReadBots> => ({ok: true, bots: records})} as unknown as BotStore;
        const order: string[] = [];
        let failNova: "stopping" | "error" | null = null;
        const main = {
            state: () => ({state: "none"}),
            ensure: async (bot: BotRecord, options?: {readonly create: boolean}) => {
                order.push(`ensure:${bot.id}:${String(options?.create)}`);
                if (bot.id === "nova" && failNova === "stopping") throw new BotsStopping();
                if (bot.id === "nova" && failNova === "error") throw new Error("坏了");
                return {ok: true, sessionId: `bot-${bot.id}`};
            },
            recheck: async (bot: BotRecord) => {
                order.push(`recheck:${bot.id}`);
                if (bot.id === "nova" && failNova === "stopping") throw new BotsStopping();
                if (bot.id === "nova" && failNova === "error") throw new Error("坏了");
                return {ok: true, sessionId: `bot-${bot.id}`};
            },
        } as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const listeners = new Set<() => void>();
        const reported: string[] = [];
        const service = new BotService({
            store,
            root,
            presets: new PresetTable({report: () => undefined, locate: async () => null}),
            main,
            unread,
            chats: NO_CHATS,
            pinned: pinsOn(),
            agent: NO_SESSIONS,
            avatarWrites: new AvatarWrites(),
            inform: () => undefined,
            onProfilesChanged: (listener) => {
                order.push("subscribe");
                listeners.add(listener);
                return () => {
                    order.push("unsubscribe");
                    listeners.delete(listener);
                };
            },
            clock: {now: () => 7, schedule: () => () => undefined},
            signal: new AbortController().signal,
            report: (code) => reported.push(code),
        });
        void service.loaded().then(() => order.push("loaded"));
        service.start();
        await waitUntil("后台任务对两个 bot 各判一次", () => order.includes("ensure:nova:false"));
        expect(order.indexOf("subscribe")).toBeGreaterThanOrEqual(0);
        expect(order.indexOf("subscribe")).toBeLessThan(order.indexOf("loaded"));

        order.length = 0;
        for (const listener of listeners) listener();
        await waitUntil("目录变化后重判两个 bot", () => order.length === 2);
        expect(order).toEqual(["recheck:lyra", "recheck:nova"]);

        failNova = "stopping";
        order.length = 0;
        for (const listener of listeners) listener();
        await waitUntil("重判两个 bot", () => order.length === 2);
        failNova = "error";
        order.length = 0;
        for (const listener of listeners) listener();
        await waitUntil("重判失败写诊断", () => reported.includes("profile-recheck-failed"));
        expect(reported).toEqual(["profile-recheck-failed"]);

        order.length = 0;
        await service.stop();
        expect(order).toEqual(["unsubscribe"]);
        expect(listeners.size).toBe(0);
    });
});

/**
 * 照存储合同写的内存记录（`update` 用共用的 `updateRecord`），接真实的 `BotStore`：真实存储造不出“读在途时别人写下了”这类先后。
 * `staleRead(skip)`：跳过 `skip` 次读之后的那一次读先取下此刻的值，等放行再交回（交回时已经旧了）。
 */
function memoryRecords(initial: readonly BotRecord[]) {
    type Value = {bots: BotRecord[]};
    let value: Value = {bots: [...initial]};
    let revision = 1;
    let stale: {skip: number; readonly taken: () => void; readonly gate: Promise<void>} | null = null;
    let failSaves = 0;
    const handle = {
        read: async (): Promise<RecordSnapshot<Value>> => {
            const snapshot: RecordSnapshot<Value> = {status: "ok", value: structuredClone(value), revision: String(revision)};
            const gated = stale !== null && stale.skip === 0 ? stale : null;
            if (stale !== null) {
                if (stale.skip === 0) stale = null;
                else stale.skip -= 1;
            }
            if (gated !== null) {
                gated.taken();
                await gated.gate;
            }
            return snapshot;
        },
        save: async (next: Value, options: {readonly expect: string | null}): Promise<WriteResult> => {
            if (failSaves > 0) {
                failSaves -= 1;
                return {ok: false, code: "io-error", detail: "写不进"};
            }
            if (options.expect !== String(revision)) return {ok: false, code: "conflict", detail: "别人先写了"};
            value = structuredClone(next);
            revision += 1;
            return {ok: true, revision: String(revision)};
        },
    };
    const record = {...handle, update: (change: (current: Value | null) => Value) => updateRecord(handle, change)} as unknown as RecordHandle<Value>;
    return {
        record,
        saved: (): readonly BotRecord[] => value.bots,
        /** 接下来的 `count` 次保存照存储合同失败（`io-error`），值不变。 */
        failSaves(count: number): void {
            failSaves = count;
        },
        /** 交回：读取开始（值已取下）时 resolve 的 Promise 与放行函数。 */
        staleRead(skip: number): {readonly taken: Promise<void>; readonly release: () => void} {
            let release!: () => void;
            let taken!: () => void;
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            const started = new Promise<void>((resolve) => {
                taken = resolve;
            });
            stale = {skip, taken, gate};
            return {taken: started, release};
        },
    };
}

async function openStore(record: RecordHandle<unknown>): Promise<BotStore> {
    const store = await BotStore.open({open: async () => ({ok: true, handle: record})} as unknown as StorageService);
    if (!(store instanceof BotStore)) throw new Error(store.detail);
    return store;
}

const LYRA: BotRecord = {id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: "nbook.bots.companion", createdAt: 1};

describe("新建 bot（bots.md 输出 20–22、25）", () => {
    /** 真实文件的预设：每个 id 一份同样的声明，经入口同一个查找核对。 */
    async function presetTable(name: string, ids: readonly string[]): Promise<PresetTable> {
        const directory = join(tmp, `${name}-presets`);
        await mkdir(directory, {recursive: true});
        await writeFile(join(directory, "persona.md"), "人设");
        await copyFile(join(locateBuiltinBots()!, "lyra", "avatar.webp"), join(directory, "avatar.webp"));
        const table = new PresetTable({report: () => undefined, locate: async (_plugin, path, kind) => {
            const found = await entryInside(directory, path.split("/"), kind);
            return typeof found === "object" && "path" in found ? found.path : null;
        }});
        const declaration: BotPresetDeclaration = {name: "诺瓦", avatar: "avatar.webp", profile: "nbook.bots.companion", persona: "persona.md"};
        for (const id of ids) table.receiver.published!({id, plugin: "test.presets", declaration} as unknown as ContributionHandle<BotPresetDeclaration>, undefined);
        await Promise.all(ids.map((id) => table.settled(id)));
        return table;
    }

    function service(options: {readonly store: BotStore; readonly root: string; readonly presets: PresetTable; readonly header?: AgentService["header"]; readonly signal?: AbortSignal; readonly reported?: string[]; readonly messages?: string[]}): BotService {
        const main = {state: () => ({state: "none"}), ensure: async (bot: BotRecord) => ({ok: true, sessionId: `bot-${bot.id}`})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        return new BotService({
            store: options.store,
            root: options.root,
            presets: options.presets,
            main,
            unread,
            chats: NO_CHATS,
            pinned: pinsOn(),
            agent: {...NO_SESSIONS, header: options.header ?? NO_SESSIONS.header},
            avatarWrites: new AvatarWrites(),
            inform: () => undefined,
            onProfilesChanged: () => () => undefined,
            clock: {now: () => 7, schedule: () => () => undefined},
            signal: options.signal ?? new AbortController().signal,
            report: (code, message) => {
                options.reported?.push(code);
                options.messages?.push(message);
            },
        });
    }

    test("输出 22：基名取预设 id 最后一段、只留小写字母数字与 -；记录里的、目录里同名的项（含文件）、墓碑名、会话头读得到或得 log-corrupt、needs-migration、session-incomplete 的都跳过", async () => {
        const root = join(tmp, "allocate");
        await mkdir(join(root, "nova"), {recursive: true});
        await writeFile(join(root, "nova-2"), "不是目录也算");
        await writeFile(join(root, ".removed-nova-3"), "");
        const taken: Readonly<Record<string, string>> = {"bot-nova-4": "log-corrupt", "bot-nova-5": "needs-migration", "bot-nova-6": "session-incomplete"};
        const asked: string[] = [];
        const header: AgentService["header"] = async (sessionId) => {
            asked.push(sessionId);
            if (sessionId === "bot-nova-7") return {ok: true, value: {} as never};
            const code = taken[sessionId];
            return {ok: false, code: (code ?? "session-not-found") as "session-not-found"};
        };
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("allocate", ["test.presets.Nova_星", "test.presets.星"]), header});
        bots.start();
        await bots.loaded();
        expect(await bots.create("test.presets.Nova_星", "诺瓦")).toEqual({ok: true, botId: "ova"});
        // 同一个基名再建：前一个刚建出的在记录与目录里。
        expect(await bots.create("test.presets.Nova_星", "诺瓦")).toEqual({ok: true, botId: "ova-2"});
        expect(await bots.create("test.presets.星", "无名")).toEqual({ok: true, botId: "bot"});
        // 只问记录与目录都没占的。
        expect(asked).toEqual(["bot-ova", "bot-ova-2", "bot-bot"]);

        // 换成 nova 的基名：记录没有，目录项、墓碑、三种读得到日志的码与读得到的会话头都跳过。
        const novaPresets = await presetTable("allocate-nova", ["test.presets.nova"]);
        const novaBots = service({store: await openStore(memoryRecords([LYRA]).record), root, presets: novaPresets, header});
        novaBots.start();
        await novaBots.loaded();
        asked.length = 0;
        expect(await novaBots.create("test.presets.nova", "诺瓦")).toEqual({ok: true, botId: "nova-8"});
        expect(asked).toEqual(["bot-nova-4", "bot-nova-5", "bot-nova-6", "bot-nova-7", "bot-nova-8"]);
        await bots.stop();
        await novaBots.stop();
    });

    test("输出 22、25：会话头得别的码时 create 得 create-failed（详情带码）、不往下试，写入链不卡：随后的 create 照常交回；拼出的 id 超出规则时同样 create-failed", async () => {
        const root = join(tmp, "allocate-failed");
        await mkdir(root, {recursive: true});
        let broken = true;
        const asked: string[] = [];
        const header: AgentService["header"] = async (sessionId) => {
            asked.push(sessionId);
            return {ok: false, code: broken ? "log-broken" : "session-not-found"};
        };
        const longId = `test.presets.${"a".repeat(40)}`;
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("allocate-failed", ["test.presets.nova", longId]), header});
        bots.start();
        await bots.loaded();
        const failing = bots.create("test.presets.nova", "诺瓦");
        const next = bots.create("test.presets.nova", "诺瓦");
        const failed = await failing;
        expect(failed).toMatchObject({ok: false, code: "create-failed"});
        expect((failed as {detail: string}).detail).toContain("log-broken");
        // 第二个排在它后面，照样做完（这时会话头仍是 log-broken，同样失败而不是挂住）；两次都只问了第一个 id。
        expect(await next).toMatchObject({ok: false, code: "create-failed"});
        expect(asked).toEqual(["bot-nova", "bot-nova"]);
        // 排在失败的新建后面的置顶照常交回。
        expect(await bots.setPinned("lyra", true)).toEqual({ok: true, pinnedAt: 7});
        broken = false;
        expect(await bots.create("test.presets.nova", "诺瓦")).toEqual({ok: true, botId: "nova"});
        expect(records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova"]);

        // 基名截到 36 个字符，试到 `-999` 还占着时下一个是 41 个字符：不合规则，create-failed。
        const alwaysTaken: AgentService["header"] = async () => ({ok: false, code: "log-corrupt"});
        const crowded = service({store: await openStore(memoryRecords([LYRA]).record), root, presets: await presetTable("allocate-long", [longId]), header: alwaysTaken});
        crowded.start();
        await crowded.loaded();
        const overflow = await crowded.create(longId, "长名");
        expect(overflow).toMatchObject({ok: false, code: "create-failed"});
        expect((overflow as {detail: string}).detail).toContain(`${"a".repeat(36)}-1000`);
        await bots.stop();
        await crowded.stop();
    });

    test("输出 21、25：两个并发的 create 得不同的 id，按到达的先后排；交回时 list 的末尾已有它、推送已出；记录里的名字去掉首尾空白，preset 与 profile 取预设", async () => {
        const root = join(tmp, "create-concurrent");
        await mkdir(root, {recursive: true});
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("create-concurrent", ["test.presets.nova"])});
        bots.start();
        await bots.loaded();
        const pushed: string[][] = [];
        bots.onChanged(() => pushed.push(bots.list().map((bot) => bot.id)));
        const settled: string[][] = [];
        const first = bots.create("test.presets.nova", " 诺瓦 ").then((result) => {
            settled.push(pushed.at(-1) ?? []);
            return result;
        });
        const second = bots.create("test.presets.nova", "小诺").then((result) => {
            settled.push(pushed.at(-1) ?? []);
            return result;
        });
        expect([await first, await second]).toEqual([{ok: true, botId: "nova"}, {ok: true, botId: "nova-2"}]);
        expect(settled).toEqual([["lyra", "nova"], ["lyra", "nova", "nova-2"]]);
        expect(bots.list().map((bot) => [bot.id, bot.name])).toEqual([["lyra", "星璃"], ["nova", "诺瓦"], ["nova-2", "小诺"]]);
        expect(bots.list()[1]?.avatar.version).toEqual(expect.any(String));
        expect(records.saved().slice(1)).toEqual([
            {id: "nova", name: "诺瓦", preset: "test.presets.nova", profile: "nbook.bots.companion", createdAt: 7},
            {id: "nova-2", name: "小诺", preset: "test.presets.nova", profile: "nbook.bots.companion", createdAt: 7},
        ]);
        expect((await readdir(join(root, "nova"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        await bots.stop();
    });

    test("输出 25：写下记录、读回之前完成的改名不被盖掉：读回的是改名之前的记录，list 与最后推出的仍是新名字", async () => {
        const root = join(tmp, "create-rename");
        await mkdir(join(root, "lyra"), {recursive: true});
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("create-rename", ["test.presets.nova"])});
        bots.start();
        await bots.loaded();
        const pushed: string[] = [];
        bots.onChanged(() => pushed.push(bots.list().map((bot) => bot.name).join(",")));
        // 建的那次读回（`BotStore.add` 里条件保存的读之后的第二次读）在记录写下之后取值、等放行；这期间改名写下并交回。
        const read = records.staleRead(1);
        const creating = bots.create("test.presets.nova", "诺瓦");
        await read.taken;
        expect(await bots.rename("lyra", "小璃")).toEqual({ok: true, name: "小璃"});
        read.release();
        expect(await creating).toEqual({ok: true, botId: "nova"});
        expect(bots.list().map((bot) => bot.name)).toEqual(["小璃", "诺瓦"]);
        expect(pushed.at(-1)).toBe("小璃,诺瓦");
        expect(records.saved().map((bot) => bot.name)).toEqual(["小璃", "诺瓦"]);
        await bots.stop();
    });

    test("输出 21：名字不合规则得 invalid-name、预设不可用得 unknown-preset、记录读不懂得 storage-failed，都不建目录、不写记录", async () => {
        const root = join(tmp, "create-invalid");
        await mkdir(root, {recursive: true});
        const presets = await presetTable("create-invalid", ["test.presets.nova"]);
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets});
        bots.start();
        await bots.loaded();
        expect(await bots.create("test.presets.nova", "  ")).toMatchObject({ok: false, code: "invalid-name", problem: "empty"});
        expect(await bots.create("test.presets.nova", "字".repeat(41))).toMatchObject({ok: false, code: "invalid-name", problem: "too-long"});
        expect(await bots.create("test.presets.gone", "诺瓦")).toEqual({ok: false, code: "unknown-preset"});
        expect(records.saved()).toEqual([LYRA]);
        expect(await readdir(root)).toEqual([]);

        const unreadable = {read: async (): Promise<ReadBots> => ({ok: false, unreadable: true, detail: "unsupported-version: 版本不认识"})} as unknown as BotStore;
        const broken = service({store: unreadable, root, presets});
        broken.start();
        await broken.loaded();
        expect(await broken.create("test.presets.nova", "诺瓦")).toEqual({ok: false, code: "storage-failed", detail: "unsupported-version: 版本不认识"});
        expect(await readdir(root)).toEqual([]);
        await bots.stop();
        await broken.stop();
    });

    test("输出 7、21：插件存储写不了、记录没写下时得 storage-failed，list() 不变、不推；目录带着创建凭据留在磁盘，下次启动补写记录，这个 bot 排在 list 末尾", async () => {
        const root = join(tmp, "create-storage-failed");
        await mkdir(root, {recursive: true});
        const records = memoryRecords([LYRA, {...LYRA, id: "vega", name: "织女", createdAt: 2}]);
        const presets = await presetTable("create-storage-failed", ["test.presets.nova"]);
        const bots = service({store: await openStore(records.record), root, presets});
        bots.start();
        await bots.loaded();
        let pushes = 0;
        bots.onChanged(() => {
            pushes += 1;
        });
        records.failSaves(1);
        expect(await bots.create("test.presets.nova", "诺瓦")).toMatchObject({ok: false, code: "storage-failed"});
        expect(bots.list().map((bot) => bot.id)).toEqual(["lyra", "vega"]);
        expect(pushes).toBe(0);
        expect(records.saved().map((bot) => bot.id)).toEqual(["lyra", "vega"]);
        expect((await readdir(join(root, "nova"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        await bots.stop();

        // 记录里按 id 排时 nova 在 lyra 与 vega 之间；补写的在末尾。
        const again = service({store: await openStore(records.record), root, presets});
        again.start();
        await again.loaded();
        expect(again.list().map((bot) => [bot.id, bot.name])).toEqual([["lyra", "星璃"], ["vega", "织女"], ["nova", "诺瓦"]]);
        await again.stop();
    });

    test("输出 21、失败表：复制预设的文件出错时得 create-failed，详情不带服务端路径，完整路径写进 bots.create-failed；不留目录、不写记录、list() 不变", async () => {
        const root = join(tmp, "create-copy-failed");
        await mkdir(root, {recursive: true});
        const presets = await presetTable("create-copy-failed", ["test.presets.nova"]);
        // 发布时核对过，之后文件没了：复制时出错。
        const persona = join(tmp, "create-copy-failed-presets", "persona.md");
        await rm(persona);
        const records = memoryRecords([LYRA]);
        const reported: string[] = [];
        const messages: string[] = [];
        const bots = service({store: await openStore(records.record), root, presets, reported, messages});
        bots.start();
        await bots.loaded();
        const failed = await bots.create("test.presets.nova", "诺瓦");
        expect(failed).toMatchObject({ok: false, code: "create-failed"});
        expect((failed as {detail: string}).detail).toContain("ENOENT");
        expect((failed as {detail: string}).detail).not.toContain(tmp);
        expect(reported).toEqual(["create-failed"]);
        expect(messages[0]).toContain(persona);
        expect(await readdir(root)).toEqual([]);
        expect(records.saved()).toEqual([LYRA]);
        expect(bots.list().map((bot) => bot.id)).toEqual(["lyra"]);
        await bots.stop();
    });

    test.skipIf(process.getuid?.() === 0)("输出 22：bot 目录的容器读不了时得 create-failed（详情不带服务端路径），不建目录、不写记录；读得了之后照常建", async () => {
        const root = join(tmp, "create-container-sealed");
        await mkdir(root, {recursive: true});
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("create-container-sealed", ["test.presets.nova"])});
        bots.start();
        await bots.loaded();
        await chmod(root, 0o000);
        let failed;
        try {
            failed = await bots.create("test.presets.nova", "诺瓦");
        } finally {
            await chmod(root, 0o755);
        }
        expect(failed).toMatchObject({ok: false, code: "create-failed"});
        expect((failed as {detail: string}).detail).toContain("EACCES");
        expect((failed as {detail: string}).detail).not.toContain(tmp);
        expect(await readdir(root)).toEqual([]);
        expect(records.saved()).toEqual([LYRA]);
        expect(await bots.create("test.presets.nova", "诺瓦")).toEqual({ok: true, botId: "nova"});
        await bots.stop();
    });

    /**
     * 记录里已有 `nova`、目录被删掉了：等读完记录的 create 认得这个 id，分到 `nova-2`；不等的看不到它（目录里也没有），会分到 `nova`。
     * 只靠“这几轮里还没交回”判不出：不等的 create 也要读目录、读会话头，几轮之内多半还没到写盘那一步。
     */
    test("输出 25：后台任务读完记录之前到的 create 等它：读完之前不交回、不建目录；读完之后按读到的记录分 id，建在末尾", async () => {
        const root = join(tmp, "create-before-loaded");
        await mkdir(root, {recursive: true});
        const records = memoryRecords([LYRA, {id: "nova", name: "诺瓦", preset: "test.presets.nova", profile: "nbook.bots.companion", createdAt: 2}]);
        const read = records.staleRead(0);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("create-before-loaded", ["test.presets.nova"])});
        bots.start();
        await read.taken;
        let settled = false;
        const creating = bots.create("test.presets.nova", "诺瓦").finally(() => {
            settled = true;
        });
        for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(settled).toBe(false);
        expect(await readdir(root)).toEqual([]);
        read.release();
        expect(await creating).toEqual({ok: true, botId: "nova-2"});
        expect(bots.list().map((bot) => bot.id)).toEqual(["lyra", "nova", "nova-2"]);
        await bots.stop();
    });

    test("时序与寿命：停止信号到后排着的 create 得 unavailable；在途的在试下一个 id 之前看到信号、或停止之后读会话头失败，也得 unavailable、不建；idleWrites 等在途的做完", async () => {
        const root = join(tmp, "create-stop");
        await mkdir(root, {recursive: true});
        const controller = new AbortController();
        let answer!: () => void;
        const asked: string[] = [];
        const header: AgentService["header"] = async (sessionId) => {
            asked.push(sessionId);
            await new Promise<void>((resolve) => {
                answer = resolve;
            });
            return {ok: false, code: "log-corrupt"};
        };
        const records = memoryRecords([LYRA]);
        const bots = service({store: await openStore(records.record), root, presets: await presetTable("create-stop", ["test.presets.nova"]), header, signal: controller.signal});
        bots.start();
        await bots.loaded();
        const inflight = bots.create("test.presets.nova", "诺瓦");
        const queued = bots.create("test.presets.nova", "小诺");
        await waitUntil("在途的在问会话头", () => asked.length === 1);
        controller.abort();
        let idle = false;
        void bots.idleWrites().then(() => {
            idle = true;
        });
        for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(idle).toBe(false);
        answer();
        expect(await inflight).toEqual({ok: false, code: "unavailable"});
        expect(await queued).toEqual({ok: false, code: "unavailable"});
        await waitUntil("写入链空了", () => idle);
        // 第一个 id 占着（log-corrupt），看到信号就不试第二个。
        expect(asked).toEqual(["bot-nova"]);
        expect(records.saved()).toEqual([LYRA]);
        expect(await readdir(root)).toEqual([]);
        expect(await bots.create("test.presets.nova", "诺瓦")).toEqual({ok: false, code: "unavailable"});
        await bots.stop();

        // 停止之后读会话头得别的码（停止时一同关掉的存储读失败）：同样是放手、得 unavailable，不是 create-failed。
        const stopping = new AbortController();
        let answerStopped!: () => void;
        const askedStopped: string[] = [];
        const stoppedHeader: AgentService["header"] = async (sessionId) => {
            askedStopped.push(sessionId);
            await new Promise<void>((resolve) => {
                answerStopped = resolve;
            });
            return {ok: false, code: "storage-failed"};
        };
        const halted = service({store: await openStore(memoryRecords([LYRA]).record), root, presets: await presetTable("create-stop-header", ["test.presets.nova"]), header: stoppedHeader, signal: stopping.signal});
        halted.start();
        await halted.loaded();
        const halting = halted.create("test.presets.nova", "诺瓦");
        await waitUntil("在问会话头", () => askedStopped.length === 1);
        stopping.abort();
        answerStopped();
        expect(await halting).toEqual({ok: false, code: "unavailable"});
        expect(await readdir(root)).toEqual([]);
        await halted.stop();
    });

    test("时序与寿命：后台任务没开始过（没收到缺省预设）时停止，排着的 create 不等读记录、得 unavailable，idleWrites 不挂住", async () => {
        const root = join(tmp, "create-never-started");
        const controller = new AbortController();
        const bots = service({store: await openStore(memoryRecords([LYRA]).record), root, presets: await presetTable("create-never-started", ["test.presets.nova"]), signal: controller.signal});
        const queued = bots.create("test.presets.nova", "诺瓦");
        controller.abort();
        expect(await queued).toEqual({ok: false, code: "unavailable"});
        await bots.idleWrites();
        await bots.stop();
    });
});

describe("删除 bot（bots.md 输出 23、25 与“时序与寿命”）", () => {
    const NOVA: BotRecord = {id: "nova", name: "诺瓦", preset: "test.presets.nova", profile: "nbook.bots.companion", createdAt: 2};
    const VEGA: BotRecord = {...NOVA, id: "vega", name: "织女"};
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const NO_DRAIN = {registerEventStream: () => undefined};
    const ABORTED = {ok: true, value: {aborted: true}, seq: 1, replayed: false} as const;
    type AbortAnswer = {readonly ok: boolean; readonly code?: string; readonly value?: {readonly aborted: boolean}} | Error;

    /** 让排在链上的几步走完（替身的调用都是立即完成的 Promise）。 */
    async function settle(): Promise<void> {
        for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setImmediate(resolve));
    }

    /**
     * 三个 bot 的真实目录与内存记录：lyra、nova 有创建凭据，vega 没有（凭据之前建的目录）。`agent` 照门面合同：`running()` 交回
     * `running.current`，`session(id, view).snapshot()` 里在跑的是 `run.current`（缺省 `run-1`），`abort()` 记进 `aborts`（是不是用户的
     * 身份、缓冲区清不清、停哪一轮）再交回 `abort()` 的结果，`waitRun()` 记进 `waits` 再等 `waitRun()`（缺省立即完成）。主对话与未读
     * 只记调用的先后（真实的放掉持有由 main.test.ts 与 bots.test.ts 测）。`service()` 每次在同一份记录与目录上开一个新服务（重启），
     * 等后台任务读完记录再交回；`{loaded: false}` 时开始后台任务就交回。
     */
    async function bed(name: string, options: {readonly running?: readonly string[]; readonly abort?: () => Promise<AbortAnswer>; readonly waitRun?: () => Promise<void>; readonly retire?: () => Promise<void>; readonly retired?: () => boolean; readonly signal?: AbortSignal} = {}) {
        const root = join(tmp, name);
        for (const id of ["lyra", "nova", "vega"]) {
            await mkdir(join(root, id, "memory"), {recursive: true});
            await writeFile(join(root, id, "persona.md"), "人设");
        }
        for (const id of ["lyra", "nova"]) await writeFile(join(root, id, ".created.json"), "{}");
        const records = memoryRecords([LYRA, NOVA, VEGA]);
        const pinRecord = memoryRecord<PinnedValue>({status: "missing"});
        const order: string[] = [];
        const aborts: string[] = [];
        const waits: string[] = [];
        const running = {current: options.running ?? []};
        const run = {current: "run-1"};
        const agent = {
            ...NO_SESSIONS,
            retire: async (id: string) => {
                order.push(`agent-retire:${id}`);
                return options.retired?.() === false ? {ok: false, code: "log-broken"} : {ok: true};
            },
            stopDescendants: async () => ({ok: true, stopped: [], left: []}),
            running: () => running.current,
            session: (id: string, view?: {readonly asUser?: boolean}) => ({
                snapshot: async () => ({status: {state: "running", runId: run.current}}),
                waitRun: async (runId: string) => {
                    waits.push(runId);
                    await options.waitRun?.();
                },
                abort: async (args: {readonly commandId: string; readonly keepQueue?: boolean; readonly runId?: string}) => {
                    aborts.push(`${id}:${view?.asUser === true ? "user" : "host"}:${args.keepQueue === true ? "keep" : "clear"}:${String(args.runId)}`);
                    const answer = options.abort === undefined ? ABORTED : await options.abort();
                    if (answer instanceof Error) throw answer;
                    return answer;
                },
            }),
        } as unknown as typeof NO_SESSIONS;
        const main = {
            state: () => ({state: "none"}),
            ensure: async (bot: BotRecord) => ({ok: true, sessionId: `bot-${bot.id}`}),
            retire: async (bot: BotRecord) => {
                order.push(`retire:${bot.id}`);
                await options.retire?.();
                return options.retired?.() ?? true;
            },
        } as unknown as MainConversations;
        const unread = {
            item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null}),
            untrack: (id: string) => order.push(`untrack:${id}`),
            forget: (id: string) => order.push(`forget:${id}`),
        } as unknown as UnreadTracker;
        const writes = new AvatarWrites();
        const reported: string[] = [];
        const reportedData: unknown[] = [];
        const informed: string[] = [];
        const signal = options.signal ?? new AbortController().signal;
        const service = async (wait: {readonly loaded?: boolean} = {}): Promise<BotService> => {
            const bots = new BotService({
                store: await openStore(records.record),
                root,
                presets: new PresetTable({report: () => undefined, locate: async () => null}),
                main,
                unread,
            chats: NO_CHATS,
                pinned: pinsOn(pinRecord),
                agent,
                avatarWrites: writes,
                onProfilesChanged: () => () => undefined,
                clock: {now: () => 7, schedule: () => () => undefined},
                signal,
                report: (code, _message, data) => {
                    reported.push(code);
                    reportedData.push(data);
                },
                inform: (code) => informed.push(code),
            });
            bots.start();
            if (wait.loaded !== false) await bots.loaded();
            return bots;
        };
        const routes = (bots: BotService) => createAvatarRoutes({root, known: (id) => bots.has(id), unreadable: () => bots.unreadable(), loaded: () => bots.loaded(), signal, writes, written: (id) => bots.avatarWritten(id), presetAvatar: () => null, report: () => undefined});
        return {root, records, pinRecord, order, aborts, waits, running, run, writes, reported, reportedData, informed, service, routes};
    }

    const ids = (bots: BotService): string[] => bots.list().map((bot) => bot.id);
    const listing = async (directory: string): Promise<string[]> => (await readdir(directory)).sort();

    /** 头像的上传请求体：开头一段立即给，其余等 `open()`；`waiting` 在路由占了位、读请求体时变真，`done` 在整个请求体交出之后变真。 */
    async function gatedUpload(): Promise<{readonly init: RequestInit; readonly open: () => void; readonly waiting: () => boolean; readonly done: () => boolean}> {
        const form = new FormData();
        form.set("file", new File([PNG], "avatar.png", {type: "image/png"}));
        const encoded = new Response(form);
        const type = encoded.headers.get("content-type")!;
        const all = new Uint8Array(await encoded.arrayBuffer());
        let open!: () => void;
        const gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        let waiting = false;
        let done = false;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(all.subarray(0, 16));
            },
            async pull(controller) {
                waiting = true;
                await gate;
                controller.enqueue(all.subarray(16));
                controller.close();
                done = true;
            },
        });
        return {init: {method: "PUT", body, headers: {"content-type": type}, duplex: "half"} as RequestInit, open, waiting: () => waiting, done: () => done};
    }

    test("输出 23 第 1–3 步：停不下（失败码、抛错）得 remove-failed{abort}；bot 原样：list、记录、目录都不变，能 ensureMain，没放掉主对话；写入链不卡", async () => {
        let answer: AbortAnswer = {ok: false, code: "not-allowed"};
        let endsItself = false;
        let nextRun: string | null = null;
        const t = await bed("remove-before-commit", {running: ["bot-nova"], abort: async () => {
            // 这一轮在读快照之后自己收口了：停的时候已经不在跑。
            if (endsItself) t.running.current = [];
            // 这一轮收口了、别处随即又开了一轮。
            if (nextRun !== null) t.run.current = nextRun;
            return answer;
        }});
        const bots = await t.service();
        expect(await bots.remove("nova")).toEqual({ok: false, code: "remove-failed", step: "abort", detail: "not-allowed"});
        // 以用户的身份停，缓冲区一并清掉。
        expect(t.aborts).toEqual(["bot-nova:user:clear:run-1"]);
        answer = new Error("会话表坏了");
        expect(await bots.remove("nova")).toEqual({ok: false, code: "remove-failed", step: "abort", detail: "会话表坏了"});
        // 没停下（aborted: false）而会话还在跑、快照里已是别的一轮：在停的时候又开了一轮，算停不下，不等那一轮。
        answer = {ok: true, value: {aborted: false}, seq: 1, replayed: false} as AbortAnswer;
        nextRun = "run-2";
        expect(await bots.remove("nova")).toEqual({ok: false, code: "remove-failed", step: "abort", detail: "主对话在停的时候又开了一轮"});
        expect(t.waits).toEqual([]);
        nextRun = null;
        t.run.current = "run-1";
        t.running.current = [];
        expect(t.reported).toEqual([]);
        expect(ids(bots)).toEqual(["lyra", "nova", "vega"]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova", "vega"]);
        expect(await listing(t.root)).toEqual(["lyra", "nova", "vega"]);
        expect(await listing(join(t.root, "nova"))).toEqual([".created.json", "memory", "persona.md"]);
        expect(await bots.ensureMain("nova")).toEqual({ok: true, sessionId: "bot-nova"});
        expect(t.order).toEqual([]);
        expect(await bots.remove("unknown")).toEqual({ok: false, code: "unknown-bot"});
        // 写入链没卡住：同一个服务接着删得成。这次在跑的一轮在停之前自己收口了（aborted: false、不再在跑），照样算停下了。
        t.running.current = ["bot-nova"];
        endsItself = true;
        expect(await bots.remove("nova")).toEqual({ok: true});
        expect(t.aborts.length).toBe(4);
        await bots.stop();
    });

    // root 写得进只读目录，造不出“写不下”。
    test.skipIf(process.getuid?.() === 0)("输出 23 第 4 步：写不下删除标记（bot 目录只读）得 remove-failed{mark}，只带错误码；bot 原样：list、记录、目录都不变，能 ensureMain，没放掉主对话；目录恢复可写后删得掉", async () => {
        const t = await bed("remove-mark-failed");
        const bots = await t.service();
        const vega = join(t.root, "vega");
        await chmod(vega, 0o555);
        try {
            expect(await bots.remove("vega")).toEqual({ok: false, code: "remove-failed", step: "mark", detail: "删除标记写不下（EACCES）"});
        } finally {
            await chmod(vega, 0o755);
        }
        expect(t.reported).toEqual(["remove-mark-failed"]);
        expect(ids(bots)).toEqual(["lyra", "nova", "vega"]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova", "vega"]);
        expect(await listing(t.root)).toEqual(["lyra", "nova", "vega"]);
        expect(await listing(vega)).toEqual(["memory", "persona.md"]);
        expect(await bots.ensureMain("vega")).toEqual({ok: true, sessionId: "bot-vega"});
        expect(t.order).toEqual([]);
        expect(await bots.remove("vega")).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "nova"]);
        await bots.stop();
    });

    test("输出 23 第 3 步：这一轮正在收口时删除（内核交回 aborted: false、会话还算在跑，快照里仍是这一轮）：等它收口完再判，不再在跑就照常删；收口时又开了下一轮才算停不下", async () => {
        let finish!: () => void;
        const t = await bed("remove-settling", {running: ["bot-nova"], abort: async () => ({ok: true, value: {aborted: false}, seq: 1, replayed: false}), waitRun: () => new Promise((resolve) => {
            finish = () => {
                t.running.current = [];
                resolve();
            };
        })});
        const bots = await t.service();
        let settled = false;
        const removing = bots.remove("nova").finally(() => {
            settled = true;
        });
        await waitUntil("等这一轮收口", () => t.waits.length === 1);
        expect(t.waits).toEqual(["run-1"]);
        await settle();
        expect(settled).toBe(false);
        finish();
        expect(await removing).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "vega"]);

        // 收口批开了下一轮（收口期间受理的话）：等完仍在跑，是别的一轮。
        const next = await bed("remove-settling-next", {running: ["bot-nova"], abort: async () => ({ok: true, value: {aborted: false}, seq: 1, replayed: false})});
        const again = await next.service();
        expect(await again.remove("nova")).toEqual({ok: false, code: "remove-failed", step: "abort", detail: "主对话在停的时候又开了一轮"});
        expect(next.waits).toEqual(["run-1"]);
        expect(ids(again)).toEqual(["lyra", "nova", "vega"]);
        await bots.stop();
        await again.stop();
    });

    test("输出 23 第 5–8 步、25：交回时 list 没有它、推送已出；先放掉主对话再停止数未读；记录删掉；目录改成墓碑，凭据成了删除标记，没有凭据的新建一个；没在跑不取会话视图；之后 unknown-bot，剩一个时 last-bot；重启后不复活", async () => {
        const t = await bed("remove-ok");
        const bots = await t.service();
        const pushed: string[][] = [];
        bots.onChanged(() => pushed.push(ids(bots)));
        expect(await bots.remove("nova").then((result) => [result, pushed.at(-1)])).toEqual([{ok: true}, ["lyra", "vega"]]);
        expect(t.order).toEqual(["retire:nova", "untrack:nova", "forget:nova"]);
        expect(t.aborts).toEqual([]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "vega"]);
        expect(await listing(t.root)).toEqual([".removed-nova", "lyra", "vega"]);
        expect(await listing(join(t.root, ".removed-nova"))).toEqual([".removed.json", "memory", "persona.md"]);
        expect(await bots.remove("vega")).toEqual({ok: true});
        expect(await listing(join(t.root, ".removed-vega"))).toEqual([".removed.json", "memory", "persona.md"]);
        expect(await bots.remove("nova")).toEqual({ok: false, code: "unknown-bot"});
        expect(await bots.remove("lyra")).toEqual({ok: false, code: "last-bot"});
        expect(await bots.ensureMain("nova")).toEqual({ok: false, code: "unknown-bot"});
        expect(await bots.rename("nova", "新")).toEqual({ok: false, code: "unknown-bot"});
        expect(await bots.markSeen("nova", 1)).toMatchObject({ok: false, code: "unknown-bot"});
        expect(t.reported).toEqual([]);
        await bots.stop();
        const again = await t.service();
        expect(ids(again)).toEqual(["lyra"]);
        expect(t.informed).toEqual([]);
        await again.stop();
    });

    test("输出 23 第 8 步：目录改不成墓碑（同名的墓碑已在、不是空的）时照样交回成功、list 没有它、记录删掉，写 bots.remove-failed{tombstone}；目录留着删除标记，重启后不交出它", async () => {
        const t = await bed("remove-tombstone-failed");
        await mkdir(join(t.root, ".removed-nova"));
        await writeFile(join(t.root, ".removed-nova", "persona.md"), "先前的");
        const bots = await t.service();
        expect(await bots.remove("nova")).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "vega"]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "vega"]);
        expect(t.reported).toEqual(["remove-failed"]);
        expect(t.reportedData.at(-1)).toMatchObject({bot: "nova", step: "tombstone"});
        expect(await listing(join(t.root, "nova"))).toEqual([".removed.json", "memory", "persona.md"]);
        await bots.stop();

        const again = await t.service();
        expect(ids(again)).toEqual(["lyra", "vega"]);
        expect(await again.ensureMain("nova")).toEqual({ok: false, code: "unknown-bot"});
        // 启动时的收拾照样改不成墓碑：再写一条，不写 removed-recovered。
        expect(t.reported).toEqual(["remove-failed", "remove-failed"]);
        expect(t.reportedData.at(-1)).toMatchObject({bot: "nova", step: "tombstone"});
        expect(t.informed).toEqual([]);
        await again.stop();
    });

    test("输出 25：后台任务读完记录之前到的 remove 等它：读完之前不交回、不写删除标记；读完之后照常删", async () => {
        const t = await bed("remove-before-loaded");
        const read = t.records.staleRead(0);
        const bots = await t.service({loaded: false});
        await read.taken;
        let settled = false;
        const removing = bots.remove("nova").finally(() => {
            settled = true;
        });
        await settle();
        expect(settled).toBe(false);
        expect(await listing(join(t.root, "nova"))).toEqual([".created.json", "memory", "persona.md"]);
        read.release();
        expect(await removing).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "vega"]);
        expect(await listing(t.root)).toEqual([".removed-nova", "lyra", "vega"]);
        await bots.stop();
    });

    test("输出 23：记录在、目录被删掉的 bot 删得掉：先建出目录写下删除标记，交回成功、list 没有她、记录删掉、留下墓碑；重启后不复活", async () => {
        const t = await bed("remove-directory-gone");
        const bots = await t.service();
        await rm(join(t.root, "vega"), {recursive: true});
        expect(await bots.remove("vega")).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "nova"]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova"]);
        expect(await listing(t.root)).toEqual([".removed-vega", "lyra", "nova"]);
        expect(await listing(join(t.root, ".removed-vega"))).toEqual([".removed.json"]);
        expect(t.reported).toEqual([]);
        await bots.stop();
        const again = await t.service();
        expect(ids(again)).toEqual(["lyra", "nova"]);
        expect(await again.ensureMain("vega")).toEqual({ok: false, code: "unknown-bot"});
        expect(t.informed).toEqual([]);
        await again.stop();
    });

    test("输出 23 第 6 步与启动时的收拾：删记录失败时照样交回成功、list 没有它，写 bots.remove-failed{record}，目录留着删除标记；启动时还删不掉就再写一条、不交出它；删得掉就改成墓碑、写 bots.removed-recovered", async () => {
        const t = await bed("remove-record-failed");
        const bots = await t.service();
        t.records.failSaves(1);
        expect(await bots.remove("nova")).toEqual({ok: true});
        expect(ids(bots)).toEqual(["lyra", "vega"]);
        expect(t.reported).toEqual(["remove-failed"]);
        expect(t.reportedData.at(-1)).toMatchObject({bot: "nova", step: "record"});
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova", "vega"]);
        expect(await listing(join(t.root, "nova"))).toEqual([".removed.json", "memory", "persona.md"]);
        await bots.stop();

        t.records.failSaves(1);
        const second = await t.service();
        expect(ids(second)).toEqual(["lyra", "vega"]);
        expect(await second.ensureMain("nova")).toEqual({ok: false, code: "unknown-bot"});
        expect(t.reported).toEqual(["remove-failed", "remove-failed"]);
        expect(await listing(t.root)).toEqual(["lyra", "nova", "vega"]);
        expect(t.informed).toEqual([]);
        await second.stop();

        const third = await t.service();
        expect(ids(third)).toEqual(["lyra", "vega"]);
        expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "vega"]);
        expect(await listing(t.root)).toEqual([".removed-nova", "lyra", "vega"]);
        expect(t.informed).toEqual(["removed-recovered"]);
        await third.stop();
    });

    test("输出 23 第 7 步、24、25：删除时从置顶记录里删掉它；排在删除后面的置顶得 unknown-bot、不写回；删不掉只写诊断、交回成功，重启后残项不交出", async () => {
        const t = await bed("remove-pinned");
        const bots = await t.service();
        expect(await bots.setPinned("nova", true)).toEqual({ok: true, pinnedAt: 7});
        expect(await bots.setPinned("vega", true)).toEqual({ok: true, pinnedAt: 8});
        const removing = bots.remove("nova");
        const pinning = bots.setPinned("nova", true);
        expect(await removing).toEqual({ok: true});
        expect(await pinning).toEqual({ok: false, code: "unknown-bot"});
        expect(t.pinRecord.stored()).toEqual({status: "ok", value: {pinned: {vega: 8}}});
        expect(t.reported).toEqual([]);

        t.pinRecord.failNextWrite("io-error");
        expect(await bots.remove("vega")).toEqual({ok: true});
        expect(t.reported).toEqual(["remove-failed"]);
        expect(t.reportedData.at(-1)).toMatchObject({bot: "vega", step: "pinned"});
        // 目录照样改成墓碑（第 8 步不因第 7 步失败而跳过）。
        expect(await listing(t.root)).toEqual([".removed-nova", ".removed-vega", "lyra"]);
        expect(t.pinRecord.stored()).toEqual({status: "ok", value: {pinned: {vega: 8}}});
        await bots.stop();

        const again = await t.service();
        expect(again.list().map((bot) => [bot.id, bot.pinnedAt])).toEqual([["lyra", null]]);
        // 下一次写置顶时残项被滤掉。
        expect(await again.setPinned("lyra", true)).toEqual({ok: true, pinnedAt: 9});
        expect(t.pinRecord.stored()).toEqual({status: "ok", value: {pinned: {lyra: 9}}});
        await again.stop();
    });

    test("输出 23 第 7 步、24：启动时置顶记录读不了，删除时重读到存着的置顶：交回时最后推出的列表与 list() 一致，带上读到的置顶值", async () => {
        const t = await bed("remove-pinned-reread");
        t.pinRecord.put({pinned: {lyra: 5}});
        t.pinRecord.failReads(1);
        const bots = await t.service();
        const pinsOf = (): Array<[string, number | null]> => bots.list().map((bot) => [bot.id, bot.pinnedAt]);
        const pushed: Array<Array<[string, number | null]>> = [];
        bots.onChanged(() => pushed.push(pinsOf()));
        expect(await bots.remove("nova")).toEqual({ok: true});
        expect(pinsOf()).toEqual([["lyra", 5], ["vega", null]]);
        expect(pushed.at(-1)).toEqual(pinsOf());
        expect(t.pinRecord.stored()).toEqual({status: "ok", value: {pinned: {lyra: 5}}});
        await bots.stop();
    });

    test("时序与寿命、输出 25：停止信号到后排着的与之后到的 setPinned 得 unavailable，置顶不变", async () => {
        const controller = new AbortController();
        let finish!: () => void;
        const t = await bed("pin-stop", {signal: controller.signal, running: ["bot-nova"], abort: () => new Promise((resolve) => {
            finish = () => resolve(ABORTED);
        })});
        const bots = await t.service();
        const removing = bots.remove("nova");
        const queued = bots.setPinned("lyra", true);
        await waitUntil("在停运行", () => t.aborts.length === 1);
        controller.abort();
        finish();
        expect(await removing).toEqual({ok: false, code: "unavailable"});
        expect(await queued).toEqual({ok: false, code: "unavailable"});
        expect(await bots.setPinned("lyra", true)).toEqual({ok: false, code: "unavailable"});
        await bots.idleWrites();
        expect(t.pinRecord.stored()).toEqual({status: "missing"});
        expect(bots.list().map((bot) => bot.pinnedAt)).toEqual([null, null, null]);
    });

    test("时序与寿命：停止信号在提交点之前（等头像写入的位、停运行的途中，停运行因停止而失败也算）到时得 unavailable、bot 原样；在提交点之后到时交回成功、只从 list 拿掉，记录与目录留给下次启动；idleWrites 等在途的那一步", async () => {
        {
            const controller = new AbortController();
            const t = await bed("remove-stop-slot", {signal: controller.signal});
            const bots = await t.service();
            const writing = t.writes.reserve("nova", new AbortController().signal);
            expect(await writing.begin()).toBe(true);
            let settled = false;
            const removing = bots.remove("nova").finally(() => {
                settled = true;
            });
            await settle();
            // 在等头像写入的位。
            expect(settled).toBe(false);
            controller.abort();
            const idle = bots.idleWrites();
            writing.release();
            expect(await removing).toEqual({ok: false, code: "unavailable"});
            await idle;
            await t.writes.idle();
            expect(ids(bots)).toEqual(["lyra", "nova", "vega"]);
            expect(t.aborts).toEqual([]);
            expect(await listing(join(t.root, "nova"))).toEqual([".created.json", "memory", "persona.md"]);
        }
        // 停运行的途中停止：停下了，或 `nbook.agent` 也在停、停运行因此失败（不是停不下，不交回 remove-failed）。
        for (const [name, answer] of [["remove-stop-abort", ABORTED], ["remove-stop-abort-failed", {ok: false, code: "unavailable"}]] as const) {
            const controller = new AbortController();
            let finish!: () => void;
            const t = await bed(name, {signal: controller.signal, running: ["bot-nova"], abort: () => new Promise((resolve) => {
                finish = () => resolve(answer);
            })});
            const bots = await t.service();
            const removing = bots.remove("nova");
            await waitUntil("在停运行", () => t.aborts.length === 1);
            controller.abort();
            finish();
            expect([name, await removing]).toEqual([name, {ok: false, code: "unavailable"}]);
            await bots.idleWrites();
            await t.writes.idle();
            expect(ids(bots)).toEqual(["lyra", "nova", "vega"]);
            expect(t.order).toEqual([]);
            expect(await listing(join(t.root, "nova"))).toEqual([".created.json", "memory", "persona.md"]);
        }
        {
            const controller = new AbortController();
            let finish!: () => void;
            const t = await bed("remove-stop-after", {signal: controller.signal, retire: () => new Promise((resolve) => {
                finish = resolve;
            })});
            const bots = await t.service();
            const removing = bots.remove("nova");
            await waitUntil("在放掉主对话", () => t.order.includes("retire:nova"));
            controller.abort();
            finish();
            expect(await removing).toEqual({ok: true});
            await bots.idleWrites();
            await t.writes.idle();
            expect(ids(bots)).toEqual(["lyra", "vega"]);
            expect(t.records.saved().map((bot) => bot.id)).toEqual(["lyra", "nova", "vega"]);
            expect(await listing(t.root)).toEqual(["lyra", "nova", "vega"]);
            expect(await listing(join(t.root, "nova"))).toEqual([".removed.json", "memory", "persona.md"]);
        }
    });

    test("时序与寿命：删除与头像写入：第 2 步之前排着的写入先做完；之后到的等删除做完得 404 unknown-bot、不写；提交点之前失败的照常写", async () => {
        {
            const t = await bed("remove-avatar-before");
            const bots = await t.service();
            const order: string[] = [];
            const upload = await gatedUpload();
            const put = Promise.resolve(t.routes(bots).request("/avatar/nova", upload.init, NO_DRAIN)).then((response) => {
                order.push(`put:${String(response.status)}`);
            });
            await waitUntil("写入占了位、在读请求体", upload.waiting);
            const removing = bots.remove("nova").then((result) => {
                order.push("remove");
                return result;
            });
            upload.open();
            expect(await removing).toEqual({ok: true});
            await put;
            expect(order).toEqual(["put:200", "remove"]);
            expect(await listing(join(t.root, ".removed-nova"))).toContain("avatar-user.png");
        }
        for (const [name, answer, expected] of [["remove-avatar-after", ABORTED, 404], ["remove-avatar-failed", {ok: false, code: "not-allowed"}, 200]] as const) {
            let finish!: () => void;
            const t = await bed(name, {running: ["bot-nova"], abort: () => new Promise((resolve) => {
                finish = () => resolve(answer);
            })});
            const bots = await t.service();
            const order: string[] = [];
            const removing = bots.remove("nova").then((result) => {
                order.push("remove");
                return result;
            });
            await waitUntil("在停运行（第 2 步之后）", () => t.aborts.length === 1);
            const upload = await gatedUpload();
            const put = Promise.resolve(t.routes(bots).request("/avatar/nova", upload.init, NO_DRAIN)).then(async (response) => {
                order.push(`put:${String(response.status)}`);
                return response.status === 404 ? ((await response.json()) as {error: {code: string}}).error.code : null;
            });
            await waitUntil("写入占了位", upload.waiting);
            upload.open();
            await waitUntil("请求体收完、等轮到", upload.done);
            finish();
            const removed = await removing;
            expect([name, await put]).toEqual([name, expected === 404 ? "unknown-bot" : null]);
            expect([name, order]).toEqual([name, ["remove", `put:${String(expected)}`]]);
            expect([name, removed.ok]).toEqual([name, expected === 404]);
            if (expected === 200) expect(await listing(join(t.root, "nova"))).toContain("avatar-user.png");
        }
    });
});

describe("置顶记录的读取先后（bots.md 输出 24、“时序与寿命”）", () => {
    test("交出列表时置顶记录还在读：pinnedAt 都是 null、setPinned 等它；读到置顶时推一次，再置顶的值比读到的大", async () => {
        const root = join(tmp, "pins-late");
        for (const id of ["lyra", "nova"]) await mkdir(join(root, id), {recursive: true});
        const records = memoryRecords([LYRA, {...LYRA, id: "nova", name: "诺瓦", createdAt: 2}]);
        const pinRecord = memoryRecord<PinnedValue>({status: "ok", value: {pinned: {nova: 30}}});
        let open!: () => void;
        const gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        const storage = {open: async (definition: never) => {
            await gate;
            return pinRecord.storage.open(definition);
        }} as unknown as StorageService;
        const main = {state: () => ({state: "none"}), ensure: async (bot: BotRecord) => ({ok: true, sessionId: `bot-${bot.id}`})} as unknown as MainConversations;
        const unread = {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker;
        const clock = {now: () => 7, schedule: () => () => undefined};
        const bots = new BotService({
            store: await openStore(records.record),
            root,
            presets: new PresetTable({report: () => undefined, locate: async () => null}),
            main,
            unread,
            chats: NO_CHATS,
            pinned: new PinnedBots({storage, clock, report: () => undefined}),
            agent: NO_SESSIONS,
            avatarWrites: new AvatarWrites(),
            inform: () => undefined,
            onProfilesChanged: () => () => undefined,
            clock,
            signal: new AbortController().signal,
            report: () => undefined,
        });
        const pushed: Array<Array<number | null>> = [];
        bots.onChanged(() => pushed.push(bots.list().map((bot) => bot.pinnedAt)));
        bots.start();
        await bots.loaded();
        expect(bots.list().map((bot) => bot.pinnedAt)).toEqual([null, null]);
        const before = pushed.length;
        let settled = false;
        const pinning = bots.setPinned("lyra", true).finally(() => {
            settled = true;
        });
        for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(settled).toBe(false);
        open();
        expect(await pinning).toEqual({ok: true, pinnedAt: 31});
        expect(pushed.slice(before)).toEqual([[null, 30], [31, 30]]);
        await bots.stop();
    });

    test("输出 24：置顶记录打不开时 setPinned 得 storage-failed，置顶不变、不推；bot 记录读不懂时同样得 storage-failed", async () => {
        const root = join(tmp, "pins-unopened");
        await mkdir(join(root, "lyra"), {recursive: true});
        const unopened = {open: async () => ({ok: false, code: "io-error", detail: "打不开"})} as unknown as StorageService;
        const clock = {now: () => 7, schedule: () => () => undefined};
        const make = (store: BotStore): BotService => new BotService({
            store,
            root,
            presets: new PresetTable({report: () => undefined, locate: async () => null}),
            main: {state: () => ({state: "none"}), ensure: async (bot: BotRecord) => ({ok: true, sessionId: `bot-${bot.id}`})} as unknown as MainConversations,
            unread: {item: () => ({unread: null, latestSeq: 0, seenSeq: 0, last: null})} as unknown as UnreadTracker,
            chats: NO_CHATS,
            pinned: new PinnedBots({storage: unopened, clock, report: () => undefined}),
            agent: NO_SESSIONS,
            avatarWrites: new AvatarWrites(),
            inform: () => undefined,
            onProfilesChanged: () => () => undefined,
            clock,
            signal: new AbortController().signal,
            report: () => undefined,
        });
        const bots = make(await openStore(memoryRecords([LYRA]).record));
        bots.start();
        await bots.loaded();
        let pushes = 0;
        bots.onChanged(() => {
            pushes += 1;
        });
        expect(await bots.setPinned("lyra", true)).toMatchObject({ok: false, code: "storage-failed"});
        expect(bots.list().map((bot) => bot.pinnedAt)).toEqual([null]);
        expect(pushes).toBe(0);
        await bots.stop();

        const unreadable = {read: async (): Promise<ReadBots> => ({ok: false, unreadable: true, detail: "corrupt: 读不懂"})} as unknown as BotStore;
        const broken = make(unreadable);
        broken.start();
        await broken.loaded();
        expect(await broken.setPinned("lyra", true)).toEqual({ok: false, code: "storage-failed", detail: "corrupt: 读不懂"});
        await broken.stop();
    });
});
