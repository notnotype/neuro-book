/**
 * 反馈窗口会话控制器（docs/specs/feedback/messages.md 输出 3、9 到 11、18、19、21）：服务端是真实的内核实例与官方站反馈模块
 * （同 `messages.test.ts` 的场地），窗口控制器经真实的远程合同调它。保存队列的几条时序（连续输入不误报冲突、回声不算冲突、别处改过
 * 才算冲突、冲刷、保存失败）是这里最要紧的。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {MessageEnvironment} from "../shared/messages";
import {startTestFeedbackIngest} from "../testing/ingest";
import type {TestFeedbackIngest} from "../testing/ingest";
import {feedbackWorld} from "../testing/world";
import type {FeedbackWindow, FeedbackWorld} from "../testing/world";
import {FeedbackSession, remoteMessagesApi, SAVE_DEBOUNCE_MS} from "./session";
import type {MessagesApi, MessagesListener} from "./session";

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
let world: FeedbackWorld;
const sessions: FeedbackSession[] = [];

const ENVIRONMENT: MessageEnvironment = {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "session");
    clock = new ManualClock();
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
    world = await feedbackWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: Math.random}});
});

afterEach(async () => {
    for (const session of sessions.splice(0)) await session.stop();
    await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

/** 在真实接口之上加几个测试钩子：卡住保存、让保存失败、拿到订阅的监听。 */
interface Hooks {
    gate: Promise<void> | null;
    failSaves: boolean;
    listener: MessagesListener | null;
    saves: number;
    /** 为真时事件先攒着，`release` 时一起投递：模拟回声晚于保存回复到达。 */
    holdEvents: boolean;
    release(): void;
}

async function openSession(window: FeedbackWindow): Promise<{session: FeedbackSession; hooks: Hooks}> {
    const real = remoteMessagesApi(window.messages);
    const held: (() => void)[] = [];
    const hooks: Hooks = {gate: null, failSaves: false, listener: null, saves: 0, holdEvents: false, release: () => void held.splice(0).forEach((deliver) => deliver())};
    const later = (deliver: () => void): void => {
        if (hooks.holdEvents) held.push(deliver);
        else deliver();
    };
    const api: MessagesApi = {
        ...real,
        saveDraft: async (id, version, patch) => {
            hooks.saves += 1;
            if (hooks.gate !== null) await hooks.gate;
            if (hooks.failSaves) throw new Error("disconnected");
            return real.saveDraft(id, version, patch);
        },
        subscribe: (listener) => {
            hooks.listener = listener;
            return real.subscribe({
                draftChanged: (summary) => later(() => listener.draftChanged(summary)),
                draftRemoved: (id) => later(() => listener.draftRemoved(id)),
                outboxChanged: (view) => later(() => listener.outboxChanged(view)),
                resync: () => listener.resync(),
            });
        },
    };
    const session = new FeedbackSession({api, environment: () => ENVIRONMENT, schedule: (callback, ms) => clock.schedule(callback, ms)});
    sessions.push(session);
    await session.start();
    return {session, hooks};
}

/** 推过输入停顿，让保存开始。 */
const pause = (): void => clock.advance(SAVE_DEBOUNCE_MS);

