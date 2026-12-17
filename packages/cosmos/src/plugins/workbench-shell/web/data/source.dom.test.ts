/**
 * 数据层：按整理插件在不在选数据来源、反馈在撤销时间过后才发给后端、写 `memory/` 时不盖掉别人的修改。
 */

import {describe, expect, it, vi} from "vitest";

import {createNotificationQueue} from "@notnotype/nb-ui/notifications";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import {parseVocab} from "cosmos/shared/vocab-doc";

import type {DeepArticleCard, FeedView, SamplePayload} from "../../shared/dto";
import {createApiRequest} from "../api/http";
import {createCosmosServices} from "../api/services";
import {createMemoryEditor} from "../state/memory-editor";
import {createWorkbench, MUTE_UNDO_MS} from "../state/workbench";
import {appendExcerpt, writeVocabReview} from "./memory";
import type {MemoryPort} from "./memory";
import {createDataSource} from "./source";

const CARD: DeepArticleCard = {
    kind: "deep_article",
    itemId: "item-1",
    title: "一篇长文",
    summary: "摘要",
    sourceName: "RSS",
    publishedAt: Date.parse("2026-12-17T08:00:00.000Z"),
    readMinutes: 6,
    score: 90,
    reasons: ["关注领域"],
};

interface Sent {
    readonly method: string;
    readonly path: string;
    readonly body: unknown;
}

/** 按“方法 路径”回 JSON；没列出的一律按插件没装回 404。 */
function backend(routes: Readonly<Record<string, {readonly status?: number; readonly body: unknown}>>) {
    // 每次请求现查一遍，用例可以中途改后端的回应
    const sent: Sent[] = [];
    const request = createApiRequest(async (path, init) => {
        const method = init?.method ?? "GET";
        sent.push({method, path, body: typeof init?.body === "string" ? JSON.parse(init.body) as unknown : null});
        const route = routes[`${method} ${path}`];
        if (route === undefined) return new Response("404 Not Found", {status: 404});
        return Response.json(route.body, {status: route.status ?? 200});
    });
    return {request, sent};
}

/** `beforeWrite` 模拟研究机器人在读和写之间改了同一个文件。 */
function memoryFolder(beforeWrite?: (files: Map<string, string>) => void) {
    const files = new Map<string, string>();
    let interfere = beforeWrite;
    const port: MemoryPort = {
        async read(path) {
            const content = files.get(path);
            return content === undefined ? null : {content, hash: content};
        },
        async write(path, content, expectedHash) {
            interfere?.(files);
            interfere = undefined;
            if (expectedHash !== undefined && files.get(path) !== expectedHash) return {status: "conflict"};
            files.set(path, content);
            return {status: "ok", hash: content};
        },
    };
    return {port, files};
}

const noSample = async (): Promise<SamplePayload> => {
    throw new Error("不该读示例数据");
};

const FEED: FeedView = {cards: [CARD], generatedAt: 0, domains: []};
const FEED_ROUTE = "GET /api/cosmos.digest/feed?limit=30";

