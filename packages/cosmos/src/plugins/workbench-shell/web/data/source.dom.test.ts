/**
 * 数据层：按整理插件在不在选数据来源、“少看”即时记录并可撤回、推 QQ 的几种结果、写 `memory/` 时不盖掉别人的修改。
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
            if (expectedHash === null ? files.has(path) : files.get(path) !== expectedHash) return {status: "conflict"};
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

});

const FEEDBACK = "POST /api/cosmos.digest/feedback";
const RECORDED = {[FEED_ROUTE]: {body: FEED}, [FEEDBACK]: {status: 201, body: {ok: true, feedbackId: "fb_1"}}, "DELETE /api/cosmos.digest/feedback/fb_1": {body: {removed: true}}};

/** 接在假后端上的工作台。`hold` 里的请求等用例放行才回。 */
function workbenchOver(routes: Record<string, {readonly status?: number; readonly body: unknown}>, hold?: {readonly route: string; readonly until: Promise<void>}) {
    const {request, sent} = backend(routes);
    const held: typeof request = async (method, path, body, options) => {
        if (hold !== undefined && `${method} ${path}` === hold.route) await hold.until;
        return request(method, path, body, options);
    };
    const memory = memoryFolder().port;
    const notifications = createNotificationQueue();
    const clock = new ManualClock();
    const copied: string[] = [];
    const clipboard = {blocked: false};
    const workbench = createWorkbench({
        loadSource: () => createDataSource({request: held, loadSample: noSample, memory, now: () => 0}),
        services: createCosmosServices(held),
        memory,
        clock,
        notifications,
        applyAppearance: () => undefined,
        copyText: async (text) => {
            if (clipboard.blocked) throw new Error("clipboard blocked");
            copied.push(text);
        },
        connection: {state: () => "online", onChange: () => () => undefined},
    });
    const toast = () => notifications.notifications.value.at(-1);
    const calls = () => sent.filter((entry) => entry.method !== "GET").map((entry) => `${entry.method} ${entry.path}`);
    return {workbench, notifications, sent, clock, copied, clipboard, toast, calls};
}

describe("少看与撤销", () => {
    it("点击时就记给后端；撤销条上撤销即向后端撤回并把卡片放回；过了时间撤销条收走、记录保留", async () => {
        const {workbench, notifications, clock, toast, calls} = workbenchOver(RECORDED);
        await workbench.start();

        workbench.mute(CARD);
        expect(workbench.cards.value).toEqual([]);
        await vi.waitFor(() => expect(calls()).toEqual([FEEDBACK]));
        toast()!.action!.run();
        expect(workbench.cards.value).toEqual([CARD]);
        expect(notifications.notifications.value).toEqual([]);
        await vi.waitFor(() => expect(calls()).toEqual([FEEDBACK, "DELETE /api/cosmos.digest/feedback/fb_1"]));

        workbench.mute(CARD);
        clock.advance(MUTE_UNDO_MS - 1);
        expect(toast()?.action).toBeDefined();
        clock.advance(1);
        expect(notifications.notifications.value).toEqual([]);
        expect(workbench.cards.value).toEqual([]);
        expect(calls().filter((call) => call.startsWith("DELETE"))).toHaveLength(1);
        workbench.dispose();
    });

    it("记录请求还没回来就撤销：等它回来再撤回", async () => {
        let release = (): void => {};
        const until = new Promise<void>((resolve) => {
            release = resolve;
        });
        const {workbench, toast, calls} = workbenchOver(RECORDED, {route: FEEDBACK, until});
        await workbench.start();

        workbench.mute(CARD);
        toast()!.action!.run();
        expect(workbench.cards.value).toEqual([CARD]);
        expect(calls()).toEqual([]);
        release();

        await vi.waitFor(() => expect(calls()).toEqual([FEEDBACK, "DELETE /api/cosmos.digest/feedback/fb_1"]));
        workbench.dispose();
    });

    it("记录失败时卡片回来并说明；撤回失败时卡片重新收起，可以重试", async () => {
        const failed = workbenchOver({[FEED_ROUTE]: {body: FEED}, [FEEDBACK]: {status: 500, body: {error: {code: "db_failed", message: "写不进去"}}}});
        await failed.workbench.start();
        failed.workbench.mute(CARD);
        await vi.waitFor(() => expect(failed.toast()?.tone).toBe("danger"));
        expect(failed.workbench.cards.value).toEqual([CARD]);
        expect(failed.notifications.notifications.value).toHaveLength(1);
        failed.workbench.dispose();

        const routes: Record<string, {readonly status?: number; readonly body: unknown}> = {...RECORDED, "DELETE /api/cosmos.digest/feedback/fb_1": {status: 500, body: {error: {code: "db_failed", message: "撤不掉"}}}};
        const {workbench, toast} = workbenchOver(routes);
        await workbench.start();
        workbench.mute(CARD);
        toast()!.action!.run();
        await vi.waitFor(() => expect(toast()?.tone).toBe("danger"));
        expect(workbench.cards.value).toEqual([]);
        // 重试入口只此一处，不自己消失
        expect(toast()?.duration).toBe(0);

        routes["DELETE /api/cosmos.digest/feedback/fb_1"] = {body: {removed: true}};
        toast()!.action!.run();
        await vi.waitFor(() => expect(workbench.cards.value).toEqual([CARD]));
        workbench.dispose();
    });
});