describe("输出 3：自动保存队列", () => {
    it("停顿之前的几次输入合成一次保存；存完状态行写已自动保存", async () => {
        const window = await world.window("w");
        const {session, hooks} = await openSession(window);
        await session.enter({kind: "new"});

        session.edit({title: "标"});
        session.edit({title: "标题"});
        session.edit({body: "正文"});
        expect(session.status.value).toEqual({kind: "saving"});
        pause();
        expect(await session.flush()).toBe(true);

        expect(hooks.saves).toBe(1);
        expect(session.status.value).toEqual({kind: "saved"});
        expect((await world.drafts())?.drafts[0]).toMatchObject({title: "标题", body: "正文", version: 2});
    });

    it("保存途中继续输入：不丢字、不误报冲突（回声不算别处改过）", async () => {
        const window = await world.window("w");
        const {session, hooks} = await openSession(window);
        await session.enter({kind: "new"});
        const gate = Promise.withResolvers<void>();
        hooks.gate = gate.promise;

        session.edit({body: "a"});
        pause();
        await waitUntil("the first save is in flight", () => hooks.saves === 1);
        session.edit({body: "ab"});
        session.edit({body: "abc"});
        gate.resolve();
        expect(await session.flush()).toBe(true);
        // 自己第一次保存引起的事件到了之后也不算冲突。
        await waitUntil("the echo of the first save arrives", () => session.drafts.value.some((draft) => draft.version >= 3));

        expect(session.conflict.value).toBe(false);
        expect(session.buffer.value?.body).toBe("abc");
        expect((await world.drafts())?.drafts[0]).toMatchObject({body: "abc", version: 3});
    });

    it("自己保存的回声晚于保存回复到达：不算别处改过", async () => {
        const window = await world.window("w");
        const {session, hooks} = await openSession(window);
        await session.enter({kind: "new"});
        hooks.holdEvents = true;

        session.edit({body: "存下来"});
        pause();
        expect(await session.flush()).toBe(true);
        hooks.release();
        await waitUntil("the echo is delivered", () => session.drafts.value.some((draft) => draft.version === 2));
        expect(session.conflict.value).toBe(false);
        expect(session.status.value).toEqual({kind: "saved"});
    });

    it("别处存了更新的一版：标记冲突、不再往服务端存；重新载入换成服务端的那一版，之后的输入照常存", async () => {
        const first = await world.window("a");
        const second = await world.window("b");
        const {session} = await openSession(first);
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id ?? "";
        session.edit({body: "我的"});
        pause();
        await session.flush();

        const saved = await second.messages.saveDraft({id, version: 2, patch: {body: "别处的"}});
        expect(saved.ok && saved.value.outcome).toBe("saved");
        await waitUntil("the conflict is noticed", () => session.conflict.value);
        expect(session.status.value).toEqual({kind: "conflict"});

        session.edit({body: "被丢掉的输入"});
        expect(session.buffer.value?.body).toBe("我的");
        await session.reload();
        expect(session.conflict.value).toBe(false);
        expect(session.buffer.value?.body).toBe("别处的");

        session.edit({title: "之后的输入"});
        pause();
        expect(await session.flush()).toBe(true);
        expect((await world.drafts())?.drafts[0]).toMatchObject({title: "之后的输入", body: "别处的", version: 4});
    });

    it("保存请求自己报了 stale（别处先存、事件还没到）：同样标记冲突", async () => {
        const first = await world.window("a");
        const second = await world.window("b");
        const {session, hooks} = await openSession(first);
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id ?? "";
        const gate = Promise.withResolvers<void>();
        hooks.gate = gate.promise;

        session.edit({body: "我的"});
        pause();
        await second.messages.saveDraft({id, version: 1, patch: {body: "别处先到"}});
        gate.resolve();

        expect(await session.flush()).toBe(false);
        expect(session.conflict.value).toBe(true);
    });

    it("保存失败：状态行写没有保存下来，冲刷不成；恢复之后改动照样存下，不丢", async () => {
        const window = await world.window("w");
        const {session, hooks} = await openSession(window);
        await session.enter({kind: "new"});
        hooks.failSaves = true;

        session.edit({title: "不能丢"});
        pause();
        expect(await session.flush()).toBe(false);
        expect(session.status.value).toEqual({kind: "save-failed"});
        expect(session.buffer.value?.title).toBe("不能丢");

        hooks.failSaves = false;
        session.edit({body: "后来的"});
        pause();
        expect(await session.flush()).toBe(true);
        expect(session.status.value).toEqual({kind: "saved"});
        expect((await world.drafts())?.drafts[0]).toMatchObject({title: "不能丢", body: "后来的"});
    });

    it("断线重连（resync）后核对：别处改过标记冲突，被删掉的回到“没有打开的草稿”", async () => {
        const first = await world.window("a");
        const second = await world.window("b");
        const {session, hooks} = await openSession(first);
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id ?? "";

        await second.messages.saveDraft({id, version: 1, patch: {body: "断线期间别处改的"}});
        hooks.listener?.resync();
        await waitUntil("the resync notices the change", () => session.conflict.value);

        await second.messages.deleteDraft({id});
        hooks.listener?.resync();
        await waitUntil("the deleted draft is dropped", () => session.buffer.value === null);
    });
});

