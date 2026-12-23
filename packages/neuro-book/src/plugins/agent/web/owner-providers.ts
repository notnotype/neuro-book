/**
 * 归属插件的提供者经句柄用（agent/conversation.md 输出 53）：每次读联系人、打开、记看到、置顶都在那一刻取实现。运行时合同：停止或撤回之后
 * 句柄不再交出实现，接收者不得缓存实现绕过门禁（nb-runtime 的 `ContributionHandle`）。归属插件停止到撤回回调之间读到的是空的；
 * 打开或置顶在途时它停了，结果作废。
 *
 * 这里也是消息视图接收提供者的边界：提供者不一定是 `nbook.bots`（手写清单也能交实现，t30 设计审查第 10 条），缺的 `pinnedAt` 在这里归一成
 * null，没有 `setPinned` 的不能置顶（`pinnable` 为假，消息视图不出入口）。
 */

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import type {OwnedChat, OwnerChats, OwnerContact, OwnerFiles, OwnerPreset, OwnerReminder, SessionOwnerProvider} from "../shared/contracts";

/** 交给消息视图的联系人：`pinnedAt` 必有。 */
export type ShownContact = OwnerContact & {readonly pinnedAt: number | null};

export type PinResult = {readonly ok: true} | {readonly ok: false; readonly code: string};

/** 经过门禁与归一的提供者。 */
export interface OwnerProvider extends SessionOwnerProvider {
    readonly contacts: {readonly value: readonly ShownContact[]};
    /** 此刻的实现有没有 `setPinned`；停了为假。 */
    readonly pinnable: boolean;
    /** 此刻的提醒；提供者停了或没有这个口子时是空的。 */
    reminders(chat: OwnedChat): readonly OwnerReminder[];
    /** 这一场“看到”的位置：提供者没有这个口子时，主对话取联系人的 `seenSeq`，别的场为 null。 */
    seenOf(chat: OwnedChat): number | null;
    /** 不能置顶时交回 `unsupported`，停了交回 `provider-stopped`。 */
    setPinned(id: string, pinned: boolean): Promise<PinResult>;
    /** 此刻的实现能不能添联系人（`presets` 与 `create` 都有）；停了为假。 */
    readonly creatable: boolean;
    /** 不能添时交回 `unsupported`，停了交回 `provider-stopped`。 */
    presets(): Promise<{readonly ok: true; readonly items: readonly OwnerPreset[]} | {readonly ok: false; readonly code: string}>;
    create(presetId: string): Promise<{readonly ok: true; readonly id: string} | {readonly ok: false; readonly code: string}>;
    /** 此刻的实现有没有几场聊天；停了为假。 */
    readonly chatty: boolean;
    /** 没有这个口子或停了：读到空的、`loading`，新开与删除得 `unsupported` 或 `provider-stopped`（`message` 写码）。 */
    readonly chats: OwnerChats;
    /** 没有这个口子或停了为 null。 */
    files(ownerId: string): OwnerFiles | null;
}

/**
 * 归一过的列表按提供者交出的那份数组记住：同一份输入交回同一份输出，读联系人的计算不因归一而每次都算变了。提供者交出新数组（`botsChanged`
 * 推来新列表）时重算。
 */
const shown = new WeakMap<readonly OwnerContact[], readonly ShownContact[]>();

function normalized(contacts: readonly OwnerContact[]): readonly ShownContact[] {
    if (contacts.every((contact) => contact.pinnedAt !== undefined)) return contacts as readonly ShownContact[];
    let mapped = shown.get(contacts);
    if (mapped === undefined) {
        mapped = contacts.map((contact) => ({...contact, pinnedAt: contact.pinnedAt ?? null}));
        shown.set(contacts, mapped);
    }
    return mapped;
}

export function gatedProvider(handle: Pick<ContributionHandle<unknown, SessionOwnerProvider>, "published" | "implementation">): OwnerProvider {
    const current = (): SessionOwnerProvider | null => (handle.published ? handle.implementation() : null);
    const refused = (code: string): {readonly ok: false; readonly code: string; readonly message: string} => ({ok: false, code, message: code});
    /** 新开与删除：没有口子、停了、在途时停了都不算成。 */
    const throughChats = async <T extends {readonly ok: true}>(run: (chats: OwnerChats) => Promise<T | {readonly ok: false; readonly code: string; readonly message: string}>): Promise<T | {readonly ok: false; readonly code: string; readonly message: string}> => {
        const provider = current();
        if (provider === null) return refused("provider-stopped");
        if (provider.chats === undefined) return refused("unsupported");
        const result = await run(provider.chats);
        return handle.published ? result : refused("provider-stopped");
    };
    return {
        get chatty() {
            return current()?.chats !== undefined;
        },
        chats: {
            follow: (ownerId) => current()?.chats?.follow(ownerId) ?? (() => undefined),
            of: (ownerId) => current()?.chats?.of(ownerId) ?? {state: {kind: "loading"}, items: []},
            reload: (ownerId) => current()?.chats?.reload(ownerId),
            create: (ownerId) => throughChats((chats) => chats.create(ownerId)),
            remove: (ownerId, chatId) => throughChats((chats) => chats.remove(ownerId, chatId)),
        },
        files: (ownerId) => current()?.files?.(ownerId) ?? null,
        contacts: {get value() {
            const provider = current();
            return provider === null ? [] : normalized(provider.contacts.value);
        }},
        state: {get value() {
            return current()?.state.value ?? {kind: "loading" as const};
        }},
        get pinnable() {
            return current()?.setPinned !== undefined;
        },
        reload: () => current()?.reload(),
        reminders: (chat) => current()?.reminders?.(chat) ?? [],
        open: async (id, sessionId) => {
            const provider = current();
            if (provider === null) return {ok: false, code: "provider-stopped"};
            const opened = await provider.open(id, sessionId);
            return handle.published ? opened : {ok: false, code: "provider-stopped"};
        },
        seen: (chat, seq) => current()?.seen(chat, seq),
        seenOf: (chat) => {
            const provider = current();
            if (provider === null) return null;
            if (provider.seenOf !== undefined) return provider.seenOf(chat);
            const contact = provider.contacts.value.find((candidate) => candidate.id === chat.ownerId);
            return contact !== undefined && contact.sessionId === chat.sessionId ? contact.seenSeq : null;
        },
        setPinned: async (id, pinned) => {
            const provider = current();
            if (provider === null) return {ok: false, code: "provider-stopped"};
            if (provider.setPinned === undefined) return {ok: false, code: "unsupported"};
            const result = await provider.setPinned(id, pinned);
            return handle.published ? result : {ok: false, code: "provider-stopped"};
        },
        get creatable() {
            const provider = current();
            return provider?.presets !== undefined && provider.create !== undefined;
        },
        presets: async () => {
            const provider = current();
            if (provider === null) return {ok: false, code: "provider-stopped"};
            if (provider.presets === undefined || provider.create === undefined) return {ok: false, code: "unsupported"};
            const result = await provider.presets();
            return handle.published ? result : {ok: false, code: "provider-stopped"};
        },
        create: async (presetId) => {
            const provider = current();
            if (provider === null) return {ok: false, code: "provider-stopped"};
            if (provider.presets === undefined || provider.create === undefined) return {ok: false, code: "unsupported"};
            const result = await provider.create(presetId);
            return handle.published ? result : {ok: false, code: "provider-stopped"};
        },
    };
}
