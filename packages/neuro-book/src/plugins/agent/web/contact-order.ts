/**
 * 联系人的显示次序（agent/conversation.md 输出 53“显示次序”）：bot 一页的列表、侧轨的 bot 一组与状态栏找“第一个有未读的”都用它，
 * 段内排，段的先后按提供者表。归属插件交出的次序是建的先后（bots/view.md 输出 2），这里不改它，交回新数组。
 *
 * 规则写在 Spec，这里只记两处取舍：没有 `last` 的按交出次序倒排（交出次序是建的先后，所以新建的在前）；其余相等时按交出次序，排序稳定，
 * 几个窗口拿到同一份数据排出同一个次序。
 */

export interface Orderable {
    readonly pinnedAt: number | null;
    readonly last: {readonly at: number} | null;
}

/** 0：置顶；1：有最后一条消息；2：还没有。 */
const group = (item: Orderable): 0 | 1 | 2 => (item.pinnedAt !== null ? 0 : item.last !== null ? 1 : 2);

export function orderContacts<T extends Orderable>(items: readonly T[]): T[] {
    return items
        .map((item, index) => ({item, index}))
        .sort((left, right) => {
            const a = group(left.item);
            const b = group(right.item);
            if (a !== b) return a - b;
            if (a === 0) return right.item.pinnedAt! - left.item.pinnedAt! || left.index - right.index;
            if (a === 1) return right.item.last!.at - left.item.last!.at || left.index - right.index;
            return right.index - left.index;
        })
        .map(({item}) => item);
}

/**
 * 状态栏“N 条新消息”点进去打开谁（输出 53）：按提供者表的次序、段内按显示次序，第一个有未读、已经有主对话的联系人的会话；与用户在列表里
 * 看到的“第一个”一致。没有为 null。
 */
export function firstUnreadSession(providers: readonly {readonly provider: {readonly contacts: {readonly value: readonly (Orderable & {readonly unread: number | null; readonly sessionId: string | null})[]}}}[]): string | null {
    for (const {provider} of providers) {
        const contact = orderContacts(provider.contacts.value).find((candidate) => (candidate.unread ?? 0) > 0 && candidate.sessionId !== null);
        if (contact !== undefined) return contact.sessionId;
    }
    return null;
}