describe("输出 3、18：冲突与保存失败时离得开", () => {
    const OTHER = "other-draft-0000000000";

    /** 四种“冲刷不成”的局面各造一个；`unsaved` 是缓冲里有没有没落盘的字。 */
    type Case = "conflict-with-edits" | "conflict-untouched" | "conflict-by-stale-reply" | "save-failed" | "too-long";
    const CASES: ReadonlyArray<{readonly name: Case; readonly unsaved: boolean}> = [
        {name: "conflict-with-edits", unsaved: true},
        {name: "conflict-untouched", unsaved: false},
        {name: "conflict-by-stale-reply", unsaved: true},
        {name: "save-failed", unsaved: true},
        {name: "too-long", unsaved: true},
    ];

    async function stuckSession(name: Case): Promise<FeedbackSession> {
        const first = await world.window("a");
        const second = await world.window("b");
        const {session, hooks} = await openSession(first);
        await world.writeDrafts((state) => ({drafts: [...state.drafts, {id: OTHER, origin: "user", owner: "user", sessionId: null, category: "other", title: "另一份", body: "另一份的正文", contact: "", includeEnvironment: false, edited: true, version: 1, updatedAt: 1, returnedReason: null}]}));
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id ?? "";
        switch (name) {
            case "conflict-with-edits":
                session.edit({body: "还没存下的字"});
                await second.messages.saveDraft({id, version: 1, patch: {body: "别处的"}});
                await waitUntil("the conflict is noticed", () => session.conflict.value);
                break;
            case "conflict-untouched":
                await second.messages.saveDraft({id, version: 1, patch: {body: "别处的"}});
                await waitUntil("the conflict is noticed", () => session.conflict.value);
                break;
            case "conflict-by-stale-reply": {
                const gate = Promise.withResolvers<void>();
                hooks.gate = gate.promise;
                session.edit({body: "我的"});
                pause();
                await second.messages.saveDraft({id, version: 1, patch: {body: "别处先到"}});
                gate.resolve();
                expect(await session.flush()).toBe(false);
                break;
            }
            case "save-failed":
                hooks.failSaves = true;
                session.edit({title: "不能丢"});
                pause();
                expect(await session.flush()).toBe(false);
                break;
            case "too-long":
                session.edit({body: "长".repeat(100_000)});
                pause();
                expect(await session.flush()).toBe(false);
                expect(session.status.value).toEqual({kind: "too-long"});
                break;
        }
        expect(session.unsaved.value).toBe(CASES.find((entry) => entry.name === name)?.unsaved === true);
        return session;
    }

    for (const {name, unsaved} of CASES) {
        it(`${name}：切页签照切，缓冲留着；没接上确认时不放行换草稿与关窗（有没落盘的字才拦）`, async () => {
            const session = await stuckSession(name);
            const buffer = session.buffer.value;

            await session.setTab("sent");
            expect(session.tab.value).toBe("sent");
            await session.setTab("compose");
            expect(session.buffer.value).toBe(buffer);

            expect(await session.leaveBuffer()).toBe(!unsaved);
            await session.enter({kind: "draft", id: OTHER});
            expect(session.buffer.value?.id).toBe(unsaved ? buffer?.id : OTHER);
        });

        if (!unsaved) continue;
        it(`${name}：选“继续编辑”不换，选“放弃”后换成别的草稿、状态清空`, async () => {
            const session = await stuckSession(name);
            const buffer = session.buffer.value;
            let asked = 0;
            let answer = false;
            session.bindDiscardPrompt(async () => {
                asked += 1;
                return answer;
            });

            await session.enter({kind: "draft", id: OTHER});
            expect(asked).toBe(1);
            expect(session.buffer.value?.id).toBe(buffer?.id);
            expect(session.unsaved.value).toBe(true);

            answer = true;
            await session.enter({kind: "draft", id: OTHER});
            expect(asked).toBe(2);
            expect(session.buffer.value).toMatchObject({id: OTHER, body: "另一份的正文"});
            expect(session.unsaved.value).toBe(false);
            expect(session.conflict.value).toBe(false);
            expect(session.status.value).toEqual({kind: "none"});
        });
    }

    it("一次保存把缓冲里的改动都存下之后 unsaved 清掉；重新载入也清掉", async () => {
        const first = await world.window("a");
        const {session} = await openSession(first);
        await session.enter({kind: "new"});
        expect(session.unsaved.value).toBe(false);
        session.edit({body: "写了"});
        expect(session.unsaved.value).toBe(true);
        pause();
        expect(await session.flush()).toBe(true);
        expect(session.unsaved.value).toBe(false);
        expect(await session.leaveBuffer()).toBe(true);
    });
});

