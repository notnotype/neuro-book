/**
 * 反馈与草稿的服务端（docs/specs/feedback/messages.md 输出 3、6、10 到 13、15 与验收 1、3）：服务端是真实的内核实例，收件端是官方站反馈
 * 模块的真实实现（`testing/ingest.ts`）；窗口经真实的内核远程服务调 `messagesContract`。与 `plugin.test.ts` 同一套场地。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {classifyMessageResponse} from "./backend/message-sender";
import type {ConfirmOutcome, Draft, MessageEnvironment, OutboxState} from "./shared/messages";
import {MAX_DRAFTS, MAX_PENDING_MESSAGES, MAX_USER_DRAFTS} from "./shared/messages";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWindow, FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "messages");
    clock = new ManualClock();
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

let seed = 100;
function seeded(): () => number {
    let state = (seed += 1) >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

async function open(options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    const world = await feedbackWorld(join(root, "app"), clock, {...options, params: {release: true, origin: ingest.origin, random: seeded(), ...options.params}});
    worlds.push(world);
    return world;
}

async function restart(world: FeedbackWorld): Promise<FeedbackWorld> {
    worlds.splice(worlds.indexOf(world), 1);
    await world.close();
    return open();
}

const ENVIRONMENT: MessageEnvironment = {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};

/** 新建一份草稿并写好内容，交回编号与版本。 */
async function writtenDraft(window: FeedbackWindow, patch: {title?: string; body?: string; contact?: string; category?: "problem" | "suggestion" | "other"} = {}): Promise<{id: string; version: number}> {
    const created = await window.messages.newDraft({});
    if (!created.ok || (created.value.outcome !== "created" && created.value.outcome !== "reused")) throw new Error(`newDraft failed: ${JSON.stringify(created)}`);
    const saved = await window.messages.saveDraft({id: created.value.id, version: 1, patch: {title: "标题", body: "正文", ...patch}});
    if (!saved.ok || saved.value.outcome !== "saved") throw new Error(`saveDraft failed: ${JSON.stringify(saved)}`);
    return {id: created.value.id, version: saved.value.version};
}

async function confirm(window: FeedbackWindow, draft: {id: string; version: number}, environment: MessageEnvironment | null = null): Promise<{outcome: ConfirmOutcome; field?: string | undefined}> {
    const result = await window.messages.confirm({id: draft.id, version: draft.version, environment});
    if (!result.ok) throw new Error(`confirm failed: ${JSON.stringify(result)}`);
    return result.value;
}

async function outboxOf(world: FeedbackWorld): Promise<OutboxState> {
    return (await world.outbox()) ?? {pending: [], sent: []};
}

/** 工具结果里的草稿编号（结构化部分 `{draft}`）。 */
function draftIdFrom(result: {readonly details?: unknown}): string {
    const draft = (result.details as {readonly draft?: unknown} | undefined)?.draft;
    if (typeof draft !== "string") throw new Error(`the tool result has no draft id: ${JSON.stringify(result)}`);
    return draft;
}

const draftOf = (id: string, over: Partial<Draft> = {}): Draft => ({id, origin: "user", owner: "user", sessionId: null, category: "other", title: `草稿 ${id}`, body: "正文", contact: "", includeEnvironment: false, edited: true, version: 1, updatedAt: 1, returnedReason: null, ...over});

