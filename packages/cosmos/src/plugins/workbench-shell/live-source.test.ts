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

test("数据与维护接口：返回数据目录/SQLite/缓存统计、脱敏同步历史、清理过期图片缓存并导出 memory/ 备份", async () => {
    const clock = new ManualClock(Date.parse("2026-12-18T08:00:00.000Z"));
    const app = await startTestApp({clock});
    cleanups.push(() => app.stop());

    // 写入一份记忆文档与一条含敏感片段的同步错误记录，验证维护总览自动脱敏
    await Bun.write(`${app.stateRoot}/memory/PROFILE.md`, "# 我的画像\n- AI Infra\n");
    await Bun.write(`${app.stateRoot}/memory/notes.md`, "# 研究笔记\n> 摘录内容\n");
    const {mkdirSync, writeFileSync} = await import("node:fs");
    const {join} = await import("node:path");
    mkdirSync(join(app.stateRoot, "media-cache"), {recursive: true});
    writeFileSync(join(app.stateRoot, "media-cache", "old_sample.png"), new Uint8Array(256));

    // 通过 SQLite 插入一条过期缓存与一条同步失败记录
    const {Database} = await import("bun:sqlite");
    const db = new Database(join(app.stateRoot, "cosmos.sqlite"));
    cleanups.push(() => db.close());
    const oldTs = clock.now() - 40 * 86_400_000;
    db.query(
        `INSERT INTO media_assets (id, source_url, sha256, mime_type, byte_size, file_name, referer, created_at, last_accessed_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).run("med_old12345", "https://img.example.com/old.png", "abc123", "image/png", 256, "old_sample.png", oldTs, oldTs);
    db.query(
        `INSERT INTO sources (id, name, kind, enabled, config_json, created_at, updated_at)
         VALUES ('src_demo', '示例源', 'rss', 1, '{}', ?, ?)`,
    ).run(clock.now(), clock.now());
    db.query(
        `INSERT INTO ingest_runs (id, source_id, trigger_kind, status, fetched_count, created_count, updated_count, duplicate_count, error_code, error_message, started_at, finished_at)
         VALUES ('run_1', 'src_demo', 'manual', 'failed', 0, 0, 0, 0, 'http_error', 'proxy https://user:topsecret@proxy.example:7890 rejected token=abcd1234', ?, ?)`,
    ).run(clock.now(), clock.now());

    const overview = await app.api<{
        stateRoot: string;
        database: {byteSize: number; counts: {sources: number; ingestRuns: number}};
        media: {entryCount: number; diskFileCount: number; diskBytes: number};
        memory: {files: Array<{path: string}>};
        recentRuns: Array<{sourceName: string; errorSummary: string | null}>;
    }>("cosmos.workbench-shell", "GET", "/maintenance/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.stateRoot).toBe(app.stateRoot);
    expect(overview.body.database.byteSize).toBeGreaterThan(0);
    expect(overview.body.media.entryCount).toBe(1);
    expect(overview.body.media.diskBytes).toBe(256);
    expect(overview.body.memory.files.map((f) => f.path)).toEqual(["PROFILE.md", "notes.md"]);
    expect(overview.body.recentRuns[0]?.errorSummary).not.toContain("topsecret");
    expect(overview.body.recentRuns[0]?.errorSummary).not.toContain("abcd1234");

    // 清理 30 天前过期图片缓存
    const pruned = await app.api<{removedEntries: number; removedFiles: number; freedBytes: number; remainingEntries: number}>(
        "cosmos.media",
        "POST",
        "/prune",
        {maxAgeDays: 30},
    );
    expect(pruned.status).toBe(200);
    expect(pruned.body.removedEntries).toBe(1);
    expect(pruned.body.removedFiles).toBe(1);
    expect(pruned.body.freedBytes).toBe(256);
    expect(pruned.body.remainingEntries).toBe(0);

    // 导出 JSON 与 Markdown 记忆文档备份
    const jsonBackup = await app.api<{schema: string; files: Array<{path: string; content: string}>}>(
        "cosmos.workbench-shell",
        "GET",
        "/maintenance/memory-backup?format=json",
    );
    expect(jsonBackup.status).toBe(200);
    expect(jsonBackup.body.schema).toBe("cosmos.memory-backup/v1");
    expect(jsonBackup.body.files.map((f) => f.path)).toEqual(["PROFILE.md", "notes.md"]);

    const mdBackup = await app.api<string>(
        "cosmos.workbench-shell",
        "GET",
        "/maintenance/memory-backup?format=markdown",
    );
    expect(mdBackup.status).toBe(200);
    expect(mdBackup.body).toContain("## memory/PROFILE.md");
    expect(mdBackup.body).toContain("AI Infra");
});
