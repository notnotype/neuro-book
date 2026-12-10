/**
 * 卡片共用的摘要订阅（docs/specs/feedback/messages.md 输出 7、23）：单例与引用计数、事件更新、断线重连后重读、读的过程中又来事件。
 * 来源是内存里的 `MemoryMessages`：订阅与三种事件是真的接口，不是桩。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {effectScope} from "vue";
import type {EffectScope} from "vue";

import {provideDraftIndexApi, useDraftIndex} from "./draft-index";
import type {DraftIndex} from "./draft-index";
import {createMemoryMessages, draftSummary} from "./lab/memory-messages";
import type {MemoryMessages} from "./lab/memory-messages";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
});

/** 订阅与读取都是异步的：让已经排上的微任务与宏任务走完。 */
const settle = async (): Promise<void> => {
    for (let round = 0; round < 3; round += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

/** 在一个独立的作用域里用一份索引，像一张卡片。 */
function mountUser(): {index: DraftIndex; scope: EffectScope} {
    const scope = effectScope();
    const index = scope.run(() => useDraftIndex())!;
    cleanup.push(() => scope.stop());
    return {index, scope};
}

function provide(api: MemoryMessages): void {
    cleanup.push(provideDraftIndexApi(api));
}

const D1 = draftSummary("d-1", {title: "引用失联", excerpt: "移入子目录后引用不再跳转"});

describe("单例与引用计数", () => {
    it("多张卡共用一份订阅与一次读取，最后一张走后退订", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        provide(api);
        const first = mountUser();
        const second = mountUser();
        await settle();
        expect(api.stats.subscriptions).toBe(1);
        expect(api.stats.indexCalls).toBe(1);
        expect(first.index.stateOf("d-1").kind).toBe("draft");

        first.scope.stop();
        await settle();
        expect(api.stats.active).toBe(1);
        expect(second.index.stateOf("d-1").kind).toBe("draft");

        second.scope.stop();
        expect(api.stats.active).toBe(0);
    });

    it("全部走完后再来一张重新订阅，内存是新读的", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        provide(api);
        const first = mountUser();
        await settle();
        first.scope.stop();
        api.removeDraft("d-1", {emit: false});

        const again = mountUser();
        // 还没读到：不能先说“草稿已不在”。
        expect(again.index.stateOf("d-1").kind).toBe("loading");
        await settle();
        expect(api.stats.subscriptions).toBe(2);
        expect(again.index.stateOf("d-1").kind).toBe("missing");
    });

    it("卡片先于远程接口出现时等着，接口交来之后才开始", async () => {
        const user = mountUser();
        expect(user.index.stateOf("d-1").kind).toBe("loading");
        const api = createMemoryMessages({drafts: [D1]});
        provide(api);
        await settle();
        expect(user.index.stateOf("d-1").kind).toBe("draft");
        expect(api.stats.subscriptions).toBe(1);
    });

    it("收回远程接口：订阅退掉，卡片回到还没读到", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        const withdraw = provideDraftIndexApi(api);
        const user = mountUser();
        await settle();
        withdraw();
        expect(api.stats.active).toBe(0);
        expect(user.index.stateOf("d-1").kind).toBe("loading");
    });
});

describe("事件更新", () => {
    it("草稿、待发、已发送、已不在按编号查，草稿改了标题跟着变", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        provide(api);
        const {index} = mountUser();
        await settle();

        api.setDraft({...D1, title: "改过的标题", version: 2});
        expect(index.stateOf("d-1")).toMatchObject({kind: "draft", title: "改过的标题"});

        // 确认：待发先出现，草稿随后移走；待发的摘要没有正文，沿用见过的草稿摘要。
        api.setOutbox({pending: [{draftId: "d-1", title: "改过的标题", category: "problem", storedAt: 1, sentEver: false, cancellable: true}], sent: []});
        expect(index.stateOf("d-1")).toMatchObject({kind: "pending", title: "改过的标题", excerpt: D1.excerpt});
        api.removeDraft("d-1");
        expect(index.stateOf("d-1").kind).toBe("pending");

        api.setOutbox({pending: [], sent: [{draftId: "d-1", messageId: "m-1", title: "改过的标题", category: "problem", excerpt: "发出去的正文", sentAt: 2}]});
        expect(index.stateOf("d-1")).toMatchObject({kind: "sent", excerpt: "发出去的正文"});

        api.setOutbox({pending: [], sent: []});
        expect(index.stateOf("d-1").kind).toBe("missing");
    });

    it("订阅不上时仍读到第一份摘要", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        api.failSubscribe(true);
        provide(api);
        const {index} = mountUser();
        await settle();
        expect(index.stateOf("d-1").kind).toBe("draft");
    });
});

describe("断线重连与读取", () => {
    it("断线期间的改动不补发，重连通知之后重读", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        provide(api);
        const {index} = mountUser();
        await settle();

        api.removeDraft("d-1", {emit: false});
        api.setDraft(draftSummary("d-2", {title: "第二份"}), {emit: false});
        expect(index.stateOf("d-1").kind).toBe("draft");
        api.reconnect();
        await settle();
        expect(index.stateOf("d-1").kind).toBe("missing");
        expect(index.stateOf("d-2").kind).toBe("draft");
        expect(api.stats.indexCalls).toBe(2);
    });

    it("第一份摘要读不到时卡片继续等，重连之后读到", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        api.failReads(true);
        provide(api);
        const {index} = mountUser();
        await settle();
        expect(index.stateOf("d-1").kind).toBe("loading");

        api.failReads(false);
        api.reconnect();
        await settle();
        expect(index.stateOf("d-1").kind).toBe("draft");
    });

    it("读的过程中到了较新的事件：读完之后再读一遍，不让旧的读结果盖掉它", async () => {
        const api = createMemoryMessages({drafts: [D1]});
        const held = api.holdNextIndex();
        provide(api);
        const {index} = mountUser();
        await settle();
        // 第一次读在服务端取下了只有 d-1 的数据，还没交回；这时 d-2 出现并发了事件。
        api.setDraft(draftSummary("d-2", {title: "第二份"}));
        held.release();
        await settle();
        expect(index.stateOf("d-2")).toMatchObject({kind: "draft", title: "第二份"});
        expect(api.stats.indexCalls).toBe(2);
    });
});
