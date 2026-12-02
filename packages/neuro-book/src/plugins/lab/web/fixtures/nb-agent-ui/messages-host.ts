/**
 * Lab 里替宿主排联系人：组件不排序，按宿主交来的次序画（AgentMessagesList.md 的“不支持”），场景要看置顶之后的换位、焦点与过渡，
 * 就由夹具像宿主那样排好再交。排序用产品里的那一份（agent/web/contact-order.ts），这里只补宿主手里本来就有的“归属插件交出的次序”。
 */

import type {MessagesContact} from "@notnotype/nb-agent-ui";

import {orderContacts as displayOrder} from "nbook/plugins/agent/web/contact-order";

/**
 * 按显示次序排一段联系人。`pluginOrder` 是归属插件交出的次序（联系人 key）：先按它排回交出的次序，再交给产品的排序。
 */
export function orderContacts(contacts: readonly MessagesContact[], pluginOrder: readonly string[]): MessagesContact[] {
    const handedOver = [...contacts].sort((left, right) => pluginOrder.indexOf(left.key) - pluginOrder.indexOf(right.key));
    return displayOrder(handedOver.map((contact) => ({...contact, pinnedAt: contact.pinnedAt ?? null})));
}

/**
 * 从样本反推归属插件交出的次序。样本按显示次序写，显示次序里没有 `last`、没置顶的那几个是倒着排的（第 3 条），倒回来；
 * 其余的保持样本次序。这样样本本身排一遍不变，置顶或回话之后别的联系人不会无故换位。
 */
export function pluginOrderOf(displayed: readonly MessagesContact[]): string[] {
    const silent = displayed.filter((contact) => contact.last === null && (contact.pinnedAt === null || contact.pinnedAt === undefined));
    return [...displayed.filter((contact) => !silent.includes(contact)), ...silent.reverse()].map((contact) => contact.key);
}

/** 宿主调置顶之后推回来的联系人：置顶的给一个比已有的都大的置顶值（后置顶的在上），取消的置空。 */
export function withPinned(contacts: readonly MessagesContact[], key: string, pinned: boolean): MessagesContact[] {
    const top = Math.max(0, ...contacts.map((contact) => contact.pinnedAt ?? 0));
    return contacts.map((contact) => (contact.key === key ? {...contact, pinnedAt: pinned ? top + 1 : null} : contact));
}

/** 某个联系人回了话：`last` 换成新的一句（比已有的都晚），未读加一。 */
export function withReply(contacts: readonly MessagesContact[], key: string, text: string): MessagesContact[] {
    const latest = Math.max(0, ...contacts.map((contact) => contact.last?.at ?? 0));
    return contacts.map((contact) => (contact.key === key ? {...contact, unread: (contact.unread ?? 0) + 1, last: {text, at: latest + 60_000}} : contact));
}