describe("输出 10、11：确认即定下，记入后移到已发送", () => {
    it("去掉首尾空白、按勾选附环境；服务端记入一份；草稿没了、已发送多一行", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "  标题  ", body: "\n正文第一行\n第二行 ", contact: " me@example.com ", category: "problem"});

        expect(await confirm(window, draft, ENVIRONMENT)).toEqual({outcome: "recorded"});

        const stored = ingest.storedMessages();
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({category: "problem", title: "标题", body: "正文第一行\n第二行", contact: "me@example.com"});
        expect(JSON.parse(stored[0]?.environment ?? "null")).toEqual(ENVIRONMENT);
        expect((await world.drafts())?.drafts).toEqual([]);
        const outbox = await outboxOf(world);
        expect(outbox.pending).toEqual([]);
        expect(outbox.sent).toMatchObject([{draftId: draft.id, title: "标题", category: "problem", excerpt: "正文第一行\n第二行"}]);
        const index = await window.messages.index({});
        expect(index.ok && index.value.outbox.sent.length).toBe(1);
    });

    it("不附环境、不留联系方式时请求体里没有这两项", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        await confirm(window, draft, null);
        expect(ingest.storedMessages()[0]).toMatchObject({contact: null, environment: null});
    });

    it("几个窗口同时确认同一份草稿，只产生一份", async () => {
        const world = await open();
        const first = await world.window("a");
        const second = await world.window("b");
        const draft = await writtenDraft(first);
        const outcomes = await Promise.all([confirm(first, draft), confirm(second, draft), confirm(first, draft)]);
        expect(ingest.storedMessages()).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.outcome === "recorded").length).toBeGreaterThanOrEqual(1);
        expect(outcomes.every((outcome) => outcome.outcome === "recorded" || outcome.outcome === "uncertain")).toBe(true);
        expect((await outboxOf(world)).sent).toHaveLength(1);
    });

    it("草稿在预览之后被改过（版本变了）：不发，草稿留着", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        const other = await window.messages.saveDraft({id: draft.id, version: draft.version, patch: {body: "改过了"}});
        expect(other.ok && other.value.outcome).toBe("saved");

        expect(await confirm(window, draft)).toEqual({outcome: "stale"});
        expect(ingest.storedMessages()).toEqual([]);
        expect((await world.drafts())?.drafts).toHaveLength(1);
    });

    it("标题为空等不合格的草稿：回 invalid 与字段名，不发", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "   "});
        expect(await confirm(window, draft)).toEqual({outcome: "invalid", field: "title"});
        expect(ingest.storedMessages()).toEqual([]);
    });

    it("待发已满 5 份：回 full，草稿留着（输出 15）", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        await world.writeOutbox((state) => ({
            ...state,
            pending: Array.from({length: MAX_PENDING_MESSAGES}, (_, index) => ({draftId: `d${index}`, messageId: `m${index}`.padEnd(22, "x"), body: "{}", title: "t", category: "other" as const, origin: "user" as const, sessionId: null, storedAt: 1, sentEver: true, attempt: false, retryAfter: clock.now() + 86_400_000})),
        }));
        expect(await confirm(window, draft)).toEqual({outcome: "full"});
        expect((await world.drafts())?.drafts).toHaveLength(1);
        expect(ingest.storedMessages()).toEqual([]);
    });
});

describe("界面失败表：确认时存不下待发", () => {
    it("待发的记录写不进：回 failed，草稿留着、不发请求，记一条诊断", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        await world.corruptOutbox();
        expect(await confirm(window, draft)).toEqual({outcome: "failed"});
        expect(ingest.requests).toEqual([]);
        expect((await world.drafts())?.drafts).toMatchObject([{id: draft.id}]);
        expect(world.events("feedback.outbox-unwritable")).toHaveLength(1);
    });
});

