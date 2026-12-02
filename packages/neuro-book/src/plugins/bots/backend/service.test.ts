/**
 * bot 服务的启动先后（docs/specs/bots/bots.md 输出 4 与“时序与寿命”）：`ensureMain` 等后台任务建好 bot 再做，建出来时推一次变化。缺省
 * 预设的文件核对要卡在半路，真实插件激活里造不出这个时刻：预设表与建 bot 用真的（真实文件、按入口同一个查找），记录存储与主对话用照
 * 合同写的替身（真实的存储与持有由 `bots.test.ts` 测）。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {copyFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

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
import {PresetTable} from "./presets";
import {BotStore} from "./store";
import type {BotRecord, ReadBots, StoredRename} from "./store";
import type {UnreadTracker} from "./unread";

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
            rename: async (botId: string, name: string): Promise<StoredRename> => {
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
        const service = new BotService({store, root, presets, main, unread, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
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
        expect(service.list()).toEqual([{id: "lyra", name: "小璃", main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: null, custom: false}, profile: "nbook.bots.companion"}]);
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
        const service = new BotService({store, root, presets: new PresetTable({report: () => undefined, locate: async () => null}), main, unread, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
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
        const service = new BotService({store, root, presets, main, unread, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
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
        const service = new BotService({store, root: join(tmp, "start-failed"), presets, main, unread, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: (code) => reported.push(code)});
        service.start();
        await service.loaded();
        expect(reported).toEqual(["start-failed"]);
        expect(service.list()).toEqual([]);
        expect(await service.rename("lyra", "小璃")).toMatchObject({ok: false, code: "storage-failed"});

        const app = createAvatarRoutes({root: join(tmp, "start-failed"), known: (id) => service.has(id), unreadable: () => service.unreadable(), loaded: () => service.loaded(), signal: new AbortController().signal, writes: new AvatarWrites(), written: (id) => service.avatarWritten(id), report: () => undefined});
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
            rename: async (botId: string, name: string): Promise<StoredRename> => {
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
        return new BotService({store, root, presets, main, unread, onProfilesChanged: () => () => undefined, clock: {now: () => 7, schedule: () => () => undefined}, signal: new AbortController().signal, report: () => undefined});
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
