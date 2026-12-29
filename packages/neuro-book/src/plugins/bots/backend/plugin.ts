/**
 * `nbook.bots` 的服务端入口（docs/specs/bots/bots.md、main-conversation.md）：交出岗位 Profile、接收 `bots.presets`、提供远程服务
 * `nbook.bots/bots`，把 bot 目录登记成挂载方案 `bots://`（memory.md 输出 1、2），交人设与常驻记忆的两个扩展（输出 5、8）；后台任务
 * 在收到自己的缺省预设声明时开始（这时交出的岗位 Profile 已交给 `nbook.agent`）。
 *
 * 激活里不读写会话（agent/contributions.md 输出 3）：`agentKey` 只在后台任务与远程方法里用。停止的先后：停止信号封住新的工作，`onStop`
 * 等在途的一步，再放掉全部持有；这些都在 `nbook.agent` 停止之前（它是依赖）。
 */

import {mkdir, readFile} from "node:fs/promises";
import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {agentExtension, agentKey, EXTENSIONS_POINT, PROFILES_POINT} from "nbook/plugins/agent/shared/contracts";
import {SCHEMES_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {pluginPackagesKey} from "nbook/plugin-platform/backend/packages";
import {entryInside} from "nbook/plugin-platform/backend/plugin-files";
import {clockKey, stateRootKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {BOTS_PLUGIN, botsContract, COMPANION_PROFILE, DEFAULT_PRESET, MEMORY_EXTENSION, MEMORY_LIMIT_EXTENSION, mainSessionId, PRESETS_POINT, presetsPoint} from "../shared/contracts";
import {BotService} from "./bots";
import {locateBuiltinBots} from "./builtin-root";
import {BotChats} from "./chats";
import {PinnedBots} from "./pinned";
import {BotsStopping, MainConversations} from "./main";
import {HealthTracker, PersonaFingerprints} from "./health";
import {collect, externalContext, limitNotice, memoryExtension, memoryLimitExtension, writtenIn} from "./memory";
import {MemoryNews} from "./memory-news";
import {PresetTable} from "./presets";
import type {PresetLocator} from "./presets";
import {BOTS_SCHEME, botsScheme} from "./scheme";
import {AvatarWrites, createAvatarRoutes} from "./avatar";
import {GENERAL, generalProfile} from "./general-profile";
import {COMPANION, companionProfile} from "./profile";
import {BotStore} from "./store";
import {UnreadTracker} from "./unread";

/**
 * 人设与常驻记忆的两个自动扩展（memory.md 输出 5、8）：声明不写 `install`、不带标签，装进每个会话。入口因此要在 `onAgentSession:open` 上
 * 激活：建或开第一个会话之前扩展已交给内核（contributions.md 输出 2）。
 */
const MEMORY = agentExtension(MEMORY_EXTENSION);
const MEMORY_LIMIT = agentExtension(MEMORY_LIMIT_EXTENSION);

/** 缺省预设的人设文件（同 `descriptor` 里缺省预设声明的 `persona`），也是星璃岗位在人设槽没有内容时自带的人设（bots.md 输出 3）。 */
const LYRA_PERSONA_PATH = "lyra/persona.md";

/** 读星璃岗位自带的人设；找不到或读失败时写诊断 `bots.lyra-persona-unreadable` 并交回 null：岗位照常交出，只是书里的会话没有这一节。 */
async function readLyraPersona(locate: PresetLocator, report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void): Promise<string | null> {
    const file = await locate(BOTS_PLUGIN, LYRA_PERSONA_PATH, "file");
    if (file === null) {
        report("lyra-persona-unreadable", `星璃岗位自带的人设文件 ${LYRA_PERSONA_PATH} 找不到（内置资源目录不在，或没有这个文件）`, {reason: "not-found", path: LYRA_PERSONA_PATH});
        return null;
    }
    try {
        return (await readFile(file, "utf8")).trim();
    } catch (error) {
        report("lyra-persona-unreadable", `读不了星璃岗位自带的人设文件 ${LYRA_PERSONA_PATH}：${error instanceof Error ? error.message : String(error)}`, {reason: "read-failed", path: LYRA_PERSONA_PATH});
        return null;
    }
}

/** `ensureMain` 失败时带详情的码（合同里这些码的详情是 `{detail?}`）。`bot-unavailable` 的详情是不可用的原因本身，另外映射。 */
const DETAILED = new Set(Object.keys(botsContract.methods.ensureMain.errors).filter((code) => code !== "unknown-bot" && code !== "owner-mismatch" && code !== "bot-unavailable"));

type EnsureCodes = "unknown-bot" | "owner-mismatch" | "bot-unavailable" | "open-failed";
/** 主对话没打开的失败交回调用方：`ensureMain` 与主聊天的 `openChat` 同一套码。没声明的码抛错，由通道按提供方失败交回。 */
function failEnsure<R>(call: {fail(code: EnsureCodes, detail: never): R}, failed: {readonly code: string; readonly detail?: unknown}): R {
    if (failed.code === "unknown-bot" || failed.code === "owner-mismatch") return call.fail(failed.code, {} as never);
    if (failed.code === "bot-unavailable") return call.fail("bot-unavailable", failed.detail as never);
    if (!DETAILED.has(failed.code)) throw new Error(`ensureMain failed with an undeclared code: ${failed.code}`);
    return call.fail(failed.code as "open-failed", (failed.detail === undefined ? {} : {detail: failed.detail}) as never);
}

/** `locateBuiltin` 找自己的预设文件的根：缺省按应用的安装找，测试传别的来模拟安装里没有这个目录。 */
export function createBotsBackendPlugin(locateBuiltin: () => string | null = locateBuiltinBots): PluginDefinition {
    return {
        id: descriptor.id,
        contributionPoints: [presetsPoint],
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup", COMPANION.activationEvent, GENERAL.activationEvent, MEMORY.activationEvent],
            dependencies: [{key: diagnosticsKey}, {key: stateRootKey}, {key: clockKey}, {key: storageKey}, {key: agentKey}, {key: workspaceFilesKey}, {key: pluginPackagesKey, required: false}],
            remoteProvides: [botsContract],
            receives: [PRESETS_POINT],
            contributions: [COMPANION.contribution, GENERAL.contribution, {capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}, {capability: SCHEMES_POINT, id: BOTS_SCHEME, declaration: {}}, MEMORY.contribution, MEMORY_LIMIT.contribution],
            activate: async (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const record = (level: "info" | "warn", code: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                    diagnostics.record({level, event: `bots.${code}`, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
                };
                const report = (code: string, message: string, data?: Readonly<Record<string, unknown>>): void => record("warn", code, message, data);
                const clock = context.services.require(clockKey);
                const agent = context.services.require(agentKey);
                const files = context.services.require(workspaceFilesKey);
                const packages = await context.services.resolve(pluginPackagesKey);
                const builtinRoot = locateBuiltin();
                if (builtinRoot === null) report("builtin-missing", "应用的安装里没有 nbook.bots 的内置资源目录");
                const locate: PresetLocator = async (plugin, path, kind) => {
                    if (plugin === BOTS_PLUGIN) {
                        if (builtinRoot === null) return null;
                        const found = await entryInside(builtinRoot, path.split("/"), kind);
                        return typeof found === "object" && "path" in found ? found.path : null;
                    }
                    if (packages.status !== "resolved") return null;
                    return kind === "file" ? packages.instance.file(plugin, path) : packages.instance.directory(plugin, path);
                };
                const lyraPersona = await readLyraPersona(locate, report);
                const storage = context.services.require(storageKey);
                const opened = await BotStore.open(storage);
                if (!("read" in opened)) report("record-failed", `打不开 bot 记录：${opened.detail}`, {detail: opened.detail});
                let service: BotService | null = null;
                const unread = new UnreadTracker({agent, storage, report, changed: () => service?.changed()});
                await unread.load();
                const fingerprints = new PersonaFingerprints();
                // bot 目录的容器只在这里拼一次，交给 bot 服务、头像路由与 `bots://`。v0.19.2 及更早在 `<状态根>/user/bots`，由迁移 0001 在启动序列里搬过来（runtime/state-migrations.md），这里不认旧位置。
                const root = join(context.services.require(stateRootKey).path, "bots");
                const health = new HealthTracker({agent, files, clock, container: root, fingerprints, report, changed: (botId, sessionId) => {
                    if (sessionId === mainSessionId(botId)) service?.changed();
                    else chats.healthChanged(botId);
                }});
                const main = new MainConversations({agent, clock, report: record, changed: () => service?.changed(), held: (bot) => {
                    unread.track(bot.id);
                    health.track(bot.id);
                }, released: (bot) => {
                    unread.untrack(bot.id, {freeze: true});
                    health.untrack(bot.id);
                }});
                const presets = new PresetTable({locate, report, received: (handle) => {
                    if (handle.plugin === BOTS_PLUGIN && handle.id === DEFAULT_PRESET) service?.start();
                }});
                // 方案的容器每次打开挂载点都要是真实目录（nbook.files 核对）。建不出时写诊断照常往下：bot 服务读写这里时自己报错。
                await mkdir(root, {recursive: true}).catch((error: unknown) => {
                    report("container-failed", `建不出 bot 目录的容器 ${root}：${error instanceof Error ? error.message : String(error)}`, {path: root});
                });
                const chats = new BotChats({agent, storage, clock, signal: context.signal, report: record, unread, main, health, summaryChanged: () => service?.changed()});
                // 聊天记录由后台任务读：读完之前到的改动等它，不能当成没有副聊天。
                const news = new MemoryNews({agent, files, storage, report, chats: async (botId) => {
                    await service?.loaded();
                    return chats.inUse(botId);
                }});
                await news.load();
                const avatarWrites = new AvatarWrites();
                service = new BotService({
                    store: "read" in opened ? opened : null,
                    root,
                    presets,
                    main,
                    unread,
                    chats,
                    health,
                    pinned: new PinnedBots({storage, clock, report}),
                    agent,
                    avatarWrites,
                    onProfilesChanged: (listener) => agent.onProfilesChanged(listener),
                    clock,
                    signal: context.signal,
                    report,
                    inform: (code, message, data) => record("info", code, message, data),
                });
                const bots = service;
                /** 外部对话的会话 id → 它的 Bot：`bots://` 的写授权同步判，不能现读那边的记录。 */
                const externalSessions = new Map<string, string>();
                // 外部引擎的对话不装内核扩展：人设、常驻记忆、写入后的提醒由这里按同一套口径交。
                agent.provideOwnerContext({
                    attach: (botId, sessionId) => void externalSessions.set(sessionId, botId),
                    has: async (botId) => {
                        await bots.loaded();
                        return bots.has(botId);
                    },
                    instructions: async (botId) => {
                        await bots.loaded();
                        const bot = bots.list().find((item) => item.id === botId);
                        if (bot === undefined) return null;
                        const collected = await collect(files, `${BOTS_SCHEME}://${botId}`, context.signal, report, "snapshot");
                        return externalContext(collected, bot.profile === COMPANION_PROFILE ? lyraPersona : null);
                    },
                    wrote: async (botId, sessionId, details) => {
                        const botRoot = `${BOTS_SCHEME}://${botId}`;
                        const written = writtenIn(details, botRoot);
                        if (written.length === 0) return null;
                        news.wrote(sessionId, botRoot, written, "外部对话");
                        return limitNotice(await collect(files, botRoot, context.signal, report, "sizes"));
                    },
                });
                context.signal.addEventListener("abort", () => main.seal(), {once: true});
                context.onStop(async () => {
                    main.seal();
                    // 写入链（新建、删除、置顶）不再开始下一个，等在途的那一步；删除可能占着头像写入队的位，所以在等头像写入之前。
                    await bots.idleWrites();
                    // 停止信号之后到的头像写入不开始；已经开始的做完这一次（bots.md“时序与寿命”）。
                    await avatarWrites.idle();
                    await bots.stop();
                    // 停止之前写成的记忆还要记给没打开的聊天；在 `bots.stop()` 之后，等记录读完的那几条这时一定放行。
                    await news.idle();
                    news.stop();
                    unread.stop();
                    health.stop();
                    await main.stop();
                });
                return {
                    contributions: {
                        [PROFILES_POINT]: {[COMPANION.contribution.id]: companionProfile({persona: lyraPersona}), [GENERAL.contribution.id]: generalProfile()},
                        [EXTENSIONS_POINT]: {[MEMORY_EXTENSION]: memoryExtension({files, report, fingerprints, mounted: (botId, sessionId) => health.trackChat(botId, sessionId)}), [MEMORY_LIMIT_EXTENSION]: memoryLimitExtension({files, report, wrote: (sessionId, root, addresses) => news.wrote(sessionId, root, addresses)})},
                        [HTTP_ROUTES_POINT]: {[descriptor.id]: createAvatarRoutes({
                            root,
                            known: (botId) => bots.has(botId),
                            unreadable: () => bots.unreadable(),
                            loaded: () => bots.loaded(),
                            signal: context.signal,
                            writes: avatarWrites,
                            written: (botId) => bots.avatarWritten(botId),
                            presetAvatar: (presetId) => presets.get(presetId)?.avatar ?? null,
                            report,
                        })},
                        [SCHEMES_POINT]: {[BOTS_SCHEME]: botsScheme({
                            container: root,
                            bots: () => bots.list(),
                            has: (botId) => bots.has(botId),
                            sideChat: (botId, sessionId) => chats.isActive(botId, sessionId) || externalSessions.get(sessionId) === botId,
                            onRecordsChanged: (listener) => bots.onRecordsChanged(listener),
                        })},
                    },
                    receivers: {[PRESETS_POINT]: presets.receiver},
                    remote: [provideRemote(botsContract, () => ({
                        methods: {
                            list: (_input, call) => call.ok(bots.list()),
                            markSeen: async ({botId, chatId, through}, call) => {
                                const seen = await bots.markSeen(botId, through, chatId);
                                if (seen.ok) return call.ok({seenSeq: seen.seenSeq});
                                if (seen.code === "storage-failed") return call.fail("storage-failed", {detail: seen.detail});
                                return seen.code === "unknown-bot" ? call.fail("unknown-bot", {}) : call.fail("unknown-chat", {});
                            },
                            chats: async ({botId}, call) => {
                                const items = await bots.chats(botId);
                                return items === null ? call.fail("unknown-bot", {}) : call.ok(items);
                            },
                            createChat: async ({botId, title}, call) => {
                                const created = await bots.createChat(botId, title);
                                if (created.ok) return call.ok({chatId: created.chatId, sessionId: created.sessionId});
                                switch (created.code) {
                                    case "bot-unavailable":
                                        return call.fail("bot-unavailable", created.reason);
                                    case "chat-create-failed":
                                        return call.fail("chat-create-failed", {code: created.step});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: created.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "too-many-chats":
                                        return call.fail("too-many-chats", {});
                                }
                            },
                            openChat: async ({botId, chatId}, call) => {
                                const opened = await bots.openChat(botId, chatId);
                                if (opened.ok) return call.ok({sessionId: opened.sessionId});
                                if (opened.code === "unknown-chat") return call.fail("unknown-chat", {});
                                if ("reason" in opened) return opened.code === "chat-unavailable" ? call.fail("chat-unavailable", {code: opened.reason}) : call.fail("bot-unavailable", opened.reason);
                                return failEnsure(call, opened);
                            },
                            setFolded: async ({botId, chatId, folded}, call) => {
                                const result = await bots.setFolded(botId, chatId, folded);
                                if (result.ok) return call.ok({folded: result.folded});
                                switch (result.code) {
                                    case "chat-unavailable":
                                        return call.fail("chat-unavailable", {code: result.reason});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: result.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "unknown-chat":
                                        return call.fail("unknown-chat", {});
                                    case "main-chat":
                                        return call.fail("main-chat", {});
                                }
                            },
                            removeChat: async ({botId, chatId}, call) => {
                                const removed = await bots.removeChat(botId, chatId);
                                if (removed.ok) return call.ok({});
                                switch (removed.code) {
                                    case "chat-remove-failed":
                                        return call.fail("chat-remove-failed", {code: removed.step});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: removed.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "unknown-chat":
                                        return call.fail("unknown-chat", {});
                                    case "main-chat":
                                        return call.fail("main-chat", {});
                                }
                            },
                            rename: async ({botId, name}, call) => {
                                const renamed = await bots.rename(botId, name);
                                if (renamed.ok) return call.ok({name: renamed.name});
                                if (renamed.code === "unknown-bot") return call.fail("unknown-bot", {});
                                if (renamed.code === "invalid-name") return call.fail("invalid-name", {problem: renamed.problem, detail: renamed.detail});
                                return call.fail("storage-failed", {detail: renamed.detail});
                            },
                            setProfile: async ({botId, profile}, call) => {
                                const switched = await bots.setProfile(botId, profile);
                                if (switched.ok) return call.ok({profile: switched.profile});
                                switch (switched.code) {
                                    case "bot-unavailable":
                                        return call.fail("bot-unavailable", switched.reason);
                                    case "switch-failed":
                                        return call.fail("switch-failed", {code: switched.step});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: switched.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "busy":
                                        return call.fail("busy", {});
                                }
                            },
                            presets: (_input, call) => call.ok(bots.presets()),
                            create: async ({preset, name}, call) => {
                                const created = await bots.create(preset, name);
                                if (created.ok) return call.ok({botId: created.botId});
                                switch (created.code) {
                                    case "unknown-preset":
                                        return call.fail("unknown-preset", {});
                                    case "invalid-name":
                                        return call.fail("invalid-name", {problem: created.problem, detail: created.detail});
                                    case "unavailable":
                                        // 通道保留了 `unavailable`，合同里不能声明：停止中在途的按提供方失败交回（bots.md“时序与寿命”）。
                                        throw new BotsStopping();
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: created.detail});
                                    case "create-failed":
                                        return call.fail("create-failed", {detail: created.detail});
                                }
                            },
                            remove: async ({botId}, call) => {
                                const removed = await bots.remove(botId);
                                if (removed.ok) return call.ok({});
                                switch (removed.code) {
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "last-bot":
                                        return call.fail("last-bot", {});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: removed.detail});
                                    case "remove-failed":
                                        return call.fail("remove-failed", {step: removed.step, detail: removed.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                }
                            },
                            setPinned: async ({botId, pinned}, call) => {
                                const result = await bots.setPinned(botId, pinned);
                                if (result.ok) return call.ok({pinnedAt: result.pinnedAt});
                                switch (result.code) {
                                    case "unknown-bot":
                                        return call.fail("unknown-bot", {});
                                    case "storage-failed":
                                        return call.fail("storage-failed", {detail: result.detail});
                                    case "unavailable":
                                        throw new BotsStopping();
                                }
                            },
                            ensureMain: async ({botId}, call) => {
                                const ensured = await bots.ensureMain(botId);
                                return ensured.ok ? call.ok({sessionId: ensured.sessionId}) : failEnsure(call, ensured);
                            },
                        },
                        events: {
                            botsChanged: {
                                subscribe(_filter, sink, call) {
                                    if (call.signal.aborted) return;
                                    const stop = bots.onChanged(() => sink.next(bots.list()));
                                    call.signal.addEventListener("abort", stop, {once: true});
                                },
                            },
                            chatsChanged: {
                                subscribe(_filter, sink, call) {
                                    if (call.signal.aborted) return;
                                    const stop = chats.onChanged((botId) => sink.next({botId}));
                                    call.signal.addEventListener("abort", stop, {once: true});
                                },
                            },
                        },
                    }))],
                };
            },
        })],
    };
}

export const botsBackendPlugin = createBotsBackendPlugin();