describe("输出 3、6：草稿的新建、保存与归属", () => {
    it("已有一份没编辑过的空白用户草稿时复用；用户的草稿满 20 份新建不了", async () => {
        const world = await open();
        const window = await world.window("w");
        const first = await window.messages.newDraft({});
        const second = await window.messages.newDraft({});
        expect(first.ok && second.ok && first.value.outcome === "created" && second.value.outcome === "reused" && first.value.id === second.value.id).toBe(true);

        await world.writeDrafts(() => ({drafts: Array.from({length: MAX_USER_DRAFTS}, (_, index) => draftOf(`d${index}`))}));
        const full = await window.messages.newDraft({});
        expect(full.ok && full.value).toEqual({outcome: "full"});
    });

    it("版本不对不覆盖；超过存储上限的字数回 too-long；保存不清退回原因", async () => {
        const world = await open();
        const window = await world.window("w");
        await world.writeDrafts(() => ({drafts: [draftOf("a", {returnedReason: "invalid", version: 3})]}));

        const stale = await window.messages.saveDraft({id: "a", version: 2, patch: {body: "x"}});
        expect(stale.ok && stale.value).toEqual({outcome: "stale"});
        const long = await window.messages.saveDraft({id: "a", version: 3, patch: {body: "字".repeat(6001)}});
        expect(long.ok && long.value).toEqual({outcome: "too-long"});
        // 比发送上限宽一成：5001 个码点还能存。
        const over = await window.messages.saveDraft({id: "a", version: 3, patch: {body: "字".repeat(5001)}});
        expect(over.ok && over.value.outcome).toBe("saved");

        const read = await window.messages.readDraft({id: "a"});
        expect(read.ok && read.value.draft).toMatchObject({version: 4, returnedReason: "invalid"});
        const missing = await window.messages.saveDraft({id: "nope", version: 1, patch: {body: "x"}});
        expect(missing.ok && missing.value).toEqual({outcome: "missing"});
    });

    it("Agent 的草稿：窗口自动选中（读）不算打开；打开或在上面输入后归用户", async () => {
        const world = await open();
        const window = await world.window("w");
        await world.writeDrafts(() => ({drafts: [draftOf("a", {origin: "agent", owner: "agent", sessionId: "s1", edited: false}), draftOf("b", {origin: "agent", owner: "agent", sessionId: "s1", edited: false})]}));

        await window.messages.readDraft({id: "a"});
        expect((await world.drafts())?.drafts.map((draft) => draft.owner)).toEqual(["agent", "agent"]);

        await window.messages.openDraft({id: "a"});
        const saved = await window.messages.saveDraft({id: "b", version: 1, patch: {body: "我来改"}});
        expect(saved.ok && saved.value.outcome).toBe("saved");
        expect((await world.drafts())?.drafts.map((draft) => [draft.owner, draft.origin])).toEqual([["user", "agent"], ["user", "agent"]]);
    });

    it("删除草稿；窗口订阅得到变化与删除的事件", async () => {
        const world = await open();
        const window = await world.window("w");
        const changed: string[] = [];
        const removed: string[] = [];
        await window.messages.events.draftChanged.subscribe({}, (summary) => void changed.push(summary.id));
        await window.messages.events.draftRemoved.subscribe({}, (payload) => void removed.push(payload.id));

        const draft = await writtenDraft(window);
        await waitUntil("the draft events arrive", () => changed.filter((id) => id === draft.id).length >= 2);
        const deleted = await window.messages.deleteDraft({id: draft.id});
        expect(deleted.ok && deleted.value).toEqual({deleted: true});
        await waitUntil("the removal arrives", () => removed.includes(draft.id));
        expect((await world.drafts())?.drafts).toEqual([]);
    });
});

