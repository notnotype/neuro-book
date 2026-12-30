/**
 * 名单里联系人下面那一层的宿主一半（docs/specs/bots/delegates.md“名单的三层”）：哪几层展开着、几场聊天、它们派出去的活、人设与记忆，
 * 以及新开、改名、删除。随插件一份，展开状态按本地存储持久化（默认全部收起，刷新后记住展开状态）；搜索框非空时临时跟踪全部有聊天的联系人，
 * 让未手动展开的 Bot 也能按聊天标题搜到。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {computed, effectScope, ref, watch} from "vue";
import type {EffectScope} from "vue";

import type {MessagesChat, MessagesChatTree, MessagesTreeAction} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {FilesService} from "nbook/plugins/files/shared/contracts";

import type {OwnerChat} from "../shared/contracts";
import type {agentSessionsContract} from "../shared/remote";
import {contactKey} from "./contact-opener";
import {worksOf} from "./dispatch";
import {createMemoryLists} from "./memory-lists";
import type {DispatchTrees} from "./dispatch";
import type {OwnerProvider, ShownContact} from "./owner-providers";
import type {WorkViews} from "./work-detail";
import type {AgentT} from "./work-text";

export const ChatTreeExpandedSchema = Type.Object({
    bots: Type.Array(Type.String()),
    chats: Type.Array(Type.String()),
    files: Type.Array(Type.String()),
    memories: Type.Array(Type.String()),
}, {additionalProperties: false});
export type ChatTreeExpanded = Static<typeof ChatTreeExpandedSchema>;
export const NO_CHAT_TREE_EXPANDED: ChatTreeExpanded = {bots: [], chats: [], files: [], memories: []};

/** 没起名的聊天写什么：主对话是“主聊天”，别的是“新聊天”。委托单里写“哪一场派的”也用它。 */
export const chatTitle = (chat: Pick<OwnerChat, "main" | "title">, t: AgentT): string => chat.title?.trim() || t(chat.main ? "conversation.chats.main" : "conversation.chats.untitled");

export interface ChatTreesDeps {
    readonly providers: () => readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    readonly trees: DispatchTrees;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "setTitle">;
    readonly views: WorkViews;
    /** 列记忆文件用。 */
    readonly files: Pick<FilesService, "list" | "watch">;
    readonly t: AgentT;
    readonly newId: () => string;
    /** 可选的本地展开态持久化（`nbook.storage`）；不给时仅保留在内存。 */
    readonly storage?: {
        read(): Promise<ChatTreeExpanded | null>;
        write(value: ChatTreeExpanded): void;
    };
}

/** 要视图配合的几样：打开对话、看一件活、停一件、打开文件。 */
export interface ChatTreesHost {
    openChat(sessionId: string): void;
    /** 删掉的那一场（或它派出去的活）正开着时，聊天区换回主对话。 */
    chatRemoved(contact: string, sessionId: string): void;
    showWork(contact: string, sessionId: string, workId: string): void;
    stopWork(sessionId: string, workId: string): void;
    /** 哪一份名单里点的（见 `setSearchQuery`）：搜索中的展开与收起只改那一份。 */
    readonly surface?: string;
    /** `memory` 是在资源管理器里定位到放记忆的目录；别的都是打开那个文件。 */
    openFile(file: "persona" | "memory" | "memory-file", address: string): void;
}

export interface ChatTrees {
    /** 归属插件没有几场聊天时为 null（名单里没有展开的箭头）。响应式。 */
    treeOf(plugin: string, provider: OwnerProvider, contact: ShownContact, surface?: string): MessagesChatTree | null;
    handle(contact: string, action: MessagesTreeAction, host: ChatTreesHost): void;
    /** 名单搜索框有字时临时跟踪全部有聊天的 Bot，清空后回到持久化展开态。画着两份名单时各搜各的，按 `surface` 分开记。 */
    setSearchQuery(query: string, surface?: string): void;
    /** 哪一份名单只看着这一位（会话枢纽的窄轨）：她收着也照样跟着聊天与活，不改记住的展开状态；null 是不只看谁。 */
    setFocus(contact: string | null, surface: string): void;
    dispose(): void;
}

/** 消息视图里的名单。 */
const MAIN_SURFACE = "messages";

