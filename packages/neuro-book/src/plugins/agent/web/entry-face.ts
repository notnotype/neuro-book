/** 对话在右栏顶头里写成什么（docs/specs/agent/conversation.md，docs/specs/workbench/views.md 输出 17）：此刻在和谁说话、几件事等用户处理。纯计算。 */

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import type {ActivityItem} from "../shared/remote";
import {contactKey} from "./contact-opener";
import {orderContacts} from "./contact-order";
import type {OwnerProvider} from "./owner-providers";

export interface ConversationFace {
    readonly title: string;
    readonly avatar: string | null;
    readonly waiting: number;
}

/**
 * `sessionTitle`：开着一场没有归属的会话时它的标题；没有打开会话是 null，这时写名单上的第一位（和 Agent 景自动打开的是同一位）。
 * 一位联系人都没有时交回 null，顶头写视图自己的标题。
 */
export function conversationFace(
    providers: readonly {readonly plugin: string; readonly provider: Pick<OwnerProvider, "contacts">}[],
    owner: SessionOwner | null,
    sessionTitle: string | null,
    items: readonly Pick<ActivityItem, "root" | "state">[],
): ConversationFace | null {
    const contacts = providers.flatMap(({plugin, provider}) => orderContacts(provider.contacts.value).map((contact) => ({key: contactKey({plugin, id: contact.id}), contact})));
    const found = owner === null ? undefined : contacts.find(({key}) => key === contactKey(owner));
    if (found === undefined && sessionTitle !== null) return {title: sessionTitle, avatar: null, waiting: 0};
    const contact = (found ?? contacts[0])?.contact;
    if (contact === undefined) return null;
    // 归属插件的合计含副聊天，活动条目来得更快：两个都是同一批事，取大的，不相加。
    const active = contact.sessionId === null ? 0 : items.filter((item) => item.root === contact.sessionId && item.state === "waiting").length;
    return {title: contact.name, avatar: contact.avatar ?? null, waiting: Math.max(contact.chats?.waiting ?? 0, active)};
}