describe("输出 11、12：结果不明与重发（验收 1）", () => {
    it("回执丢了：保留待发、标发出过；重启后用同一个编号重发，服务端只记一份", async () => {
        let world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        ingest.loseNextResponse();

        expect(await confirm(window, draft)).toEqual({outcome: "uncertain"});
        expect(ingest.storedMessages()).toHaveLength(1);
        const kept = await outboxOf(world);
        expect(kept.pending).toMatchObject([{draftId: draft.id, sentEver: true, attempt: false}]);
        const cancelled = await window.messages.cancel({id: draft.id});
        expect(cancelled.ok && cancelled.value).toEqual({outcome: "not-cancellable"});

        world = await restart(world);
        clock.advance(0);
        await waitUntil("the message is resent and recorded", async () => (await outboxOf(world)).sent.length === 1);
        expect(ingest.storedMessages()).toHaveLength(1);
        const posts = ingest.requests.filter((request) => request.method === "POST");
        expect(posts).toHaveLength(2);
        expect(posts[1]?.body).toBe(posts[0]?.body);
        expect((await outboxOf(world)).pending).toEqual([]);
    });

    it("收件端不可达（建立连接之前就失败）：保留待发、没发出过，可以取消，内容回到同编号的草稿", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "取消我", body: "取消正文", contact: "c@example.com"});
        await ingest.stop();

        expect(await confirm(window, draft, ENVIRONMENT)).toEqual({outcome: "uncertain"});
        expect((await outboxOf(world)).pending).toMatchObject([{draftId: draft.id, sentEver: false}]);
        const index = await window.messages.index({});
        expect(index.ok && index.value.outbox.pending).toMatchObject([{cancellable: true}]);

        const cancelled = await window.messages.cancel({id: draft.id});
        expect(cancelled.ok && cancelled.value).toEqual({outcome: "cancelled"});
        expect((await outboxOf(world)).pending).toEqual([]);
        expect((await world.drafts())?.drafts).toMatchObject([{id: draft.id, title: "取消我", body: "取消正文", contact: "c@example.com", includeEnvironment: true, version: 1, owner: "user", returnedReason: null}]);
    });

    it("联网的前提不成立：重启后留着不发（待发还在、没有新请求）；前提成立的下一次启动才发出", async () => {
        let world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        ingest.loseNextResponse();
        expect(await confirm(window, draft)).toEqual({outcome: "uncertain"});
        expect(ingest.requests.filter((request) => request.method === "POST")).toHaveLength(1);

        // 重启成非发行构建：发送器不醒来；窗口读到的待发还在，页面标“开发构建”。
        worlds.splice(worlds.indexOf(world), 1);
        await world.close();
        world = await open({params: {release: false}});
        clock.advance(0);
        const offline = await world.window("offline");
        const index = await offline.messages.index({});
        expect(index.ok && index.value.network).toBe("dev");
        expect(index.ok && index.value.outbox.pending).toMatchObject([{draftId: draft.id}]);
        expect((await outboxOf(world)).pending).toMatchObject([{draftId: draft.id, sentEver: true}]);
        expect(ingest.requests.filter((request) => request.method === "POST")).toHaveLength(1);

        // 前提回来（再次重启成发行构建）：同一份重发，收件端仍只记一份。
        world = await restart(world);
        clock.advance(0);
        await waitUntil("the kept message is resent", async () => (await outboxOf(world)).sent.length === 1);
        expect(ingest.storedMessages()).toHaveLength(1);
        expect(ingest.requests.filter((request) => request.method === "POST")).toHaveLength(2);
    });

    it("限流：Retry-After 存进待发，重启后照样等到那时", async () => {
        let world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        ingest.script({status: 429, headers: {"Retry-After": "600"}, body: JSON.stringify({code: "rate_limited"})});

        expect(await confirm(window, draft)).toEqual({outcome: "uncertain"});
        const pending = (await outboxOf(world)).pending[0];
        expect(pending?.sentEver).toBe(true);
        expect(pending?.retryAfter).toBe(clock.now() + 600_000);

        world = await restart(world);
        clock.advance(0);
        // 还没到 Retry-After：不发。
        await world.window("again");
        expect(ingest.requests.filter((request) => request.method === "POST")).toHaveLength(1);
        clock.advance(600_000);
        await waitUntil("the message is sent after Retry-After", async () => (await outboxOf(world)).sent.length === 1);
    });

    it("放弃发送：删掉待发，不回到草稿", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        ingest.loseNextResponse();
        await confirm(window, draft);

        const abandoned = await window.messages.abandon({id: draft.id});
        expect(abandoned.ok && abandoned.value).toEqual({outcome: "abandoned"});
        expect((await outboxOf(world)).pending).toEqual([]);
        expect((await world.drafts())?.drafts).toEqual([]);
        const again = await window.messages.abandon({id: draft.id});
        expect(again.ok && again.value).toEqual({outcome: "missing"});
    });
});

describe("输出 11：被判不合格回到草稿", () => {
    it.each([
        ["invalid_message", 400, "invalid"],
        ["payload_too_large", 413, "too-large"],
    ] as const)("%s：回到同编号的草稿，版本重新开始、原因留着、待发清掉", async (code, status, reason) => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "被退回", body: "被退回的正文"});
        ingest.script({status, body: JSON.stringify({code})});

        expect(await confirm(window, draft)).toEqual({outcome: "returned"});
        expect((await outboxOf(world)).pending).toEqual([]);
        expect((await world.drafts())?.drafts).toMatchObject([{id: draft.id, title: "被退回", body: "被退回的正文", version: 1, returnedReason: reason}]);

        // 改字不清除原因（输出 11）。
        const saved = await window.messages.saveDraft({id: draft.id, version: 1, patch: {body: "改了"}});
        expect(saved.ok && saved.value.outcome).toBe("saved");
        expect((await world.drafts())?.drafts[0]?.returnedReason).toBe(reason);
    });

    it("退回时记一条诊断，写明原因、不含反馈的内容", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "独特的标题甲", body: "独特的正文乙", contact: "someone@example.com"});
        ingest.script({status: 400, body: JSON.stringify({code: "invalid_message"})});
        expect(await confirm(window, draft)).toEqual({outcome: "returned"});

        const [event, ...rest] = world.events("feedback.message-rejected");
        expect(rest).toEqual([]);
        expect(event?.data).toMatchObject({reason: "invalid"});
        const text = JSON.stringify(event);
        for (const content of ["独特的标题甲", "独特的正文乙", "someone@example.com"]) expect(text).not.toContain(content);
    });
});

