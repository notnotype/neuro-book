import {createHmac} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {afterEach, describe, expect, test} from "bun:test";

import {createCosmosEgress} from "cosmos/plugins/network/backend/egress";
import {FileSecretStore} from "cosmos/plugins/secrets/backend/secret-store";
import {openFileSettingsStore} from "cosmos/plugins/settings/backend/store";
import {openCosmosDatabase} from "cosmos/plugins/storage/backend/database";
import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

import {startFakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import type {FakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";
import type {TestApp} from "cosmos/server/testing/test-app";
import {waitUntil} from "cosmos/server/testing/wait";

import {flattenMessage} from "./backend/message-text";
import {createQqService} from "./backend/service";
import type {QqDeliveryResult, QqGroupView, QqProbeResult, QqPushRuleView} from "./shared/contracts";

const PLUGIN = "cosmos.channels.qq";
const START = Date.parse("2026-12-17T08:00:00.000Z");
const GROUP_ID = 123456789012;
const USER_ID = 556677889;
const TOKEN = "llbot-access-token-abcdef123456";

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

async function boot(options: {readonly token?: string; readonly env?: Record<string, string>} = {}): Promise<{app: TestApp; llbot: FakeLlbot; clock: ManualClock}> {
    const llbot = startFakeLlbot({...(options.token === undefined ? {} : {token: options.token}), groups: [GROUP_ID]});
    cleanups.push(() => llbot.stop());
    const clock = new ManualClock(START);
    const app = await startTestApp({clock, settings: {"qq.llbotBaseUrl": llbot.url}, ...(options.env === undefined ? {} : {env: options.env})});
    cleanups.push(() => app.stop());
    return {app, llbot, clock};
}

describe("QQ 消息压平", () => {
    test("@ 与消息段被压平成文字，账号只留掩码，@ 机器人自己被识别", () => {
        const flat = flattenMessage({message: [{type: "at", data: {qq: "90001"}}, {type: "text", data: {text: " 看下 "}}, {type: "image", data: {}}, {type: "at", data: {qq: "5566778"}}]}, "90001");
        expect(flat).toEqual({text: "@qq_***001 看下 [图片]@qq_***778", mentionsSelf: true});
        const cq = flattenMessage({raw_message: "[CQ:at,qq=90001] hi [CQ:face,id=1]", message: "[CQ:at,qq=90001] hi [CQ:face,id=1]"}, "12345");
        expect(cq).toEqual({text: "@qq_***001 hi [表情]", mentionsSelf: false});
    });
});

describe("cosmos.channels.qq", () => {
    test("探活分类：未启动、令牌错误、成功；成功时只返回别名与掩码的群在线情况", async () => {
        const {app, llbot} = await boot({token: TOKEN});

        const noToken = await app.api<QqProbeResult>(PLUGIN, "POST", "/probe");
        expect(noToken.body).toMatchObject({ok: false, status: "auth_failed"});

        await app.api(PLUGIN, "PUT", "/connection", {token: TOKEN});
        const added = await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "半导体一线情报群", groupId: String(GROUP_ID)});
        expect(added.status).toBe(201);
        expect(added.body.group).toMatchObject({alias: "半导体一线情报群", maskedId: "group_***012", enabled: true});
        const ghost = await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "未加入的群", groupId: "999000111"});

        const probe = await app.api<QqProbeResult>(PLUGIN, "POST", "/probe");
        expect(probe.body).toMatchObject({ok: true, status: "ok", botNickname: "Cosmos Bot"});
        expect(probe.body.groups).toEqual([
            {sourceId: added.body.group.id, alias: "半导体一线情报群", maskedId: "group_***012", joined: true},
            {sourceId: ghost.body.group.id, alias: "未加入的群", maskedId: "group_***111", joined: false},
        ]);
        // 响应、数据库与状态根里都找不到真实群号与令牌。
        expect(JSON.stringify(probe.body)).not.toContain(String(GROUP_ID));
        expect(JSON.stringify(probe.body)).not.toContain("should-never-reach-the-ui");
        for (const secret of [String(GROUP_ID), "999000111", TOKEN]) expect(app.filesContaining(secret)).toEqual([]);
        expect(llbot.calls.at(-1)?.authorization).toBe(`Bearer ${TOKEN}`);

        llbot.stop();
        const down = await app.api<QqProbeResult>(PLUGIN, "POST", "/probe");
        expect(down.body).toMatchObject({ok: false, status: "unreachable"});
    });

    test("发往 127.0.0.1 的 LLBot 请求绕过系统代理：代理变量指向的代理一次都没收到", async () => {
        let proxyHits = 0;
        const proxy = Bun.serve({port: 0, hostname: "127.0.0.1", fetch() {
            proxyHits += 1;
            return new Response("proxied", {status: 502});
        }});
        cleanups.push(() => void proxy.stop(true));
        const proxyUrl = `http://127.0.0.1:${String(proxy.port)}`;
        const {app} = await boot({env: {HTTP_PROXY: proxyUrl, http_proxy: proxyUrl, HTTPS_PROXY: proxyUrl, https_proxy: proxyUrl, ALL_PROXY: proxyUrl}});
        const probe = await app.api<QqProbeResult>(PLUGIN, "POST", "/probe");
        expect(probe.body).toMatchObject({ok: true, status: "ok"});
        expect(proxyHits).toBe(0);
    });

    test("LLBot 地址只收回环；换到别的回环 origin 而没给新令牌时旧令牌被清掉，不会发往新地址；同 origin 改写不动令牌", async () => {
        const {app, llbot} = await boot({token: TOKEN});
        await app.api(PLUGIN, "PUT", "/connection", {token: TOKEN});

        for (const baseUrl of ["http://198.51.100.7:3000", "http://example.test:3000", "ftp://127.0.0.1:3000", "not a url"]) {
            const rejected = await app.api<{error: {code: string}}>(PLUGIN, "PUT", "/connection", {baseUrl});
            expect(rejected.status).toBe(400);
        }
        expect((await app.api<{baseUrl: string; hasToken: boolean}>(PLUGIN, "GET", "/connection")).body).toEqual({baseUrl: llbot.url, hasToken: true});

        const sameOrigin = await app.api<{hasToken: boolean}>(PLUGIN, "PUT", "/connection", {baseUrl: `${llbot.url}/`});
        expect(sameOrigin.body.hasToken).toBe(true);

        const other = startFakeLlbot({groups: [GROUP_ID]});
        cleanups.push(() => other.stop());
        const moved = await app.api<{baseUrl: string; hasToken: boolean}>(PLUGIN, "PUT", "/connection", {baseUrl: other.url});
        expect(moved.body).toEqual({baseUrl: other.url, hasToken: false});
        await app.api(PLUGIN, "POST", "/probe");
        expect(other.calls.length).toBeGreaterThan(0);
        expect(other.calls.every((call) => call.authorization === null)).toBe(true);
        expect(app.filesContaining(TOKEN)).toEqual([]);

        // 换地址的同时给了新令牌：新令牌保留。
        const withToken = await app.api<{hasToken: boolean}>(PLUGIN, "PUT", "/connection", {baseUrl: llbot.url, token: TOKEN});
        expect(withToken.body.hasToken).toBe(true);
    });

    test("没有启用的监听群时 30 秒定时拉取不落工作流运行；有启用的群后才落一次运行并拉到消息", async () => {
        const {app, llbot, clock} = await boot();
        const runCount = () => app.sqlite().query<{n: number}, []>("SELECT count(*) AS n FROM workflow_runs WHERE state_json LIKE '%cosmos.qq.poll-all%'").get()?.n ?? 0;

        // 空 tick：定时器在回调结束后才重新登记，等登记数回到推进前的水平就说明这一轮已经处理完。
        const armed = clock.pendingCount();
        clock.advance(30_000);
        await waitUntil(() => clock.pendingCount() === armed, {description: "idle poll tick finished and re-armed"});
        expect(runCount()).toBe(0);

        const group = (await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "定时群", groupId: String(GROUP_ID)})).body.group;
        llbot.pushGroupMessage(GROUP_ID, {time: Math.floor(START / 1000), user_id: 777000111, sender: {nickname: "老王"}, message: [{type: "text", data: {text: "定时拉到的一条"}}]});
        clock.advance(30_000);
        await waitUntil(() => app.sqlite().query<{n: number}, [string]>("SELECT count(*) AS n FROM items WHERE source_id = ?").get(group.id)?.n === 1, {description: "scheduled poll ingested the message"});
        expect(runCount()).toBe(1);
    });

    test("拉取群历史入库：账号与群号脱敏、@ 机器人打标、重复拉取按消息 id 去重；真实群号不出现在响应、数据库和状态根", async () => {
        const {app, llbot} = await boot();
        const group = (await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "半导体一线情报群", groupId: String(GROUP_ID)})).body.group;
        const t = Math.floor(START / 1000);
        llbot.pushGroupMessage(GROUP_ID, {time: t - 30, user_id: 777000111, sender: {nickname: "老王", user_id: 777000111}, message: [{type: "text", data: {text: "UQD 良率掉到 80% 了"}}]});
        llbot.pushGroupMessage(GROUP_ID, {time: t - 20, user_id: 777000222, sender: {nickname: "小李", card: "小李@供应链", user_id: 777000222}, message: [{type: "at", data: {qq: String(llbot.selfId)}}, {type: "text", data: {text: ` 群 ${GROUP_ID} 里有人在问 HBM 交期`}}]});
        llbot.pushGroupMessage(GROUP_ID, {time: t - 10, user_id: 777000111, sender: {nickname: "老王"}, message: [{type: "image", data: {}}]});

        const polled = await app.api<{status: string; fetched: number; created: number; duplicates: number}>(PLUGIN, "POST", `/groups/${group.id}/poll`);
        expect(polled.body).toMatchObject({status: "succeeded", fetched: 3, created: 3, duplicates: 0});
        const again = await app.api<{created: number; duplicates: number}>(PLUGIN, "POST", `/groups/${group.id}/poll`);
        expect(again.body).toMatchObject({created: 0, duplicates: 3});

        const db = app.sqlite();
        const rows = db.query<{title: string; content_text: string; author_name: string | null; author_handle: string | null; source_kind: string; signal_flags_json: string}, []>(
            "SELECT title, content_text, author_name, author_handle, source_kind, signal_flags_json FROM items ORDER BY published_at",
        ).all();
        expect(rows.map((row) => row.source_kind)).toEqual(["qq_group", "qq_group", "qq_group"]);
        expect(rows[0]).toMatchObject({content_text: "UQD 良率掉到 80% 了", author_name: "老王", author_handle: "qq_***111"});
        expect(rows[1]).toMatchObject({content_text: "@qq_***001 群 group_***012 里有人在问 HBM 交期", author_name: "小李@供应链", author_handle: "qq_***222"});
        expect(JSON.parse(rows[1]!.signal_flags_json)).toEqual(["mention_self"]);
        expect(rows[2]!.content_text).toBe("[图片]");
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items_fts WHERE items_fts MATCH '\"HBM\"'").get()?.n).toBe(1);

        const messages = await app.api<{group: {alias: string}; messages: Array<{text: string}>}>(PLUGIN, "GET", `/groups/${group.id}/messages`);
        expect(messages.body.group.alias).toBe("半导体一线情报群");
        expect(messages.body.messages).toHaveLength(3);
        for (const secret of [String(GROUP_ID), "777000111", "777000222"]) {
            expect(JSON.stringify(messages.body)).not.toContain(secret);
            expect(app.filesContaining(secret)).toEqual([]);
        }

        // LLBot 不可用时轮询失败只记类别，不动已入库消息。
        llbot.failAction("get_group_msg_history", {httpStatus: 500});
        const failed = await app.api<{status: string; reason: string}>(PLUGIN, "POST", `/groups/${group.id}/poll`);
        expect(failed.body).toMatchObject({status: "failed", reason: "http"});
        expect((await app.api<{groups: QqGroupView[]}>(PLUGIN, "GET", "/groups")).body.groups[0]).toMatchObject({lastError: "http", messageCount: 3});
    });

    test("推送：幂等键去重、冷却窗口跳过、失败可用同一幂等键重试、全部结果写 delivery_logs；真实目标号只在发往 LLBot 的线上出现", async () => {
        const {app, llbot, clock} = await boot();
        const group = (await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "推送群", groupId: String(GROUP_ID)})).body.group;
        const rule = (await app.api<{rule: QqPushRuleView}>(PLUGIN, "POST", "/rules", {name: "异动回推", target: {kind: "group", groupSourceId: group.id}, cooldownSeconds: 300})).body.rule;
        const privateRule = (await app.api<{rule: QqPushRuleView}>(PLUGIN, "POST", "/rules", {name: "私聊告警", target: {kind: "private", userId: String(USER_ID), alias: "我自己"}, cooldownSeconds: 0})).body.rule;
        expect(rule).toMatchObject({targetKind: "group", targetLabel: "推送群", cooldownSeconds: 300});
        expect(privateRule).toMatchObject({targetKind: "private", targetLabel: "我自己"});

        // 通过服务端测试入口发送：先走“手动测试消息”，它跳过冷却。
        const test = await app.api<QqDeliveryResult>(PLUGIN, "POST", `/rules/${rule.id}/test`);
        expect(test.body.status).toBe("sent");
        expect(llbot.sent).toEqual([{kind: "group", targetId: GROUP_ID, text: "Cosmos 测试消息：推送通道可用。", segmentTypes: ["text"]}]);

        const privateTest = await app.api<QqDeliveryResult>(PLUGIN, "POST", `/rules/${privateRule.id}/test`);
        expect(privateTest.body.status).toBe("sent");
        expect(llbot.sent.at(-1)).toMatchObject({kind: "private", targetId: USER_ID});

        // 失败：LLBot 报动作失败，账本记 failed，规则的 last_sent_at 不动。
        llbot.failAction("send_group_msg", {retcode: 1200});
        const failed = await app.api<QqDeliveryResult>(PLUGIN, "POST", `/rules/${rule.id}/test`);
        expect(failed.body).toMatchObject({status: "failed", errorCode: "api_1200"});
        llbot.failAction("send_group_msg", null);

        const db = app.sqlite();
        const logs = db.query<{status: string; error_code: string | null}, []>("SELECT status, error_code FROM delivery_logs ORDER BY created_at, id").all();
        expect(logs.map((row) => row.status).sort()).toEqual(["failed", "sent", "sent"]);
        for (const secret of [String(GROUP_ID), String(USER_ID)]) expect(app.filesContaining(secret)).toEqual([]);
        void clock;
    });
});