describe("输出 18、19、9：入口、下一步与预览", () => {
    it("入口新建时复用没动过的空白草稿；点 Agent 的草稿的入口归用户", async () => {
        const window = await world.window("w");
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        const blank = session.buffer.value?.id;
        await session.enter({kind: "new"});
        expect(session.buffer.value?.id).toBe(blank);
        expect(session.tab.value).toBe("compose");

        await world.writeDrafts((state) => ({drafts: [...state.drafts, {id: "agent-draft-0000000000", origin: "agent", owner: "agent", sessionId: "s1", category: "other", title: "AI 写的", body: "正文", contact: "", includeEnvironment: false, edited: false, version: 1, updatedAt: 1, returnedReason: null}]}));
        await session.enter({kind: "draft", id: "agent-draft-0000000000"});
        expect(session.buffer.value).toMatchObject({id: "agent-draft-0000000000", origin: "agent"});
        expect((await world.drafts())?.drafts.find((draft) => draft.id === "agent-draft-0000000000")?.owner).toBe("user");
    });

    it("打开窗口备下的空白草稿不列进草稿页，写下字才出现；写过又删空的离开时一并删掉", async () => {
        const window = await world.window("w");
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id;
        await waitUntil("the blank draft is stored", async () => (await world.drafts())?.drafts.length === 1);
        expect([session.drafts.value, session.draftCount.value]).toEqual([[], 0]);

        session.edit({title: "写了一半"});
        pause();
        expect(await session.flush()).toBe(true);
        await waitUntil("the written draft is listed", () => session.drafts.value.some((draft) => draft.id === id));
        expect(await session.leaveBuffer()).toBe(true);
        expect((await world.drafts())?.drafts).toHaveLength(1);

        session.edit({title: "  "});
        pause();
        expect(await session.leaveBuffer()).toBe(true);
        await waitUntil("the emptied draft is gone", async () => (await world.drafts())?.drafts.length === 0);
        await waitUntil("the list follows", () => session.drafts.value.length === 0);
    });

    it("用户的草稿满 20 份：新建不了，缓冲为空、draftsFull 为真", async () => {
        const window = await world.window("w");
        await world.writeDrafts(() => ({drafts: Array.from({length: 20}, (_, index) => ({id: `d${String(index).padStart(21, "0")}`, origin: "user" as const, owner: "user" as const, sessionId: null, category: "other" as const, title: "t", body: "b", contact: "", includeEnvironment: false, edited: true, version: 1, updatedAt: 1, returnedReason: null}))}));
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        expect(session.buffer.value).toBeNull();
        expect(session.draftsFull.value).toBe(true);
    });

    it("满 20 份之后草稿少了（自己删、别处删）或重读摘要：draftsFull 清掉，不留着“已有 20 份”", async () => {
        const first = await world.window("a");
        const second = await world.window("b");
        const draft = (id: string) => ({id, origin: "user" as const, owner: "user" as const, sessionId: null, category: "other" as const, title: "t", body: "b", contact: "", includeEnvironment: false, edited: true, version: 1, updatedAt: 1, returnedReason: null});
        const ids = Array.from({length: 21}, (_, index) => `d${String(index).padStart(21, "0")}`);
        await world.writeDrafts(() => ({drafts: ids.slice(0, 20).map(draft)}));
        const {session, hooks} = await openSession(first);
        /** 把服务端补回 20 份、再让会话撞一次 full。 */
        const makeFull = async (): Promise<void> => {
            await world.writeDrafts(() => ({drafts: ids.slice(0, 20).map(draft)}));
            await session.createDraft();
            expect(session.draftsFull.value).toBe(true);
        };

        await makeFull();
        await session.deleteDraft(ids[0] ?? "");
        expect(session.draftsFull.value).toBe(false);

        await makeFull();
        await second.messages.deleteDraft({id: ids[1] ?? ""});
        await waitUntil("the removal event arrives", () => !session.draftsFull.value);

        await makeFull();
        hooks.listener?.resync();
        await waitUntil("the index is read again", () => !session.draftsFull.value);
    });

    it("下一步：不合的字段写在页脚、焦点请求给第一个不合的字段；合格进预览", async () => {
        const window = await world.window("w");
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        session.edit({body: "只有正文"});

        await session.next();
        expect(session.status.value).toEqual({kind: "field", field: "title", reason: "required"});
        expect(session.focusRequest.value).toMatchObject({field: "title"});
        expect(session.step.value).toBe("edit");

        session.edit({title: "有标题了"});
        await session.next();
        expect(session.step.value).toBe("preview");
        session.back();
        expect(session.step.value).toBe("edit");
    });
});