describe("输出 11、13：被判不合格与放弃发送赛跑", () => {
    it("退回的内容已加回草稿、待发还没删的当口用户放弃发送：放弃赢，被放弃的反馈不复活成草稿", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window, {title: "被放弃的", body: "被放弃的正文"});
        const response = ingest.holdNext();
        const confirming = confirm(window, draft);
        await waitUntil("the request arrives", () => response.arrived());
        // 请求在途、待发已认领。挂住结算里对待发的条件写：它之前被退回的内容已经加回了草稿。
        const held = world.holdNext("outbox", "update");
        response.release({status: 400, body: JSON.stringify({code: "invalid_message"})});
        await held.arrived;
        expect((await world.drafts())?.drafts.map((entry) => entry.id)).toEqual([draft.id]);

        const abandoned = await window.messages.abandon({id: draft.id});
        expect(abandoned.ok && abandoned.value).toEqual({outcome: "abandoned"});
        held.release();
        await confirming;

        expect((await outboxOf(world)).pending).toEqual([]);
        expect((await world.drafts())?.drafts).toEqual([]);
    });
});

describe("搬动草稿与待发的两条记录：中途退出后启动时对账", () => {
    it("确认存了待发、没来得及删草稿就退出：重启后草稿被丢掉，不会重复发送", async () => {
        let world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        ingest.loseNextResponse();
        await confirm(window, draft);
        // 模拟“先存待发、再删草稿”之间退出：把草稿原样放回去。
        await world.writeDrafts(() => ({drafts: [draftOf(draft.id)]}));

        world = await restart(world);
        await waitUntil("the stale draft is dropped", async () => ((await world.drafts())?.drafts.length ?? 0) === 0);
    });

    it("上次运行在发送途中退出（attempt 没清）：启动时按发出过算，不能取消", async () => {
        let world = await open();
        const window = await world.window("w");
        await ingest.stop();
        const draft = await writtenDraft(window);
        await confirm(window, draft);
        await world.writeOutbox((state) => ({...state, pending: state.pending.map((item) => ({...item, attempt: true, sentEver: false}))}));

        world = await restart(world);
        const pending = (await outboxOf(world)).pending[0];
        expect(pending).toMatchObject({attempt: false, sentEver: true});
    });

    it("已发送的一行能从本机删除；超过 50 行时挤掉最旧的", async () => {
        const world = await open();
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        await confirm(window, draft);
        const deleted = await window.messages.deleteSent({id: draft.id});
        expect(deleted.ok && deleted.value).toEqual({deleted: true});
        expect((await outboxOf(world)).sent).toEqual([]);
        const again = await window.messages.deleteSent({id: draft.id});
        expect(again.ok && again.value).toEqual({deleted: false});

        await world.writeOutbox((state) => ({...state, sent: Array.from({length: 50}, (_, index) => ({draftId: `s${index}`, messageId: `m${index}`, title: `t${index}`, category: "other" as const, excerpt: "", sentAt: index}))}));
        const next = await writtenDraft(window, {title: "新的"});
        await confirm(window, next);
        const sent = (await outboxOf(world)).sent;
        expect(sent).toHaveLength(50);
        expect(sent[0]?.draftId).toBe("s1");
        expect(sent[49]?.title).toBe("新的");
    });
});