export function createChatTrees(deps: ChatTreesDeps): ChatTrees {
    const scope: EffectScope = effectScope(true);
    const {t, views} = deps;
    return scope.run(() => {
        const open = ref<ReadonlySet<string>>(new Set());
        const openChats = ref<ReadonlySet<string>>(new Set());
        const openFiles = ref<ReadonlySet<string>>(new Set());
        const openMemories = ref<ReadonlySet<string>>(new Set());
        /**
         * 正在搜的名单：词，与搜索期间用户手动切换某 Bot 展开、收起的临时覆盖。换词或清空后覆盖作废，不污染持久化展开态（B3）。
         */
        const searches = ref<ReadonlyMap<string, {readonly needle: string; readonly open: ReadonlyMap<string, boolean>}>>(new Map());
        const focuses = ref<ReadonlyMap<string, string>>(new Map());
        /** 要跟着聊天与活的：展开着的，加上被只看着的。 */
        const watched = computed(() => new Set([...open.value, ...focuses.value.values()]));
        const creating = ref<ReadonlySet<string>>(new Set());
        const problems = ref<ReadonlyMap<string, string>>(new Map());
        let disposed = false;

        /** 在异步读回持久化状态之前，用户已经手动改过的项不让旧快照盖掉。 */
        const touchedBots = new Set<string>();
        const touchedChats = new Set<string>();
        const touchedFiles = new Set<string>();
        const touchedMemories = new Set<string>();

        const put = (set: ReadonlySet<string>, key: string, present: boolean): ReadonlySet<string> => {
            const next = new Set(set);
            if (present) next.add(key);
            else next.delete(key);
            return next;
        };
        const persist = (): void => {
            deps.storage?.write({
                bots: [...open.value],
                chats: [...openChats.value],
                files: [...openFiles.value],
                memories: [...openMemories.value],
            });
        };
        const mergeRestored = (current: ReadonlySet<string>, restored: readonly string[], touched: ReadonlySet<string>): ReadonlySet<string> => {
            const next = new Set(current);
            for (const item of restored) if (!touched.has(item)) next.add(item);
            return next;
        };
        if (deps.storage !== undefined) {
            void deps.storage.read().then((saved) => {
                if (disposed || saved === null) return;
                if (saved.bots.length > 0) open.value = mergeRestored(open.value, saved.bots, touchedBots);
                if (saved.chats.length > 0) openChats.value = mergeRestored(openChats.value, saved.chats, touchedChats);
                if (saved.files.length > 0) openFiles.value = mergeRestored(openFiles.value, saved.files, touchedFiles);
                if (saved.memories.length > 0) openMemories.value = mergeRestored(openMemories.value, saved.memories, touchedMemories);
            }).catch(() => undefined);
        }

        const setProblem = (key: string, text: string | null): void => {
            const next = new Map(problems.value);
            if (text === null) next.delete(key);
            else next.set(key, text);
            problems.value = next;
        };

        const find = (key: string): {readonly plugin: string; readonly provider: OwnerProvider; readonly id: string} | null => {
            for (const {plugin, provider} of deps.providers()) {
                const contact = provider.contacts.value.find((candidate) => contactKey({plugin, id: candidate.id}) === key);
                if (contact !== undefined) return {plugin, provider, id: contact.id};
            }
            return null;
        };

        const allChattyKeys = (): string[] => deps.providers().flatMap(({plugin, provider}) => (provider.chatty ? provider.contacts.value.map((contact) => contactKey({plugin, id: contact.id})) : []));

        // 展开着的联系人（或正在搜索聊天时全部有聊天的联系人）：跟着它的聊天，借展开着的那几场的树。同一批根按内容比，聊天的未读变了不重借。
        const following = new Map<string, () => void>();
        watch(() => {
            const keys = new Set<string>();
            for (const key of watched.value) if (find(key)?.provider.chatty === true) keys.add(key);
            if (searches.value.size > 0) for (const key of allChattyKeys()) keys.add(key);
            return [...keys].sort().join("\n");
        }, (joined) => {
            const wanted = new Set(joined === "" ? [] : joined.split("\n"));
            for (const [key, stop] of [...following]) {
                if (wanted.has(key)) continue;
                stop();
                following.delete(key);
            }
            for (const key of wanted) {
                const found = find(key);
                if (found !== null && !following.has(key)) following.set(key, found.provider.chats.follow(found.id));
            }
        }, {immediate: true});
        const roots = computed(() => [...watched.value].flatMap((key) => {
            const found = find(key);
            return found === null ? [] : found.provider.chats.of(found.id).items.map((chat) => chat.sessionId);
        }).join("\n"));
        const borrowed = new Map<string, () => void>();
        watch(roots, (joined) => {
            const wanted = new Set(joined === "" ? [] : joined.split("\n"));
            for (const [root, release] of [...borrowed]) {
                if (wanted.has(root)) continue;
                release();
                borrowed.delete(root);
            }
            for (const root of wanted) if (!borrowed.has(root)) borrowed.set(root, deps.trees.borrow(root));
        }, {immediate: true});
        // 没成的原因：展开着的几场里算到时取。
        watch(() => [...borrowed.keys()].flatMap((root) => {
            const items = deps.trees.trees.value.get(root)?.items;
            return items == null ? [] : worksOf(root, items);
        }), (works) => views.load(works));

        // 人设与记忆已统一迁入面板头“记忆与文件”页签（C1），名单树不再在底部重复订阅与展示“人设与记忆”行。
        const memories = createMemoryLists({files: deps.files, failedText: (code) => t("conversation.chats.memoryFailed", {code})});

        const chatView = (chat: OwnerChat): MessagesChat => {
            const items = deps.trees.trees.value.get(chat.sessionId)?.items ?? null;
            return {
                sessionId: chat.sessionId,
                main: chat.main,
                title: chatTitle(chat, t),
                at: chat.at,
                unread: chat.unread,
                activity: chat.activity,
                unavailable: chat.unavailable,
                works: items === null ? null : worksOf(chat.sessionId, items).map(views.view),
                open: openChats.value.has(chat.sessionId),
            };
        };

        async function create(key: string, host: ChatTreesHost): Promise<void> {
            const found = find(key);
            if (found === null || creating.value.has(key)) return;
            creating.value = put(creating.value, key, true);
            setProblem(key, null);
            const created = await found.provider.chats.create(found.id);
            creating.value = put(creating.value, key, false);
            if (created.ok) {
                // 新开聊天后把该 Bot 展开，用户能立刻在树里看到新聊天。
                if (!open.value.has(key)) {
                    touchedBots.add(key);
                    open.value = put(open.value, key, true);
                    persist();
                }
                host.openChat(created.sessionId);
            } else {
                setProblem(key, created.message);
            }
        }
        async function rename(key: string, sessionId: string, title: string): Promise<void> {
            setProblem(key, null);
            const renamed = await deps.remote.setTitle({sessionId, commandId: deps.newId(), title});
            if (!renamed.ok) setProblem(key, t("conversation.chats.renameFailed", {code: renamed.code}));
        }
        async function remove(key: string, sessionId: string, settled: (problem: string | null) => void, host: ChatTreesHost): Promise<void> {
            const found = find(key);
            const chat = found?.provider.chats.of(found.id).items.find((item) => item.sessionId === sessionId);
            // 途中没了（别的窗口先删了、bot 被删了）：要的结果已经是这样。
            if (found === null || chat === undefined) {
                settled(null);
                return;
            }
            const removed = await found.provider.chats.remove(found.id, chat.id);
            if (!removed.ok) {
                settled(removed.message);
                return;
            }
            if (openChats.value.has(sessionId)) {
                touchedChats.add(sessionId);
                openChats.value = put(openChats.value, sessionId, false);
                persist();
            }
            settled(null);
            host.chatRemoved(key, sessionId);
        }

        return {
            treeOf: (plugin, provider, contact, surface = MAIN_SURFACE) => {
                if (!provider.chatty) return null;
                const key = contactKey({plugin, id: contact.id});
                const isOpen = open.value.has(key) || focuses.value.get(surface) === key;
                const search = searches.value.get(surface);
                const needle = search?.needle ?? "";
                // 收着且不在搜索时不读聊天：名单每次重画不必把每个联系人的树都算一遍。
                if (!isOpen && needle === "") return {open: false, state: {kind: "loading"}, chats: [], creating: false, problem: null, files: null};
                const {state, items} = provider.chats.of(contact.id);
                const allChats = items.map(chatView);
                // 搜索期间：命中 Bot 名本身时保留全量聊天与原展开态（可手动切换）；仅靠聊天标题命中时默认自动展开，且点箭头可临时收起（B3）。
                if (needle !== "") {
                    const botNameMatches = contact.name.toLocaleLowerCase().includes(needle);
                    const override = search?.open.get(key);
                    const resolvedChats = botNameMatches
                        ? allChats
                        : allChats.filter((chat) => chat.title.toLocaleLowerCase().includes(needle));
                    const resolvedOpen = botNameMatches
                        ? (override ?? isOpen)
                        : (resolvedChats.length > 0 ? (override ?? true) : false);
                    return {
                        open: resolvedOpen,
                        state: state.kind === "failed" ? {kind: "failed", message: t("conversation.chats.failed", {code: state.code})} : state,
                        chats: resolvedChats,
                        creating: creating.value.has(key),
                        problem: problems.value.get(key) ?? null,
                        files: null,
                    };
                }
                return {
                    open: true,
                    state: state.kind === "failed" ? {kind: "failed", message: t("conversation.chats.failed", {code: state.code})} : state,
                    chats: allChats,
                    creating: creating.value.has(key),
                    problem: problems.value.get(key) ?? null,
                    // C1：人设与记忆统一由面板头“记忆与文件”页签承接，名单树底部不再重复显示。
                    files: null,
                };
            },
            handle: (key, action, host) => {
                switch (action.type) {
                    case "tree.toggle": {
                        const surface = host.surface ?? MAIN_SURFACE;
                        const search = searches.value.get(surface);
                        if (search !== undefined) {
                            searches.value = new Map(searches.value).set(surface, {...search, open: new Map(search.open).set(key, action.open)});
                            if (!action.open) setProblem(key, null);
                            return;
                        }
                        touchedBots.add(key);
                        open.value = put(open.value, key, action.open);
                        if (!action.open) setProblem(key, null);
                        persist();
                        return;
                    }
                    case "tree.retry": {
                        const found = find(key);
                        found?.provider.chats.reload(found.id);
                        return;
                    }
                    case "chat.open":
                        host.openChat(action.sessionId);
                        return;
                    case "chat.toggle":
                        touchedChats.add(action.sessionId);
                        openChats.value = put(openChats.value, action.sessionId, action.open);
                        persist();
                        return;
                    case "chat.create":
                        void create(key, host);
                        return;
                    case "chat.rename":
                        void rename(key, action.sessionId, action.title);
                        return;
                    case "chat.remove":
                        void remove(key, action.sessionId, action.settled, host);
                        return;
                    case "work.show":
                        host.showWork(key, action.sessionId, action.id);
                        return;
                    case "work.stop":
                        host.stopWork(action.sessionId, action.id);
                        return;
                    case "files.toggle":
                        touchedFiles.add(key);
                        openFiles.value = put(openFiles.value, key, action.open);
                        persist();
                        return;
                    case "files.open": {
                        const found = find(key);
                        const files = found?.provider.files(found.id) ?? null;
                        if (files !== null) host.openFile(action.file, files[action.file]);
                        return;
                    }
                    case "memory.toggle":
                        touchedMemories.add(key);
                        openMemories.value = put(openMemories.value, key, action.open);
                        persist();
                        return;
                    case "memory.retry": {
                        const found = find(key);
                        const address = found?.provider.files(found.id)?.memories ?? null;
                        if (address !== null) memories.reload(address);
                        return;
                    }
                    case "memory.open": {
                        const found = find(key);
                        const address = found?.provider.files(found.id)?.memories ?? null;
                        if (address !== null) host.openFile("memory-file", `${address}/${action.path}`);
                        return;
                    }
                }
            },
            setSearchQuery: (query, surface = MAIN_SURFACE) => {
                const needle = query.trim().toLocaleLowerCase();
                if (needle === (searches.value.get(surface)?.needle ?? "")) return;
                const next = new Map(searches.value);
                if (needle === "") next.delete(surface);
                else next.set(surface, {needle, open: new Map()});
                searches.value = next;
            },
            setFocus: (contact, surface) => {
                if ((focuses.value.get(surface) ?? null) === contact) return;
                const next = new Map(focuses.value);
                if (contact === null) next.delete(surface);
                else next.set(surface, contact);
                focuses.value = next;
            },
            dispose: () => {
                disposed = true;
                for (const stop of [...following.values(), ...borrowed.values()]) stop();
                following.clear();
                borrowed.clear();
                memories.dispose();
                scope.stop();
            },
        };
    })!;
}