describe("数据来源", () => {
    it("整理插件没装时用示例数据，装了就读后端，后端出错时照实报错", async () => {
        const memory = memoryFolder().port;
        const options = {loadSample: noSample, memory, now: () => 0};

        await expect(createDataSource({...options, request: backend({}).request})).resolves.toMatchObject({kind: "sample"});
        await expect(createDataSource({...options, request: backend({[FEED_ROUTE]: {status: 404, body: {error: {code: "not-found", message: "没有这个插件"}}}}).request}))
            .resolves.toMatchObject({kind: "sample"});

        const live = await createDataSource({...options, request: backend({[FEED_ROUTE]: {body: FEED}}).request});
        expect(live.kind).toBe("live");
        await expect(live.feed()).resolves.toEqual(FEED);
        // 值守插件单独没装：首页照常，只是没有值守状态
        await expect(live.watchdog()).resolves.toEqual({status: null, alerts: []});

        await expect(createDataSource({...options, request: backend({[FEED_ROUTE]: {status: 500, body: {error: {code: "db_failed", message: "数据库打不开"}}}}).request}))
            .rejects.toThrow("数据库打不开");
    });

    it("少看在撤销时间过后才记给后端，撤销过的不记", async () => {
        const {request, sent} = backend({[FEED_ROUTE]: {body: FEED}, "POST /api/cosmos.digest/feedback": {body: {ok: true}}});
        const clock = new ManualClock();
        const notifications = createNotificationQueue();
        const memory = memoryFolder().port;
        const workbench = createWorkbench({
            loadSource: () => createDataSource({request, loadSample: noSample, memory, now: () => 0}),
            services: createCosmosServices(request),
            memory,
            clock,
            notifications,
            applyAppearance: () => undefined,
            copyText: async () => undefined,
            connection: {state: () => "online", onChange: () => () => undefined},
        });
        await workbench.start();
        const feedback = () => sent.filter((entry) => entry.path === "/api/cosmos.digest/feedback");

        workbench.mute(CARD);
        notifications.notifications.value.at(-1)!.action!.run();
        clock.advance(MUTE_UNDO_MS);
        expect(feedback()).toEqual([]);
        expect(workbench.cards.value).toHaveLength(1);

        workbench.mute(CARD);
        expect(workbench.cards.value).toHaveLength(0);
        clock.advance(MUTE_UNDO_MS - 1);
        expect(feedback()).toEqual([]);
        clock.advance(1);
        await vi.waitFor(() => expect(feedback()).toEqual([{method: "POST", path: "/api/cosmos.digest/feedback", body: {itemId: "item-1", signal: "less"}}]));

        // 撤销窗口里应用被拆掉（关页面）：还是要记给后端
        workbench.mute(CARD);
        workbench.dispose();
        await vi.waitFor(() => expect(feedback()).toHaveLength(2));
    });
});

describe("实时数据", () => {
    const groups = {groups: [{id: "g1", alias: "核心群", maskedId: "12***78", enabled: true, priority: 1, lastPolledAt: null, messageCount: 0, lastError: null}]};
    const status = (qq: "healthy" | "degraded") => ({body: {
        state: qq === "degraded" ? "degraded" : "watching",
        summary: "",
        activeSources: 1,
        openAlerts: 0,
        lastBeatIso: "2026-12-17T08:00:00.000Z",
        channels: [{id: "qq", name: "QQ", status: qq, detail: qq === "degraded" ? "拉取失败" : "1 个监听群"}],
    }});

    function workbenchOver(routes: Record<string, {readonly status?: number; readonly body: unknown}>) {
        const {request, sent} = backend(routes);
        const memory = memoryFolder().port;
        const notifications = createNotificationQueue();
        const workbench = createWorkbench({
            loadSource: () => createDataSource({request, loadSample: noSample, memory, now: () => 0}),
            services: createCosmosServices(request),
            memory,
            clock: new ManualClock(),
            notifications,
            applyAppearance: () => undefined,
            copyText: async () => undefined,
            connection: {state: () => "online", onChange: () => () => undefined},
        });
        return {workbench, notifications, sent};
    }

    it("重连要等监听群拉取成功、值守恢复才算数；收起过的同一次断连不再弹", async () => {
        const routes: Record<string, {readonly status?: number; readonly body: unknown}> = {
            [FEED_ROUTE]: {body: FEED},
            "GET /api/cosmos.watchdog/status": status("degraded"),
            "GET /api/cosmos.watchdog/alerts?status=open&limit=20": {body: {alerts: []}},
            "GET /api/cosmos.channels.qq/groups": {body: groups},
            "POST /api/cosmos.channels.qq/probe": {body: {ok: true, latencyMs: 3, message: "ok"}},
            "POST /api/cosmos.channels.qq/groups/g1/poll": {body: {status: "failed"}},
        };
        const {workbench, sent} = workbenchOver(routes);
        await workbench.start();
        expect(workbench.recovery.value).toBe("down");

        await workbench.reconnect();
        expect(sent.some((entry) => entry.path === "/api/cosmos.channels.qq/groups/g1/poll")).toBe(true);
        expect(workbench.recovery.value).toBe("failed");

        workbench.dismissRecovery();
        await workbench.refreshWatchdog();
        expect(workbench.recovery.value).toBe("hidden");

        routes["GET /api/cosmos.watchdog/status"] = status("healthy");
        await workbench.refreshWatchdog();
        routes["GET /api/cosmos.watchdog/status"] = status("degraded");
        await workbench.refreshWatchdog();
        expect(workbench.recovery.value).toBe("down");

        routes["GET /api/cosmos.watchdog/status"] = status("healthy");
        await workbench.reconnect();
        expect(workbench.recovery.value).toBe("recovered");
        workbench.dispose();
    });

    it("同步时有来源没拉到就照实说，不报成功", async () => {
        const {workbench, notifications} = workbenchOver({
            [FEED_ROUTE]: {body: FEED},
            "GET /api/cosmos.channels.qq/groups": {body: groups},
            "POST /api/cosmos.channels.qq/groups/g1/poll": {body: {status: "failed"}},
        });
        await workbench.start();

        await workbench.sync();

        expect(notifications.notifications.value.at(-1)).toMatchObject({tone: "warning"});
        workbench.dispose();
    });
});