describe("输出 4、5、6 与验收 2：工具 feedback_draft", () => {
    it("新建：回编号，存成 Agent 的草稿（类别其他、归 Agent、来源会话）；A 带编号改；会话 B 得 draft-not-found", async () => {
        const world = await open();
        const created = await world.callDraftTool("sa", {title: "  标题 ", body: " 正文 "});
        expect(created.text).toContain("已交给用户审阅");
        const id = draftIdFrom(created);
        expect(created.text).toContain(id);
        expect((await world.drafts())?.drafts).toMatchObject([{id, origin: "agent", owner: "agent", sessionId: "sa", category: "other", title: "标题", body: "正文", edited: false, version: 1}]);

        const changed = await world.callDraftTool("sa", {title: "改过", body: "新正文", draft: id});
        expect(changed).toMatchObject({details: {draft: id}});
        expect((await world.drafts())?.drafts[0]).toMatchObject({title: "改过", body: "新正文", version: 2});

        expect(await world.callDraftTool("sb", {title: "t", body: "b", draft: id})).toMatchObject({status: "error", code: "draft-not-found"});
        expect(await world.callDraftTool("sa", {title: "t", body: "b", draft: "不存在的编号"})).toMatchObject({status: "error", code: "draft-not-found"});
    });

    it("用户打开之后 Agent 再改得 draft-taken；用户的草稿数不受影响", async () => {
        const world = await open();
        const window = await world.window("w");
        const created = await world.callDraftTool("sa", {title: "t", body: "b"});
        const id = draftIdFrom(created);
        await window.messages.openDraft({id});
        expect(await world.callDraftTool("sa", {title: "t2", body: "b2", draft: id})).toMatchObject({status: "error", code: "draft-taken"});
        // 归用户之后按用户的草稿计数：Agent 的名额空出来了。
        for (let index = 0; index < 3; index += 1) expect(await world.callDraftTool("sa", {title: `t${index}`, body: "b"})).not.toMatchObject({status: "error"});
        expect(await world.callDraftTool("sa", {title: "第四份", body: "b"})).toMatchObject({status: "error", code: "drafts-full"});
        const mine = await window.messages.newDraft({});
        expect(mine.ok && mine.value.outcome).toBe("created");
    });

    it("一个会话写满 3 份得 drafts-full，别的会话照写；全部 10 份满了谁都得 drafts-full", async () => {
        const world = await open();
        for (let index = 0; index < 3; index += 1) await world.callDraftTool("sa", {title: `a${index}`, body: "b"});
        expect(await world.callDraftTool("sa", {title: "多的", body: "b"})).toMatchObject({status: "error", code: "drafts-full"});
        for (const session of ["s1", "s2", "s3"]) {
            for (let index = 0; index < 3; index += 1) {
                const result = await world.callDraftTool(session, {title: `${session}${index}`, body: "b"});
                if (session === "s3" && index === 1) expect(result).toMatchObject({status: "error", code: "drafts-full"});
            }
        }
        expect((await world.drafts())?.drafts.filter((draft) => draft.owner === "agent")).toHaveLength(10);
    });

    it("用户逐份打开 Agent 的草稿、Agent 接着写：草稿总数守在 35 份，之后 Agent 再写得 drafts-full", async () => {
        const world = await open();
        const window = await world.window("w");
        const total = MAX_DRAFTS;
        for (let index = 0; index < total; index += 1) {
            const created = await world.callDraftTool(`s${Math.floor(index / 3)}`, {title: `t${index}`, body: "b"});
            expect(created).not.toMatchObject({status: "error"});
            // 打开之后归用户、Agent 的名额空出来：只靠名额的判断拦不住，总数才拦得住
            await window.messages.openDraft({id: draftIdFrom(created)});
        }
        expect((await world.drafts())?.drafts).toHaveLength(total);
        const full = await world.callDraftTool("s-new", {title: "多的", body: "b"});
        expect(full).toMatchObject({status: "error", code: "drafts-full"});
        // 这一种满（全部草稿 35 份）与名额满不同：话里要写出它，模型才知道不是换个会话就能写的。
        expect(full.text).toContain(`${MAX_DRAFTS} 份`);
        expect((await world.drafts())?.drafts).toHaveLength(total);
    });

    it("本机存不下草稿：storage-failed，话里说没有存下、不说已交给用户；记一条诊断", async () => {
        const world = await open();
        // 先有一次成功的写入，证明工具在这个场地里是通的、失败来自损坏的记录。
        expect(await world.callDraftTool("sa", {title: "好的", body: "b"})).not.toMatchObject({status: "error"});
        await world.corruptDrafts();
        const failed = await world.callDraftTool("sa", {title: "存不下", body: "b"});
        expect(failed).toMatchObject({status: "error", code: "storage-failed"});
        expect(failed.text).toContain("没有存下");
        expect(failed.text).not.toContain("已交给用户");
        expect(world.events("feedback.drafts-unwritable")).toHaveLength(1);
    });

    it.each([
        ["标题空", {title: "  ", body: "正文"}],
        ["正文空", {title: "标题", body: ""}],
        ["标题超长", {title: "字".repeat(101), body: "正文"}],
        ["正文超长", {title: "标题", body: "字".repeat(5001)}],
        ["标题含换行", {title: "两\n行", body: "正文"}],
    ] as const)("%s：invalid-draft，不写入", async (_name, args) => {
        const world = await open();
        expect(await world.callDraftTool("sa", args)).toMatchObject({status: "error", code: "invalid-draft"});
        expect((await world.drafts())?.drafts ?? []).toEqual([]);
    });

    it("草稿已经发出（不在草稿里了）：改它得 draft-not-found；窗口收到变化事件", async () => {
        const world = await open();
        const window = await world.window("w");
        const changed: string[] = [];
        await window.messages.events.draftChanged.subscribe({}, (summary) => void changed.push(summary.title));
        const created = await world.callDraftTool("sa", {title: "写的", body: "b"});
        const id = draftIdFrom(created);
        await waitUntil("the agent draft event arrives", () => changed.includes("写的"));
        await window.messages.openDraft({id});
        const read = await window.messages.readDraft({id});
        const draft = read.ok ? read.value.draft : null;
        expect(draft).not.toBeNull();
        expect(await window.messages.confirm({id, version: draft?.version ?? 0, environment: null})).toMatchObject({ok: true, value: {outcome: "recorded"}});
        expect(await world.callDraftTool("sa", {title: "t", body: "b", draft: id})).toMatchObject({status: "error", code: "draft-not-found"});
    });
});