describe("输出 10、11、21：发送与结果页", () => {
    async function readyToSend(window: FeedbackWindow): Promise<FeedbackSession> {
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        session.edit({title: "标题", body: "正文", category: "suggestion"});
        await session.next();
        expect(session.step.value).toBe("preview");
        return session;
    }

    it("记入：结果页写已发送，草稿没了、已发送多一行；完成回到新的空白草稿", async () => {
        const window = await world.window("w");
        const session = await readyToSend(window);
        await session.setIncludeEnvironment(true);

        await session.send();
        expect(session.step.value).toBe("result");
        expect(session.result.value).toBe("recorded");
        expect(JSON.parse(ingest.storedMessages()[0]?.environment ?? "null")).toEqual(ENVIRONMENT);
        await waitUntil("the lists catch up", () => session.sentCount.value === 1 && session.draftCount.value === 0);

        await session.finish();
        expect(session.step.value).toBe("edit");
        expect(session.buffer.value).toMatchObject({title: "", body: ""});
    });

    it("结果不明：结果页写已保存稍后自动发送，待发里有它", async () => {
        const window = await world.window("w");
        const session = await readyToSend(window);
        await ingest.stop();

        await session.send();
        expect(session.result.value).toBe("uncertain");
        await waitUntil("the pending message shows up", () => session.pendingCount.value === 1);
        expect(session.outbox.value.pending[0]).toMatchObject({cancellable: true});
        expect(await session.cancelPending(session.outbox.value.pending[0]?.draftId ?? "")).toBe("cancelled");
    });

    it("被判不合格：回到编辑页，原因写在页脚；改字不清原因", async () => {
        const window = await world.window("w");
        const session = await readyToSend(window);
        ingest.script({status: 400, body: JSON.stringify({code: "invalid_message"})});

        await session.send();
        expect(session.step.value).toBe("edit");
        expect(session.status.value).toEqual({kind: "returned", reason: "invalid"});
        session.edit({body: "改了"});
        pause();
        await session.flush();
        // 退回的原因压过“已自动保存”：页脚仍写原因。
        expect(session.status.value).toEqual({kind: "returned", reason: "invalid"});
        expect(session.buffer.value?.returnedReason).toBe("invalid");
    });

    it("预览期间别处改过：不发，换成新的一版、停在预览、提示再看一遍", async () => {
        const first = await world.window("a");
        const second = await world.window("b");
        const session = await readyToSend(first);
        const id = session.buffer.value?.id ?? "";
        const version = (await world.drafts())?.drafts[0]?.version ?? 0;
        await second.messages.saveDraft({id, version, patch: {body: "别处改的正文"}});

        await session.send();
        expect(session.step.value).toBe("preview");
        expect(session.status.value).toEqual({kind: "preview-stale"});
        expect(session.buffer.value?.body).toBe("别处改的正文");
        expect(ingest.storedMessages()).toEqual([]);
    });

    it("连点发送只产生一份", async () => {
        const window = await world.window("w");
        const session = await readyToSend(window);
        await Promise.all([session.send(), session.send(), session.send()]);
        expect(ingest.storedMessages()).toHaveLength(1);
    });
});

describe("输出 16：删除", () => {
    it("删掉正在编辑的草稿：缓冲清空，列表里也没了", async () => {
        const window = await world.window("w");
        const {session} = await openSession(window);
        await session.enter({kind: "new"});
        const id = session.buffer.value?.id ?? "";
        session.edit({body: "要删的"});

        await session.deleteDraft(id);
        expect(session.buffer.value).toBeNull();
        expect(session.drafts.value.map((draft) => draft.id)).not.toContain(id);
        expect((await world.drafts())?.drafts).toEqual([]);
    });
});