describe("写回 memory/", () => {
    it("摘录期间别人改过 notes.md 时重读再追加，两边都留下", async () => {
        const memory = memoryFolder((files) => files.set("notes.md", "# 研究笔记\n\n机器人刚写的一段\n"));
        memory.files.set("notes.md", "# 研究笔记\n");

        await appendExcerpt(memory.port, {quote: "第一行\n第二行", title: "一篇长文", source: "RSS"}, Date.parse("2026-12-17T08:00:00.000Z"));

        const notes = memory.files.get("notes.md")!;
        expect(notes).toContain("机器人刚写的一段");
        expect(notes).toContain("> 第一行\n> 第二行");
        expect(notes).toContain("摘自《一篇长文》· RSS · 2026-12-17");
    });

    it("notes.md 还不存在时连着摘录两段，两段都在", async () => {
        const memory = memoryFolder();

        await Promise.all(["第一段", "第二段"].map((quote) => appendExcerpt(memory.port, {quote, title: "一篇长文", source: "RSS"}, 0)));

        expect(memory.files.get("notes.md")).toContain("> 第一段");
        expect(memory.files.get("notes.md")).toContain("> 第二段");
    });

    it("编辑中的文件被别处建出来或改过时不盖掉，草稿留着，再保存一次才覆盖", async () => {
        const memory = memoryFolder();
        const editor = createMemoryEditor(memory.port);
        await editor.open();
        editor.edit("我写的");
        memory.files.set("notes.md", "机器人写的");

        await expect(editor.save()).resolves.toBe("conflict");
        expect(memory.files.get("notes.md")).toBe("机器人写的");
        expect(editor.drafts.value["notes.md"].text).toBe("我写的");

        await expect(editor.save()).resolves.toBe("saved");
        expect(memory.files.get("notes.md")).toBe("我写的");
    });

    it("没读到过的文件不能保存", async () => {
        const writes: string[] = [];
        const editor = createMemoryEditor({
            read: async () => {
                throw new Error("读不到");
            },
            write: async (path) => {
                writes.push(path);
                return {status: "ok", hash: "h"};
            },
        });

        await expect(editor.open()).rejects.toThrow("读不到");
        editor.edit("盲写");

        await expect(editor.save()).resolves.toBe("skipped");
        expect(writes).toEqual([]);
    });

    it("背单词的结果按 vocab.md 的格式写回，认识升一级", async () => {
        const memory = memoryFolder();
        const card = {term: "backpressure", meaning: "背压", example: "Apply backpressure.", level: 2, isNew: false};

        const result = await writeVocabReview(memory.port, card, "know", Date.parse("2026-12-17T08:00:00.000Z"));

        expect(result).toEqual({level: 3, mastered: false});
        expect(parseVocab(memory.files.get("vocab.md")!)).toEqual([expect.objectContaining({term: "backpressure", level: 3})]);
    });
});