describe("联网的前提不成立", () => {
    it("非发行构建：照样能写草稿，确认回 failed、不发请求", async () => {
        const world = await open({params: {release: false}});
        const window = await world.window("w");
        const draft = await writtenDraft(window);
        expect(await confirm(window, draft)).toEqual({outcome: "failed"});
        expect(ingest.requests).toEqual([]);
        expect((await world.drafts())?.drafts).toHaveLength(1);
        const index = await window.messages.index({});
        expect(index.ok && index.value.network).toBe("dev");
    });
});

describe("classifyMessageResponse：码与状态都对得上才算明确", () => {
    const retry = (): number | null => 120_000;
    it.each([
        [201, {duplicate: false}, {kind: "accepted", duplicate: false}],
        [200, {duplicate: true}, {kind: "accepted", duplicate: true}],
        [400, {code: "invalid_message"}, {kind: "rejected", reason: "invalid"}],
        [413, {code: "payload_too_large"}, {kind: "rejected", reason: "too-large"}],
    ] as const)("%d %j", (status, body, expected) => {
        expect(classifyMessageResponse(status, JSON.stringify(body), retry)).toEqual(expected);
    });

    it.each([
        [429, {code: "rate_limited"}, 120_000],
        [503, {code: "storage_full"}, 120_000],
        [503, {code: "unavailable"}, null],
        [400, {code: "payload_too_large"}, null],
        [200, {duplicate: false}, null],
        [201, {duplicate: true}, null],
        [500, {}, null],
        [400, {code: "something_new"}, null],
    ] as const)("%d %j 结果不明", (status, body, retryAfterMs) => {
        const result = classifyMessageResponse(status, JSON.stringify(body), retry);
        expect(result).toMatchObject({kind: "unclear", status, retryAfterMs});
    });

    it("回应体读不出来：结果不明", () => {
        expect(classifyMessageResponse(201, "<html>", retry).kind).toBe("unclear");
    });
});
