/** 对话在右栏顶头里写谁（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：正在说话的 Bot、没有归属的会话、等处理的件数。 */

import {describe, expect, it} from "bun:test";

import {conversationFace} from "./entry-face";

type Providers = Parameters<typeof conversationFace>[0];
type Contact = Providers[number]["provider"]["contacts"]["value"][number];

const contact = (id: string, name: string, over: Partial<Contact> = {}): Contact => ({id, name, avatar: `/${id}.png`, sessionId: `s-${id}`, ...over}) as Contact;
const providers = (...contacts: Contact[]): Providers => [{plugin: "nbook.bots", provider: {contacts: {value: contacts}} as unknown as Providers[number]["provider"]}];
const LIST = providers(contact("xl", "星璃"), contact("mo", "墨"));

describe("conversationFace", () => {
    it("写正在说话的 Bot；还没打开会话时写名单上的第一位", () => {
        expect(conversationFace(LIST, {plugin: "nbook.bots", id: "mo"}, "随便", [])).toEqual({title: "墨", avatar: "/mo.png", waiting: 0});
        expect(conversationFace(LIST, null, null, [])).toMatchObject({title: "星璃"});
    });

    it("没有归属的会话写它的标题；一位联系人都没有时交给视图的声明标题", () => {
        expect(conversationFace(LIST, null, "帮我理一下第三章", [])).toEqual({title: "帮我理一下第三章", avatar: null, waiting: 0});
        expect(conversationFace([], null, null, [])).toBeNull();
    });

    it("件数只算等处理的，归属插件的合计与活动条目是同一批事，不相加", () => {
        const items = [{root: "s-xl", state: "waiting"}, {root: "s-xl", state: "running"}, {root: "s-mo", state: "waiting"}] as Parameters<typeof conversationFace>[3];
        const owner = {plugin: "nbook.bots", id: "xl"};
        expect(conversationFace(LIST, owner, null, items)?.waiting).toBe(1);
        const counted = providers(contact("xl", "星璃", {chats: {waiting: 3}} as Partial<Contact>));
        expect(conversationFace(counted, owner, null, items)?.waiting).toBe(3);
    });
});