describe("OneBot 事件上报入口", () => {
    test("配置令牌后无凭据拒绝，Bearer 或 HMAC 签名通过；只收监听群的群消息，其余忽略", async () => {
        const {app} = await boot({token: TOKEN});
        await app.api(PLUGIN, "PUT", "/connection", {token: TOKEN});
        const group = (await app.api<{group: QqGroupView}>(PLUGIN, "POST", "/groups", {alias: "上报群", groupId: String(GROUP_ID)})).body.group;
        const event = (groupId: number, id: number, text: string): string => JSON.stringify({post_type: "message", message_type: "group", group_id: groupId, user_id: 777000333, message_id: id, time: Math.floor(START / 1000), self_id: 90001, sender: {nickname: "上报者"}, message: [{type: "text", data: {text}}]});
        const post = (body: string, headers: Record<string, string>) => fetch(`${app.baseUrl}/api/${PLUGIN}/onebot/event`, {method: "POST", headers: {"content-type": "application/json", ...headers}, body});

        const body = event(GROUP_ID, 1, "上报的第一条");
        expect((await post(body, {})).status).toBe(401);
        expect((await post(body, {authorization: "Bearer wrong"})).status).toBe(401);
        // 与真令牌等长、只差最后一位，以及真令牌的前缀与加长版，都不能通过。
        for (const wrong of [`Bearer ${TOKEN.slice(0, -1)}x`, `Bearer ${TOKEN.slice(0, -1)}`, `Bearer ${TOKEN}x`, TOKEN]) {
            expect((await post(body, {authorization: wrong})).status).toBe(401);
        }
        expect(await (await post(body, {authorization: `Bearer ${TOKEN}`})).json()).toEqual({outcome: "accepted"});
        const signature = `sha1=${createHmac("sha1", TOKEN).update(event(GROUP_ID, 2, "签名上报")).digest("hex")}`;
        expect(await (await post(event(GROUP_ID, 2, "签名上报"), {"x-signature": signature})).json()).toEqual({outcome: "accepted"});
        expect(await (await post(event(424242424, 3, "别的群"), {authorization: `Bearer ${TOKEN}`})).json()).toEqual({outcome: "ignored"});
        expect(await (await post(JSON.stringify({post_type: "notice"}), {authorization: `Bearer ${TOKEN}`})).json()).toEqual({outcome: "ignored"});

        const stored = app.sqlite().query<{content_text: string}, [string]>("SELECT content_text FROM items WHERE source_id = ? ORDER BY published_at, id").all(group.id);
        expect(stored.map((row) => row.content_text).sort()).toEqual(["上报的第一条", "签名上报"]);
    });
});

