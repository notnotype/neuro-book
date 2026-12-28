/**
 * 顶栏 Bot 等待状态点（docs/specs/agent/conversation.md，docs/specs/bots/view.md）：
 * 从全部归属插件联系人中找出第一个正在等你处理、且此刻不在屏幕上的 Bot（按联系人顺序），供顶栏状态点点亮与点击切换。
 */

import {effectScope, watch} from "vue";

import type {ActivityItem} from "../shared/remote";
import {contactKey} from "./contact-opener";
import {orderContacts} from "./contact-order";
import type {OwnerProvider} from "./owner-providers";

export interface WaitingOtherBot {
    readonly plugin: string;
    readonly contactId: string;
    readonly key: string;
    readonly sessionId: string | null;
}

/** 找出第一个正在等你处理、且此刻不在屏幕上的 Bot（按联系人顺序）。 */
export function selectWaitingOtherBot(
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[],
    items: readonly ActivityItem[],
    visible: ReadonlySet<string>,
): WaitingOtherBot | null {
    for (const {plugin, provider} of providers) {
        for (const contact of orderContacts(provider.contacts.value)) {
            const key = contactKey({plugin, id: contact.id});
            if (visible.has(key)) continue;
            if (contact.sessionId !== null && items.some((entry) => entry.root === contact.sessionId && entry.state === "waiting")) {
                return {plugin, contactId: contact.id, key, sessionId: contact.sessionId};
            }
            if (provider.chatty) {
                const waitingChat = provider.chats.of(contact.id).items.find((chat) => chat.activity === "waiting" || items.some((entry) => entry.root === chat.sessionId && entry.state === "waiting"));
                if (waitingChat !== undefined) return {plugin, contactId: contact.id, key, sessionId: waitingChat.sessionId};
            }
            // 刷新后尚未展开过该 Bot 的聊天清单时，`chats.of` 还在 loading/空数组；用归属插件已汇总好的 `chats.waiting` 照常点亮顶栏状态点。
            if ((contact.chats?.waiting ?? 0) > 0) {
                return {plugin, contactId: contact.id, key, sessionId: null};
            }
        }
    }
    return null;
}

/**
 * 点顶栏状态点时若目标 Bot 的聊天清单尚未展开过（`sessionId === null`），临时 follow 它的聊天清单待就绪后定位到正在等你的具体那一场；
 * 超时或读不到时交回 null，由调用方退回 `openContact`。
 */
export function resolveWaitingChatSession(
    provider: OwnerProvider,
    contactId: string,
    items: () => readonly ActivityItem[],
    timeoutMs = 1_500,
): Promise<string | null> {
    if (!provider.chatty) return Promise.resolve(null);
    return new Promise((resolve) => {
        const scope = effectScope();
        let stopFollow: (() => void) | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let settled = false;
        const finish = (sessionId: string | null): void => {
            if (settled) return;
            settled = true;
            if (timer !== null) clearTimeout(timer);
            stopFollow?.();
            scope.stop();
            resolve(sessionId);
        };
        const pick = (): string | null => {
            const list = provider.chats.of(contactId);
            const active = items();
            const found = list.items.find((chat) => chat.activity === "waiting" || active.some((entry) => entry.root === chat.sessionId && entry.state === "waiting"));
            return found?.sessionId ?? null;
        };
        stopFollow = provider.chats.follow(contactId);
        scope.run(() => {
            watch(() => provider.chats.of(contactId), (list) => {
                const hit = pick();
                if (hit !== null) {
                    finish(hit);
                    return;
                }
                if (list.state.kind !== "loading") finish(null);
            }, {immediate: true});
        });
        if (!settled) timer = setTimeout(() => finish(pick()), timeoutMs);
    });
}
