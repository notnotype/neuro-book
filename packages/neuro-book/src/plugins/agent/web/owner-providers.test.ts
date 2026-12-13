/**
 * 经句柄用归属插件的提供者（agent/conversation.md 输出 53）：句柄是只实现 `published` 与 `implementation()` 的替身，门禁同运行时合同
 * （停止后 `implementation()` 抛错）；真实宿主里的发布与撤回由 e2e bots-chat 走过。
 */

import {describe, expect, it} from "bun:test";
import {shallowRef} from "vue";

import type {SessionOwnerProvider} from "../shared/contracts";
import {gatedProvider} from "./owner-providers";

function handleOf(provider: SessionOwnerProvider) {
    const handle = {
        published: true,
        implementation: () => {
            if (!handle.published) throw new Error("plugin-stopped");
            return provider;
        },
    };
    return handle;
}

describe("经句柄用提供者", () => {
    it("停了之后读不到联系人、不记看到；打开在途时停了，结果作废", async () => {
        const seen: [string, number][] = [];
        let finish!: (value: {ok: true; sessionId: string}) => void;
        const provider: SessionOwnerProvider = {
            contacts: shallowRef([{id: "lyra", name: "星璃", unread: 3, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null}]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: () => new Promise((resolve) => {
                finish = resolve;
            }),
            seen: (id, seq) => void seen.push([id, seq]),
        };
        const handle = handleOf(provider);
        const gated = gatedProvider(handle);
        expect(gated.contacts.value.map((contact) => contact.unread)).toEqual([3]);
        const opening = gated.open("lyra");
        handle.published = false;
        finish({ok: true, sessionId: "bot-lyra"});
        expect(await opening).toEqual({ok: false, code: "provider-stopped"});
        expect(gated.contacts.value).toEqual([]);
        expect(gated.state.value).toEqual({kind: "loading"});
        gated.seen("lyra", 5);
        expect(seen).toEqual([]);
        expect(await gated.open("lyra")).toEqual({ok: false, code: "provider-stopped"});
    });

    it("还发布着时联系人的原因与 open 的不能用失败原样交给消息视图（bots/view.md 输出 2、3）", async () => {
        const reason = "找不到岗位 Profile user.writer";
        const provider: SessionOwnerProvider = {
            contacts: shallowRef([{id: "lyra", name: "星璃", unread: null, seenSeq: null, last: null, sessionId: "bot-lyra", unavailable: reason}]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: false, code: "bot-unavailable", unavailable: reason}),
            seen: () => undefined,
        };
        const gated = gatedProvider(handleOf(provider));
        expect(gated.contacts.value[0]?.unavailable).toBe(reason);
        expect(await gated.open("lyra")).toEqual({ok: false, code: "bot-unavailable", unavailable: reason});
    });

    it("接收边界（设计审查第 10 条）：联系人缺 pinnedAt 时归一成 null，同一份列表交回同一份结果；没有 setPinned 的提供者不能置顶、调用得 unsupported", async () => {
        const contacts = shallowRef([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null}]);
        const provider: SessionOwnerProvider = {contacts, state: shallowRef({kind: "ready" as const}), reload: () => undefined, open: async () => ({ok: true, sessionId: "bot-lyra"}), seen: () => undefined};
        const gated = gatedProvider(handleOf(provider));
        expect(gated.contacts.value).toEqual([{...contacts.value[0]!, pinnedAt: null}]);
        expect(gated.contacts.value).toBe(gated.contacts.value);
        expect(gated.pinnable).toBe(false);
        expect(await gated.setPinned("lyra", true)).toEqual({ok: false, code: "unsupported"});
    });

    it("置顶转给提供者、交回它的结果；在途时停了，结果作废；停了之后不能置顶", async () => {
        const asked: [string, boolean][] = [];
        let finish!: (value: {ok: true}) => void;
        const provider: SessionOwnerProvider = {
            contacts: shallowRef([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null, pinnedAt: 5}]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: true, sessionId: "bot-lyra"}),
            seen: () => undefined,
            setPinned: (id, pinned) => {
                asked.push([id, pinned]);
                if (!pinned) return Promise.resolve({ok: false, code: "storage-failed"});
                return new Promise((resolve) => {
                    finish = resolve;
                });
            },
        };
        const handle = handleOf(provider);
        const gated = gatedProvider(handle);
        expect(gated.pinnable).toBe(true);
        expect(gated.contacts.value[0]?.pinnedAt).toBe(5);
        expect(await gated.setPinned("lyra", false)).toEqual({ok: false, code: "storage-failed"});
        const pinning = gated.setPinned("lyra", true);
        handle.published = false;
        finish({ok: true});
        expect(await pinning).toEqual({ok: false, code: "provider-stopped"});
        expect(gated.pinnable).toBe(false);
        expect(await gated.setPinned("lyra", true)).toEqual({ok: false, code: "provider-stopped"});
        expect(asked).toEqual([["lyra", false], ["lyra", true]]);
    });

    it("提醒转给提供者、按归属人取；没有 reminders 的提供者当作没有；停了之后读不到（conversation.md 输出 74）", () => {
        const asked: string[] = [];
        const reminder = {id: "persona", text: "人设改过了", action: {kind: "reload" as const, label: "应用"}};
        const base = {
            contacts: shallowRef([]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: true as const, sessionId: "bot-lyra"}),
            seen: () => undefined,
        };
        const withReminders = handleOf({...base, reminders: (ownerId) => (asked.push(ownerId), ownerId === "lyra" ? [reminder] : [])});
        const gated = gatedProvider(withReminders);
        expect(gated.reminders("lyra")).toEqual([reminder]);
        expect(gated.reminders("other")).toEqual([]);
        expect(asked).toEqual(["lyra", "other"]);
        withReminders.published = false;
        expect(gated.reminders("lyra")).toEqual([]);
        expect(asked).toEqual(["lyra", "other"]);

        expect(gatedProvider(handleOf(base)).reminders("lyra")).toEqual([]);
    });
});
