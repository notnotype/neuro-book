/** `nbook.agent/external-chats` 的服务端实现：把外部对话交给窗口。 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import type {externalChatsContract, ExternalRuntime} from "../../shared/external-chats";
import type {modelSwitchContract} from "../../shared/model-switch";
import type {ExternalChats} from "./chats";
import type {ModelSwitcher} from "./switch";

export interface ExternalChatsRemoteOptions {
    readonly chats: ExternalChats;
    /** 按 id、短名或目录找已登记的作品，交回 id。 */
    readonly findProject: (reference: string) => Promise<string | null>;
    readonly hasBot: (botId: string) => Promise<boolean>;
    /** 设置里开着没有。关着的不新建、不发话：发话会启动它的进程。 */
    readonly isRuntimeEnabled: (runtime: ExternalRuntime) => boolean;
}

export function externalChatsRemote({chats, findProject, hasBot, isRuntimeEnabled}: ExternalChatsRemoteOptions): RemoteImplementation<typeof externalChatsContract> {
    return {
        methods: {
            prepare: async ({runtime}, context) => (chats.stopping ? context.fail("agent-stopping") : context.ok(await chats.prepare(runtime))),
            overview: async ({reconnect, runtime}, context) => (chats.stopping ? context.fail("agent-stopping") : context.ok(await chats.overview(reconnect, runtime))),
            login: async ({runtime}, context) => (chats.stopping ? context.fail("agent-stopping") : context.ok(await chats.login(runtime))),
            list: async (_input, context) => context.ok({items: await chats.list()}),
            create: async ({project, runtime, pick, botId, caller}, context) => {
                if (chats.stopping) return context.fail("agent-stopping");
                if (!isRuntimeEnabled(runtime ?? "codex")) return context.fail("engine-disabled");
                const id = project === null ? null : await findProject(project);
                if (project !== null && id === null) return context.fail("project-not-found");
                if (botId !== undefined && !await hasBot(botId)) return context.fail("bot-not-found");
                const created = await chats.createChecked(id, pick, runtime, {...(botId === undefined ? {} : {botId}), ...(caller === undefined ? {} : {caller})});
                return created.ok ? context.ok({chat: created.chat}) : context.fail(created.code);
            },
            send: async ({chat, text, attachments}, context) => {
                const header = chats.headerOf(chat);
                if (header !== null && !isRuntimeEnabled(header.runtime)) return context.fail("engine-disabled");
                const result = await chats.send(chat, text, attachments);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            configure: async ({chat, pick}, context) => {
                const result = await chats.configure(chat, pick);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            stop: async ({chat}, context) => {
                const result = await chats.stop(chat);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            rename: async ({chat, title}, context) => {
                const result = await chats.rename(chat, title);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            archive: async ({chat, archived}, context) => {
                const result = await chats.archive(chat, archived);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            remove: async ({chat}, context) => {
                const result = await chats.remove(chat);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            seen: async ({chat, seq}, context) => {
                const result = await chats.seen(chat, seq);
                return result.ok ? context.ok({}) : context.fail(result.code);
            },
            read: async ({chat, after}, context) => {
                const result = await chats.read(chat, after);
                return result.ok ? context.ok({items: result.items, done: result.done}) : context.fail(result.code);
            },
        },
        events: {
            changed: {
                subscribe(_filter, sink, context) {
                    if (context.signal.aborted) return;
                    context.signal.addEventListener("abort", chats.onChanged(() => sink.next({})), {once: true});
                },
            },
            log: {
                subscribe({chat}, sink, context) {
                    if (context.signal.aborted) return;
                    context.signal.addEventListener("abort", chats.onLog(chat, (item) => sink.next(item)), {once: true});
                },
            },
        },
    };
}

export function modelSwitchRemote(switcher: ModelSwitcher): RemoteImplementation<typeof modelSwitchContract> {
    return {
        methods: {
            // 窗口撤销这次调用、关掉页面都中止 `signal`：没换成的照取消收场。
            run: async (request, context) => context.ok(await switcher.run(request, context.signal)),
            adopt: async ({chat}, context) => context.ok(await switcher.adopt(chat)),
        },
        events: {
            stage: {
                subscribe({caller}, sink, context) {
                    if (context.signal.aborted) return;
                    context.signal.addEventListener("abort", switcher.onStage(caller, (stage) => sink.next({stage})), {once: true});
                },
            },
        },
    };
}