describe("少看之后首页又变了", () => {
    it("对已经收起的内容再点一次不再记一条；期间重读过首页、里面没有它了，撤销后照样回来", async () => {
        const routes: Record<string, {readonly status?: number; readonly body: unknown}> = {...RECORDED, "DELETE /api/cosmos.digest/feedback/fb_1": {body: {removed: true}}};
        const {workbench, toast, calls} = workbenchOver(routes);
        await workbench.start();

        workbench.mute(CARD);
        workbench.mute(CARD);
        await vi.waitFor(() => expect(calls()).toEqual([FEEDBACK]));

        routes[FEED_ROUTE] = {body: {...FEED, cards: []}};
        await workbench.reload();
        routes[FEED_ROUTE] = {body: FEED};
        toast()!.action!.run();

        await vi.waitFor(() => expect(workbench.cards.value).toEqual([CARD]));
        expect(calls().filter((call) => call === FEEDBACK)).toHaveLength(1);
        workbench.dispose();
    });
});

describe("推 QQ", () => {
    const PUSH = "POST /api/cosmos.digest/push";
    const SENT = {body: {status: "sent", errorCode: null, target: "值班"}};

    it("请求没回来时同一张卡不重复推，别的卡照推；回来前换了内容不弹目标菜单", async () => {
        let release = (): void => {};
        const until = new Promise<void>((resolve) => {
            release = resolve;
        });
        const routes = {
            [FEED_ROUTE]: {body: FEED},
            [PUSH]: {status: 409, body: {error: {code: "target_required", message: "选一个"}}},
            "GET /api/cosmos.channels.qq/rules": {body: {rules: [{id: "rule_a", name: "值班推送", targetLabel: "值班", enabled: true}]}},
        };
        const {workbench, sent} = workbenchOver(routes, {route: PUSH, until});
        await workbench.start();
        const other = {...CARD, itemId: "item-2"};

        workbench.open(CARD, null);
        const pending = [workbench.pushToQq(CARD), workbench.pushToQq(CARD), workbench.pushToQq(other)];
        expect([...workbench.pushing.value]).toEqual(["article:item-1", "article:item-2"]);
        workbench.close();
        release();
        await Promise.all(pending);

        expect(sent.filter((entry) => entry.method === "POST")).toHaveLength(2);
        expect(workbench.pushing.value.size).toBe(0);
        expect(workbench.pushChoice.value).toBeNull();
        workbench.dispose();
    });

    it("超时说明不确定有没有发到；复制被浏览器拒绝时提示上可以再点一次", async () => {
        const routes: Record<string, {readonly status?: number; readonly body: unknown}> = {[FEED_ROUTE]: {body: FEED}, [PUSH]: SENT};
        const {workbench, copied, clipboard, toast} = workbenchOver(routes);
        await workbench.start();

        routes[PUSH] = {body: {status: "failed", errorCode: "timeout", target: "值班"}};
        await workbench.pushToQq(CARD);
        expect(toast()).toMatchObject({tone: "danger", message: {key: "toast.pushTimeout", params: {target: "值班"}}});

        routes[PUSH] = {status: 409, body: {error: {code: "qq_not_configured", message: "没配"}}};
        clipboard.blocked = true;
        await workbench.pushToQq(CARD);
        expect(toast()).toMatchObject({tone: "danger", message: {key: "toast.copyFailed"}});
        clipboard.blocked = false;
        toast()!.action!.run();
        await vi.waitFor(() => expect(toast()).toMatchObject({tone: "info", message: {key: "toast.pushCopied"}}));
        expect(copied).toHaveLength(1);
        workbench.dispose();
    });

    it("没有推送目标或后端没装推送时复制文本；推出去、冷却、LLBot 连不上各自照实说", async () => {
        const routes: Record<string, {readonly status?: number; readonly body: unknown}> = {[FEED_ROUTE]: {body: FEED}};
        const {workbench, sent, copied, toast} = workbenchOver(routes);
        await workbench.start();

        await workbench.pushToQq(CARD);
        expect(copied).toEqual(["一篇长文\n摘要"]);
        routes[PUSH] = {status: 409, body: {error: {code: "qq_not_configured", message: "没配"}}};
        await workbench.pushToQq(CARD);
        expect(copied).toHaveLength(2);
        expect(toast()?.tone).toBe("info");
        expect(sent.at(-1)?.body).toEqual({kind: "deep_article", id: "item-1"});

        routes[PUSH] = {body: {status: "sent", errorCode: null, target: "值班"}};
        await workbench.pushToQq(CARD);
        expect(toast()).toMatchObject({tone: "success", message: {key: "toast.pushed", params: {target: "值班"}}});
        routes[PUSH] = {body: {status: "skipped", errorCode: "cooldown", target: "值班"}};
        await workbench.pushToQq(CARD);
        expect(toast()).toMatchObject({tone: "warning", message: {key: "toast.pushCooldown"}});
        routes[PUSH] = {body: {status: "failed", errorCode: "network", target: "值班"}};
        await workbench.pushToQq(CARD);
        expect(toast()).toMatchObject({tone: "danger", message: {key: "toast.pushUnreachable"}});
        toast()!.action!.run();
        await vi.waitFor(() => expect(copied).toHaveLength(3));
        workbench.dispose();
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
