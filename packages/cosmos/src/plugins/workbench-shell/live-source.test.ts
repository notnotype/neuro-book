/**
 * 前后端联调：浏览器侧的数据来源与工作台状态，经真实 HTTP 打真实启动的服务端；订阅源与 LLBot 是本机回环假服务。
 */

import {afterEach, expect, setDefaultTimeout, test} from "bun:test";

import {createNotificationQueue} from "@notnotype/nb-ui/notifications";

import {startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startFakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {seedRssSource} from "cosmos/server/testing/seed";
import {startTestApp} from "cosmos/server/testing/test-app";
import {waitUntil} from "cosmos/server/testing/wait";

import {createApiRequest} from "./web/api/http";
import {createCosmosServices} from "./web/api/services";
import type {MemoryPort} from "./web/data/memory";
import {createDataSource} from "./web/data/source";
import {createWorkbench} from "./web/state/workbench";

setDefaultTimeout(30_000);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

const QQ = "cosmos.channels.qq";

test("少看即刻记给后端、撤销即撤回；推 QQ 走真实接口，未配置时改为复制", async () => {
    const feeds = startFakeFeedServer();
    cleanups.push(() => feeds.stop());
    const llbot = startFakeLlbot();
    cleanups.push(() => llbot.stop());
    const app = await startTestApp({clock: new ManualClock(Date.parse("2026-12-17T08:00:00.000Z")), settings: {"qq.llbotBaseUrl": llbot.url}});
    cleanups.push(() => app.stop());
    await seedRssSource(app, feeds, {name: "液冷周刊", path: "/cooling.xml", items: [{guid: "a", title: "快接头良率复盘", description: "良率 80%。"}]});

    const request = createApiRequest((path, init) => fetch(`${app.baseUrl}${path}`, init));
    const memory: MemoryPort = {read: async () => null, write: async () => ({status: "conflict"})};
    const notifications = createNotificationQueue();
    const copied: string[] = [];
    const workbench = createWorkbench({
        loadSource: () => createDataSource({request, loadSample: () => Promise.reject(new Error("不该读示例数据")), memory, now: () => 0}),
        services: createCosmosServices(request),
        memory,
        clock: new ManualClock(0),
        notifications,
        applyAppearance: () => undefined,
        copyText: async (text) => void copied.push(text),
        connection: {state: () => "online", onChange: () => () => undefined},
    });
    cleanups.push(() => workbench.dispose());
    await workbench.start();
    const card = workbench.cards.value.find((entry) => entry.kind === "deep_article")!;
    const db = app.sqlite();
    const feedbackRows = (): number => db.query<{n: number}, []>("SELECT count(*) AS n FROM feed_feedback").get()!.n;

    workbench.mute(card);
    expect(workbench.cards.value).toEqual([]);
    await waitUntil(() => feedbackRows() === 1);
    notifications.notifications.value.at(-1)!.action!.run();
    await waitUntil(() => feedbackRows() === 0);
    expect(workbench.cards.value).toEqual([card]);

    await workbench.pushToQq(card);
    expect(copied).toEqual(["快接头良率复盘\n良率 80%。"]);
    expect(llbot.sent).toEqual([]);

    await app.api(QQ, "POST", "/rules", {name: "值班推送", target: {kind: "private", userId: "556677889", alias: "值班"}});
    await workbench.pushToQq(card);
    expect(llbot.sent).toHaveLength(1);
    expect(llbot.sent[0]!.text).toContain("快接头良率复盘");

    await app.api(QQ, "POST", "/rules", {name: "周报推送", target: {kind: "private", userId: "998877665", alias: "周报"}});
    workbench.open(card, null);
    await workbench.pushToQq(card);
    const choice = workbench.pushChoice.value!;
    expect(choice.targets.map((target) => target.alias)).toEqual(["值班", "周报"]);
    await workbench.pushToQq(card, choice.targets[1]!.ruleId);
    expect(llbot.sent.map((message) => message.targetId)).toEqual([556677889, 998877665]);
});
