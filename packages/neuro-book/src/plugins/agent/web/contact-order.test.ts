/**
 * 联系人的显示次序（agent/conversation.md 输出 53“显示次序”）：交出次序是建的先后（bots/view.md 输出 2）。
 */

import {describe, expect, it} from "bun:test";

import {firstUnreadSession, orderContacts} from "./contact-order";

type Item = {readonly id: string; readonly pinnedAt: number | null; readonly last: {readonly at: number} | null};
const item = (id: string, pinnedAt: number | null, at: number | null): Item => ({id, pinnedAt, last: at === null ? null : {at}});
const ids = (items: readonly Item[]): string[] => orderContacts(items).map((entry) => entry.id);

describe("显示次序", () => {
    it("置顶的在前、后置顶的在上，不看最后一条消息；其余按最后一条消息的时间从新到旧；没有消息的在最后", () => {
        expect(ids([item("a", null, 50), item("b", 1, 10), item("c", null, null), item("d", 2, null), item("e", null, 90)])).toEqual(["d", "b", "e", "a", "c"]);
    });

    it("都没有消息、没置顶（启动时未读还没数完）：新建的在前", () => {
        expect(ids([item("lyra", null, null), item("nova", null, null), item("vega", null, null)])).toEqual(["vega", "nova", "lyra"]);
    });

    it("bot 回了话就排到没置顶的最前；置顶的不随消息变", () => {
        const before = [item("lyra", null, 10), item("nova", 3, 20), item("vega", null, 30)];
        expect(ids(before)).toEqual(["nova", "vega", "lyra"]);
        expect(ids([item("lyra", null, 40), item("nova", 3, 20), item("vega", null, 30)])).toEqual(["nova", "lyra", "vega"]);
        expect(ids([item("lyra", null, 10), item("nova", 3, 99), item("vega", null, 30)])).toEqual(["nova", "vega", "lyra"]);
    });

    it("置顶值或时间相等时按交出次序（稳定）；不改交进来的数组", () => {
        const items = [item("a", null, 5), item("b", null, 5), item("c", 7, null), item("d", 7, 1)];
        expect(ids(items)).toEqual(["c", "d", "a", "b"]);
        expect(items.map((entry) => entry.id)).toEqual(["a", "b", "c", "d"]);
    });
});

describe("状态栏打开第一个有未读的", () => {
    type Contact = Item & {readonly unread: number | null; readonly sessionId: string | null};
    const contact = (id: string, pinnedAt: number | null, at: number | null, unread: number | null, sessionId: string | null = `bot-${id}`): Contact => ({...item(id, pinnedAt, at), unread, sessionId});
    const table = (...sections: Contact[][]) => sections.map((contacts) => ({provider: {contacts: {value: contacts}}}));

    it("按显示次序找：交出次序在前的有未读，但置顶的、最近回话的排在它前面且也有未读时打开后者；没有主对话的跳过", () => {
        expect(firstUnreadSession(table([contact("lyra", null, 10, 2), contact("nova", 4, null, 1)]))).toBe("bot-nova");
        expect(firstUnreadSession(table([contact("lyra", null, 10, 2), contact("nova", null, 20, 1)]))).toBe("bot-nova");
        expect(firstUnreadSession(table([contact("lyra", null, 10, 2), contact("nova", 4, null, 1, null)]))).toBe("bot-lyra");
    });

    it("段的先后按提供者表；都没有未读为 null", () => {
        expect(firstUnreadSession(table([contact("a", null, 1, 0)], [contact("b", 9, null, 3)], [contact("c", null, 5, 1)]))).toBe("bot-b");
        expect(firstUnreadSession(table([contact("a", null, 1, 0), contact("b", null, null, null)]))).toBeNull();
    });
});
