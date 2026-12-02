/**
 * Lab 里替宿主排联系人：组件不排序，按宿主交来的次序画（AgentMessagesList.md 的“不支持”），场景要看置顶之后的换位、焦点与过渡，
 * 就由夹具照 docs/specs/agent/conversation.md 输出 53 的“显示次序”排好再交。产品里排序的是宿主，规则改了这里跟着改。
 */

import type {MessagesContact} from "@notnotype/nb-agent-ui";

/**
 * 按显示次序排一段联系人。`pluginOrder` 是归属插件交出的次序（联系人 key），排在规则 3、4 里用；场景里就是样本写的次序。
 */
export function orderContacts(contacts: readonly MessagesContact[], pluginOrder: readonly string[]): MessagesContact[] {
    const rank = (contact: MessagesContact) => pluginOrder.indexOf(contact.key);
    const pinned = contacts.filter((contact) => contact.pinnedAt !== null && contact.pinnedAt !== undefined)
        .sort((left, right) => (right.pinnedAt! - left.pinnedAt!) || (rank(left) - rank(right)));
    const rest = contacts.filter((contact) => !pinned.includes(contact));
    const talked = rest.filter((contact) => contact.last !== null)
        .sort((left, right) => (right.last!.at - left.last!.at) || (rank(left) - rank(right)));
    const silent = rest.filter((contact) => contact.last === null).sort((left, right) => rank(right) - rank(left));
    return [...pinned, ...talked, ...silent];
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