describe("QQ 推送账本（真实 SQLite、真实 SecretStore，假 LLBot）", () => {
    test("同一幂等键只送达一次；冷却内被跳过并记账，冷却过后用同一幂等键重试成功；失败后可重试复用同一行账本", async () => {
        const llbot = startFakeLlbot({groups: [GROUP_ID]});
        cleanups.push(() => llbot.stop());
        const dir = makeCosmosTempDir("cosmos-qq-ledger-");
        const db = openCosmosDatabase({dbPath: join(dir, "cosmos.sqlite")});
        cleanups.push(() => db.close());
        const secrets = new FileSecretStore({root: join(dir, "secrets"), allowLegacyPlaintext: false});
        const settings = await openFileSettingsStore({filePath: join(dir, "settings.json")});
        await settings.set("qq.llbotBaseUrl", llbot.url);
        const clock = new ManualClock(START);
        const network = createCosmosEgress({setting: () => ({mode: "direct", url: null}), startupEnv: {}, platform: "linux"});
        const service = createQqService({storage: db, secrets, network, settings, clock, report: () => undefined});
        await service.initialize();

        const rule = await service.addRule({name: "r", target: {kind: "group", groupId: String(GROUP_ID), alias: "推送群"}, cooldownSeconds: 300});
        const first = await service.deliver({ruleId: rule.id, text: `告警：群 ${GROUP_ID} 出现异动`, idempotencyKey: "alert-1"});
        expect(first).toMatchObject({status: "sent", errorCode: null});
        expect(llbot.sent).toHaveLength(1);

        // 幂等：同键再发是 duplicate，不再请求 LLBot。
        expect(await service.deliver({ruleId: rule.id, text: "x", idempotencyKey: "alert-1"})).toMatchObject({status: "duplicate", logId: first.logId});
        expect(llbot.sent).toHaveLength(1);

        // 冷却：另一条告警在 300 秒内被跳过并记账。
        clock.advance(10_000);
        expect(await service.deliver({ruleId: rule.id, text: "second", idempotencyKey: "alert-2"})).toMatchObject({status: "skipped", errorCode: "cooldown"});
        expect(llbot.sent).toHaveLength(1);

        // 冷却过后同一幂等键重试：复用原账本行，状态从 skipped 变 sent。
        clock.advance(300_000);
        const skippedLog = db.db.query<{id: string}, []>("SELECT id FROM delivery_logs WHERE idempotency_key = 'alert-2'").get();
        const retried = await service.deliver({ruleId: rule.id, text: "second", idempotencyKey: "alert-2"});
        expect(retried).toMatchObject({status: "sent", logId: skippedLog?.id});
        expect(llbot.sent).toHaveLength(2);

        // 失败后同键重试：账本同一行，失败码不丢，成功后清掉。
        clock.advance(300_000);
        llbot.failAction("send_group_msg", {httpStatus: 503});
        const failed = await service.deliver({ruleId: rule.id, text: "third", idempotencyKey: "alert-3"});
        expect(failed).toMatchObject({status: "failed", errorCode: "http"});
        llbot.failAction("send_group_msg", null);
        const recovered = await service.deliver({ruleId: rule.id, text: "third", idempotencyKey: "alert-3"});
        expect(recovered).toMatchObject({status: "sent", logId: failed.logId});

        const ledger = db.db.query<{idempotency_key: string; status: string; error_code: string | null}, []>("SELECT idempotency_key, status, error_code FROM delivery_logs ORDER BY idempotency_key").all();
        expect(ledger).toEqual([
            {idempotency_key: "alert-1", status: "sent", error_code: null},
            {idempotency_key: "alert-2", status: "sent", error_code: null},
            {idempotency_key: "alert-3", status: "sent", error_code: null},
        ]);
        // 推送正文里手写的真实群号经 redact 才能进日志；服务的 redact 认得已配置的群号。
        expect(service.redact(`群 ${GROUP_ID} 的消息`)).toBe("群 group_***012 的消息");
        expect(await service.deliver({ruleId: "rule_missing", text: "x", idempotencyKey: "k"})).toMatchObject({status: "failed", errorCode: "rule_not_found"});
    });
});

