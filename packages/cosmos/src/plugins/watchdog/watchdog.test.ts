import {afterEach, describe, expect, test} from "bun:test";

import type {QqGroupView, QqPushRuleView} from "cosmos/plugins/channels-qq/shared/contracts";
import {startFakeLlm} from "cosmos/server/testing/fake-llm-server";
import {startFakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import type {FakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import {startFakeSmtp} from "cosmos/server/testing/fake-smtp-server";
import type {FakeSmtp} from "cosmos/server/testing/fake-smtp-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";
import type {TestApp} from "cosmos/server/testing/test-app";
import {TEST_CERT_PEM} from "cosmos/server/testing/test-tls-material";
import {waitUntil} from "cosmos/server/testing/wait";

import {compileRulePattern, matchRule} from "./backend/rule-match";
import type {AlertContextView, EmailProbeView, WatchdogAlertView, WatchdogRuleView, WatchdogStatusView} from "./shared/contracts";

const PLUGIN = "cosmos.watchdog";
const QQ = "cosmos.channels.qq";
const START = Date.parse("2026-12-17T08:00:00.000Z");
const GROUP_ID = 123456789012;
const SMTP_PASSWORD = "smtp-pass-4455667788";

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

interface Bed {
    readonly app: TestApp;
    readonly llbot: FakeLlbot;
    readonly smtp: FakeSmtp;
    readonly clock: ManualClock;
    readonly groupId: string;
    readonly qqRuleId: string;
    say(text: string, extra?: {readonly senderId?: number; readonly mention?: boolean}): Promise<void>;
    alerts(status?: string): Promise<WatchdogAlertView[]>;
}

let sequence = 0;

async function boot(options: {readonly smtpMode?: "plain" | "starttls" | "tls"; readonly settings?: Record<string, unknown>} = {}): Promise<Bed> {
    const llbot = startFakeLlbot({groups: [GROUP_ID]});
    cleanups.push(() => llbot.stop());
    const smtp = await startFakeSmtp({mode: options.smtpMode ?? "starttls", accept: {username: "alerts@example.test", password: SMTP_PASSWORD}});
    cleanups.push(() => smtp.stop());
    const clock = new ManualClock(START);
    const app = await startTestApp({clock, settings: {"qq.llbotBaseUrl": llbot.url, ...options.settings}});
    cleanups.push(() => app.stop());

    const group = (await app.api<{group: QqGroupView}>(QQ, "POST", "/groups", {alias: "半导体一线情报群", groupId: String(GROUP_ID)})).body.group;
    const rule = (await app.api<{rule: QqPushRuleView}>(QQ, "POST", "/rules", {name: "回推本群", target: {kind: "group", groupSourceId: group.id}, cooldownSeconds: 0})).body.rule;
    const email = await app.api(PLUGIN, "PUT", "/email", {host: "127.0.0.1", port: smtp.port, security: options.smtpMode === "plain" ? "none" : (options.smtpMode ?? "starttls"), from: "cosmos@example.test", to: ["me@example.test"], ca: TEST_CERT_PEM, username: "alerts@example.test", password: SMTP_PASSWORD});
    expect(email.status).toBe(200);

    return {
        app,
        llbot,
        smtp,
        clock,
        groupId: group.id,
        qqRuleId: rule.id,
        async say(text, extra = {}) {
            sequence += 1;
            llbot.pushGroupMessage(GROUP_ID, {
                time: Math.floor(clock.now() / 1000) + sequence,
                user_id: extra.senderId ?? 777000111,
                sender: {nickname: "老王", user_id: extra.senderId ?? 777000111},
                message: [...(extra.mention === true ? [{type: "at", data: {qq: String(llbot.selfId)}}] : []), {type: "text", data: {text}}],
            });
            const polled = await app.api<{status: string}>(QQ, "POST", `/groups/${group.id}/poll`);
            expect(polled.body.status).toBe("succeeded");
        },
        async alerts(status) {
            return (await app.api<{alerts: WatchdogAlertView[]}>(PLUGIN, "GET", `/alerts${status === undefined ? "" : `?status=${status}`}`)).body.alerts;
        },
    };
}

describe("规则匹配", () => {
    test("关键词不分大小写，正则与 @ 命中；嵌套量词与非法正则在创建时被拒", () => {
        expect(matchRule({kind: "keyword", pattern: "良率, hbm 交期", text: "HBM 交期又延了", mentionsSelf: false})).toBe("命中关键词「hbm 交期」");
        expect(matchRule({kind: "keyword", pattern: "良率", text: "今天天气好", mentionsSelf: false})).toBeNull();
        expect(matchRule({kind: "regex", pattern: "UQD.{0,6}\\d+%", text: "UQD 良率 80%", mentionsSelf: false})).toBe("命中正则规则");
        expect(matchRule({kind: "mention", pattern: "", text: "x", mentionsSelf: true})).toBe("有人 @ 了机器人");
        expect(compileRulePattern("(a+)+$")).toMatchObject({ok: false});
        expect(compileRulePattern("([")).toMatchObject({ok: false});
        expect(compileRulePattern("a".repeat(300))).toMatchObject({ok: false});
        expect(compileRulePattern("HBM\\s*交期")).toMatchObject({ok: true});
    });
});

describe("cosmos.watchdog", () => {
    test("规则校验：正则非法、缺关键词、未知监听源都被 400 拒绝；规则可增删改", async () => {
        const {app, groupId} = await boot();
        expect((await app.api(PLUGIN, "POST", "/rules", {name: "x", kind: "regex", pattern: "(a+)+$"})).status).toBe(400);
        expect((await app.api(PLUGIN, "POST", "/rules", {name: "x", kind: "keyword", pattern: ""})).status).toBe(400);
        expect((await app.api(PLUGIN, "POST", "/rules", {name: "x", kind: "mention", sourceId: "src_missing"})).status).toBe(400);
        const created = await app.api<{rule: WatchdogRuleView}>(PLUGIN, "POST", "/rules", {name: "良率", kind: "keyword", pattern: "良率", sourceId: groupId});
        expect(created.status).toBe(201);
        const patched = await app.api<{rule: WatchdogRuleView}>(PLUGIN, "PATCH", `/rules/${created.body.rule.id}`, {severity: "alert", pattern: "良率,交期"});
        expect(patched.body.rule).toMatchObject({severity: "alert", pattern: "良率,交期"});
        expect((await app.api(PLUGIN, "PATCH", "/rules/wd_nope", {severity: "alert"})).status).toBe(404);
        expect((await app.api(PLUGIN, "DELETE", `/rules/${created.body.rule.id}`)).status).toBe(200);
        expect((await app.api(PLUGIN, "DELETE", `/rules/${created.body.rule.id}`)).status).toBe(404);
    });

    test("命中告警并双通道通知：QQ 回推与邮件都只含脱敏文字；机器人自己的回推不会再触发；冷却内只记告警不重复通知", async () => {
        const bed = await boot();
        const {app, llbot, smtp, clock} = bed;
        const rule = (await app.api<{rule: WatchdogRuleView}>(PLUGIN, "POST", "/rules", {
            name: "良率异动", kind: "keyword", pattern: "良率", severity: "alert", cooldownSeconds: 600,
            notify: {qqRuleId: bed.qqRuleId, email: true},
        })).body.rule;

        await bed.say(`群 ${GROUP_ID} 里说 UQD 良率掉到 80% 了`);
        const [first] = await waitUntil(async () => {
            const list = await bed.alerts();
            return list.length === 1 && list[0]!.notified["qq"] !== undefined && list[0]!.notified["email"] !== undefined ? list : null;
        }, {description: "first alert notified"});
        expect(first).toMatchObject({ruleId: rule.id, severity: "alert", status: "open", groupAlias: "半导体一线情报群", reason: "命中关键词「良率」", notified: {qq: "sent", email: "sent"}});
        expect(first!.excerpt).toBe("群 group_***012 里说 UQD 良率掉到 80% 了");

        expect(llbot.sent).toHaveLength(1);
        expect(llbot.sent[0]).toMatchObject({kind: "group", targetId: GROUP_ID});
        expect(llbot.sent[0]!.text).toContain("【Cosmos 告警】良率异动");
        expect(llbot.sent[0]!.text).toContain("group_***012");
        expect(llbot.sent[0]!.text).not.toContain(String(GROUP_ID));
        expect(smtp.mails).toHaveLength(1);
        expect(smtp.mails[0]).toMatchObject({from: "cosmos@example.test", to: ["me@example.test"], subject: "[Cosmos][告警] 良率异动"});
        expect(smtp.mails[0]!.body).toContain("来源：半导体一线情报群");
        expect(smtp.mails[0]!.body).not.toContain(String(GROUP_ID));
        expect(smtp.logins[0]).toMatchObject({username: "alerts@example.test", password: SMTP_PASSWORD, viaTls: true});

        // 回推的告警被下一次拉取读回来：发送者是机器人自己，不触发规则（否则无限循环）。
        llbot.pushGroupMessage(GROUP_ID, {time: Math.floor(clock.now() / 1000) + 500, user_id: llbot.selfId, sender: {nickname: "Cosmos Bot", user_id: llbot.selfId}, message: [{type: "text", data: {text: "【Cosmos 告警】良率异动 来源 良率"}}]});
        await app.api(QQ, "POST", `/groups/${bed.groupId}/poll`);
        await bed.say("别的无关内容");
        expect(await bed.alerts()).toHaveLength(1);

        // 冷却内再命中：告警照记，通知被冷却跳过。
        clock.advance(60_000);
        await bed.say("良率还在掉");
        const second = await waitUntil(async () => {
            const list = await bed.alerts();
            return list.length === 2 && list[0]!.notified["qq"] !== undefined ? list[0]! : null;
        });
        expect(second.notified).toEqual({qq: "cooldown", email: "cooldown"});
        expect(llbot.sent).toHaveLength(1);
        expect(smtp.mails).toHaveLength(1);

        // 冷却过后再命中又能通知。
        clock.advance(600_000);
        await bed.say("良率终于回升");
        await waitUntil(async () => (await bed.alerts())[0]?.notified["qq"] === "sent" && (await bed.alerts()).length === 3);
        expect(llbot.sent).toHaveLength(2);
        expect(smtp.mails).toHaveLength(2);

        // 凭据与群号：数据库、状态根与告警接口里都没有明文。
        for (const secret of [String(GROUP_ID), SMTP_PASSWORD]) expect(app.filesContaining(secret)).toEqual([]);
        expect(JSON.stringify(await bed.alerts())).not.toContain(String(GROUP_ID));
    });

    test("通知失败如实记在告警上：SMTP 登录被拒、LLBot 不可用；告警本身不受影响", async () => {
        const bed = await boot();
        await bed.app.api(PLUGIN, "PUT", "/email", {host: "127.0.0.1", port: bed.smtp.port, security: "starttls", from: "cosmos@example.test", to: ["me@example.test"], ca: TEST_CERT_PEM, username: "alerts@example.test", password: "wrong-password"});
        bed.llbot.failAction("send_group_msg", {httpStatus: 503});
        await bed.app.api(PLUGIN, "POST", "/rules", {name: "异动", kind: "keyword", pattern: "异动", notify: {qqRuleId: bed.qqRuleId, email: true}});
        await bed.say("出现异动");
        const [alert] = await waitUntil(async () => {
            const list = await bed.alerts();
            return list.length === 1 && list[0]!.notified["email"] !== undefined ? list : null;
        });
        expect(alert!.notified).toEqual({qq: "failed:http", email: "failed:auth_failed"});
        expect(bed.smtp.mails).toHaveLength(0);
    });

    test("处理动作：标记已读、按规则或全部结单、静默规则、查看脱敏上下文", async () => {
        const bed = await boot();
        const {app} = bed;
        const rule = (await app.api<{rule: WatchdogRuleView}>(PLUGIN, "POST", "/rules", {name: "交期", kind: "keyword", pattern: "交期"})).body.rule;
        await bed.say("前一条闲聊");
        await bed.say(`HBM 交期延到 Q3，群 ${GROUP_ID}`);
        await bed.say("后一条闲聊");
        const [alert] = await waitUntil(async () => {
            const list = await bed.alerts();
            return list.length === 1 ? list : null;
        });

        const context = await app.api<AlertContextView>(PLUGIN, "GET", `/alerts/${alert!.id}/context?radius=5`);
        expect(context.body.group.alias).toBe("半导体一线情报群");
        expect(context.body.messages.map((message) => [message.text, message.isHit])).toEqual([
            ["前一条闲聊", false],
            ["HBM 交期延到 Q3，群 group_***012", true],
            ["后一条闲聊", false],
        ]);
        expect(context.body.messages[0]).toMatchObject({authorName: "老王", authorHandle: "qq_***111"});
        expect(JSON.stringify(context.body)).not.toContain(String(GROUP_ID));
        expect((await app.api(PLUGIN, "GET", "/alerts/alert_missing/context")).status).toBe(404);

        expect((await app.api<{changed: number}>(PLUGIN, "POST", "/alerts/read", {ids: [alert!.id]})).body.changed).toBe(1);
        expect((await bed.alerts("read")).map((entry) => entry.id)).toEqual([alert!.id]);
        expect((await app.api<{changed: number}>(PLUGIN, "POST", "/alerts/read", {ids: [alert!.id]})).body.changed).toBe(0);

        // 静默：规则在静默期内不再产生告警，取消静默后恢复。
        const snoozed = await app.api<{rule: WatchdogRuleView}>(PLUGIN, "POST", `/rules/${rule.id}/snooze`, {minutes: 30});
        expect(snoozed.body.rule.snoozedUntil).toBe(bed.clock.now() + 30 * 60_000);
        await bed.say("交期又变了");
        await bed.say("别的消息");
        expect(await bed.alerts()).toHaveLength(1);
        bed.clock.advance(31 * 60_000);
        await bed.say("交期第三次变");
        await waitUntil(async () => (await bed.alerts()).length === 2);

        expect((await app.api<{changed: number}>(PLUGIN, "POST", "/alerts/resolve", {ruleId: rule.id})).body.changed).toBe(2);
        expect(await bed.alerts("open")).toHaveLength(0);
        expect((await app.api(PLUGIN, "POST", "/alerts/resolve", {})).status).toBe(400);
        expect((await app.api<{changed: number}>(PLUGIN, "POST", "/alerts/resolve", {all: true})).body.changed).toBe(0);
        expect((await app.api<WatchdogStatusView>(PLUGIN, "GET", "/status")).body).toMatchObject({state: "watching", activeSources: 1, openAlerts: 0});
    });

    test("SSE 推送：连接即得状态快照，新告警与处理动作实时到达；停机时登记的事件流被排空", async () => {
        const bed = await boot();
        await bed.app.api(PLUGIN, "POST", "/rules", {name: "异动", kind: "keyword", pattern: "异动"});

        const response = await fetch(`${bed.app.baseUrl}/api/${PLUGIN}/events`);
        expect(response.status).toBe(200);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let received = "";
        const readUntil = async (needle: string): Promise<void> => {
            while (!received.includes(needle)) {
                const chunk = await reader.read();
                if (chunk.done) throw new Error(`stream ended before ${needle}`);
                received += decoder.decode(chunk.value);
            }
        };
        await readUntil("event: watchdog");
        expect(received).toContain('"state":"watching"');

        await bed.say("出现异动");
        await readUntil("event: alert");
        const alertLine = received.split("\n").find((line, index, lines) => lines[index - 1] === "event: alert" && line.startsWith("data: "))!;
        expect(JSON.parse(alertLine.slice(6))).toMatchObject({status: "open", reason: "命中关键词「异动」", groupAlias: "半导体一线情报群"});

        const [alert] = await bed.alerts();
        await bed.app.api(PLUGIN, "POST", "/alerts/resolve", {ids: [alert!.id]});
        await readUntil('"status":"resolved"');

        // 事件流还开着就请求停机：宿主排空它，服务端干净退出。
        bed.app.server.requestStop("test-sse-drain");
        const outcome = await bed.app.server.stopped;
        expect(outcome.exitCode).toBe(0);
        expect(outcome.failures).toEqual([]);
        await reader.cancel().catch(() => undefined);
    });

    test("SMTP 探活与测试邮件：成功、凭据错误、服务器不可达的分类；未配置时明确告知", async () => {
        const bed = await boot({smtpMode: "starttls"});
        const ok = await bed.app.api<EmailProbeView>(PLUGIN, "POST", "/email/probe");
        expect(ok.body).toMatchObject({ok: true, code: null, authenticated: true, starttls: true});
        expect(ok.body.authMethods).toEqual(["PLAIN", "LOGIN"]);
        expect(bed.smtp.mails).toHaveLength(0);

        const sent = await bed.app.api<{ok: boolean}>(PLUGIN, "POST", "/email/test");
        expect(sent.body.ok).toBe(true);
        expect(bed.smtp.mails[0]).toMatchObject({subject: "[Cosmos] 测试邮件", to: ["me@example.test"]});

        // 配置读回只含是否有凭据，不含用户名与密码。
        const view = await bed.app.api<Record<string, unknown>>(PLUGIN, "GET", "/email");
        expect(view.body).toMatchObject({configured: true, host: "127.0.0.1", hasCredentials: true, from: "cosmos@example.test"});
        expect(JSON.stringify(view.body)).not.toContain(SMTP_PASSWORD);
        expect(JSON.stringify(view.body)).not.toContain("alerts@example.test\"");

        await bed.app.api(PLUGIN, "PUT", "/email", {host: "127.0.0.1", port: bed.smtp.port, security: "starttls", from: "cosmos@example.test", to: ["me@example.test"], ca: TEST_CERT_PEM, username: "alerts@example.test", password: "wrong"});
        expect((await bed.app.api<EmailProbeView>(PLUGIN, "POST", "/email/probe")).body).toMatchObject({ok: false, code: "auth_failed"});

        bed.smtp.stop();
        expect((await bed.app.api<EmailProbeView>(PLUGIN, "POST", "/email/probe")).body).toMatchObject({ok: false, code: "unreachable"});
        expect((await bed.app.api(PLUGIN, "PUT", "/email", {host: "h", port: 25, security: "none", from: "a@b.c", to: ["d@e.f"], username: "only-user"})).status).toBe(400);
    });

    test("语义分诊：经 cosmos.agent 问模型 YES/NO，命中才告警；模型不可用时规则不命中而不是误报", async () => {
        const llm = startFakeLlm();
        cleanups.push(() => llm.stop());
        const bed = await boot({settings: {"agent.model": {baseUrl: llm.baseUrl, modelId: "triage-model", keyless: true}}});
        const {app} = bed;
        const rule = await app.api<{rule: WatchdogRuleView}>(PLUGIN, "POST", "/rules", {name: "供应链风险", kind: "semantic", pattern: "涉及交付延期或产能下降的消息", severity: "watch"});
        expect(rule.status).toBe(201);

        llm.enqueue({text: "NO"}, {text: "YES，因为提到交期延后"});
        await bed.say("今天中午一起吃什么，推荐一下附近的店");
        await bed.say(`据说 ${GROUP_ID} 提到 HBM 交期又延后两周了`);
        const [hit] = await waitUntil(async () => {
            const list = await bed.alerts();
            return list.length === 1 ? list : null;
        }, {description: "semantic alert"});
        expect(hit).toMatchObject({ruleId: rule.body.rule.id, reason: "语义命中「涉及交付延期或产能下降的消息」"});
        expect(hit!.excerpt).not.toContain(String(GROUP_ID));
        expect(llm.requests).toHaveLength(2);
        // 群号在发给模型的上下文里也是脱敏的：入库时已脱敏，模型只会看到别名。
        expect(llm.transcript()).not.toContain(String(GROUP_ID));
        expect(llm.transcript()).toContain("涉及交付延期或产能下降的消息");

        // 模型出错（5xx）时 classify 得到 null：不告警。
        llm.enqueue({status: 500}, {status: 500}, {status: 500}, {status: 500});
        await bed.say("HBM 交期继续延后，产能下降严重");
        await app.api(PLUGIN, "GET", "/status");
        expect(await bed.alerts()).toHaveLength(1);
    });
});