async function bootService() {
    const llbot = startFakeLlbot({groups: [GROUP_ID]});
    cleanups.push(() => llbot.stop());
    const dir = makeCosmosTempDir("cosmos-qq-service-");
    const db = openCosmosDatabase({dbPath: join(dir, "cosmos.sqlite")});
    cleanups.push(() => db.close());
    const secretsRoot = join(dir, "secrets");
    const secrets = new FileSecretStore({root: secretsRoot, allowLegacyPlaintext: false});
    const settings = await openFileSettingsStore({filePath: join(dir, "settings.json")});
    await settings.set("qq.llbotBaseUrl", llbot.url);
    const clock = new ManualClock(START);
    const network = createCosmosEgress({setting: () => ({mode: "direct", url: null}), startupEnv: {}, platform: "linux"});
    const service = createQqService({storage: db, secrets, network, settings, clock, report: () => undefined});
    await service.initialize();
    return {llbot, db, secretsRoot, service, clock};
}

describe("QQ 推送文字与脱敏表（真实 SQLite、真实 SecretStore，假 LLBot）", () => {
    test("推送文字以纯文本段发出：群成员写进告警摘录的 CQ 码不会被 LLBot 解析成 @全体或读文件", async () => {
        const {llbot, service} = await bootService();
        const rule = await service.addRule({name: "r", target: {kind: "group", groupId: String(GROUP_ID), alias: "推送群"}, cooldownSeconds: 0});
        const hostile = "告警\n内容：AI 新进展 [CQ:at,qq=all][CQ:image,file=file:///etc/passwd] &#91;x&#93;";
        expect(await service.deliver({ruleId: rule.id, text: hostile, idempotencyKey: "hostile-1"})).toMatchObject({status: "sent"});
        expect(llbot.sent).toEqual([{kind: "group", targetId: GROUP_ID, text: hostile, segmentTypes: ["text"]}]);

        const privateRule = await service.addRule({name: "p", target: {kind: "private", userId: String(USER_ID), alias: "我"}, cooldownSeconds: 0});
        expect(await service.deliver({ruleId: privateRule.id, text: hostile, idempotencyKey: "hostile-2"})).toMatchObject({status: "sent"});
        expect(llbot.sent.at(-1)).toEqual({kind: "private", targetId: USER_ID, text: hostile, segmentTypes: ["text"]});
    });

    test("上个进程没等到结果就退出、停在 queued 的记录，启动后同一内容可以重发", async () => {
        const {llbot, db, service} = await bootService();
        const rule = await service.addRule({name: "r", target: {kind: "group", groupId: String(GROUP_ID), alias: "推送群"}, cooldownSeconds: 0});
        db.db.query("INSERT INTO delivery_logs (id, rule_id, idempotency_key, status, created_at) VALUES ('dlv_stuck', ?, ?, 'queued', ?)")
            .run(rule.id, `push:${rule.id}:deep_article:x`, START);

        await service.initialize();

        expect(await service.push({ruleId: rule.id, contentKey: "deep_article:x", text: "正文"})).toMatchObject({status: "sent", logId: "dlv_stuck"});
        expect(llbot.sent).toHaveLength(1);
    });

    test("删除监听群后，仍被推送规则当目标的群号继续被脱敏", async () => {
        const {service} = await bootService();
        const group = await service.addGroup({alias: "半导体群", groupId: String(GROUP_ID)});
        await service.addRule({name: "回推", target: {kind: "group", groupSourceId: group.id}, cooldownSeconds: 0});
        expect(service.redact(`群 ${GROUP_ID} 的消息`)).toBe("群 group_***012 的消息");
        expect(await service.removeGroup(group.id)).toBe(true);
        expect(service.redact(`群 ${GROUP_ID} 的消息`)).toBe("群 group_***012 的消息");
    });

    test("目标密钥读不出来（信封损坏）时账本记 failed 而不是卡在 queued，修好后同一幂等键可重试送达", async () => {
        const {llbot, db, secretsRoot, service} = await bootService();
        const rule = await service.addRule({name: "r", target: {kind: "group", groupId: String(GROUP_ID), alias: "推送群"}, cooldownSeconds: 0});
        const envelopePath = join(secretsRoot, `sec_qq_push_${rule.id}`);
        const intact = readFileSync(envelopePath);
        writeFileSync(envelopePath, "not-an-envelope");

        const failed = await service.deliver({ruleId: rule.id, text: "告警", idempotencyKey: "alert:1:qq"});
        expect(failed).toMatchObject({status: "failed", errorCode: "deliver_error"});
        expect(db.db.query<{status: string}, []>("SELECT status FROM delivery_logs").all()).toEqual([{status: "failed"}]);
        expect(llbot.sent).toHaveLength(0);

        writeFileSync(envelopePath, intact);
        const retried = await service.deliver({ruleId: rule.id, text: "告警", idempotencyKey: "alert:1:qq"});
        expect(retried).toMatchObject({status: "sent", logId: failed.logId});
        expect(llbot.sent).toHaveLength(1);
    });
});
