import {afterEach, describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";

import {rssXml, startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startFakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import {startFakeLlm} from "cosmos/server/testing/fake-llm-server";
import {startFakeSmtp} from "cosmos/server/testing/fake-smtp-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";
import {TEST_CERT_PEM} from "cosmos/server/testing/test-tls-material";
import type {RssSourceView} from "cosmos/plugins/collectors-rss/shared/contracts";
import type {WatchdogRuleView} from "cosmos/plugins/watchdog/shared/contracts";
import type {ResearchChatResult} from "cosmos/plugins/research-bot/shared/contracts";
import type {VocabTodayView} from "cosmos/plugins/digest/shared/contracts";

import type {OnboardingStatus, Stage2Log} from "./shared/contracts";

const PLUGIN = "cosmos.onboarding";
const START = Date.parse("2026-12-17T08:00:00.000Z");
const MODEL_KEY = "sk-onboarding-model-key-0001";
const LLBOT_TOKEN = "llbot-token-onboarding-0002";
const SMTP_PASSWORD = "smtp-password-onboarding-0003";
const SECRETS = [MODEL_KEY, LLBOT_TOKEN, SMTP_PASSWORD];

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

async function boot() {
    const llm = startFakeLlm();
    cleanups.push(() => llm.stop());
    const feeds = startFakeFeedServer();
    cleanups.push(() => feeds.stop());
    const llbot = startFakeLlbot({token: LLBOT_TOKEN, groups: [111222333]});
    cleanups.push(() => llbot.stop());
    const smtp = await startFakeSmtp({mode: "starttls", accept: {username: "alerts@example.test", password: SMTP_PASSWORD}});
    cleanups.push(() => smtp.stop());
    const app = await startTestApp({clock: new ManualClock(START)});
    cleanups.push(() => app.stop());
    const stage1 = {
        profile: {domains: ["液冷", "AI 基础设施"], sourceTypes: ["rss", "qq"], microApps: ["vocab"]},
        model: {baseUrl: llm.baseUrl, modelId: "onboarding-model", apiKey: MODEL_KEY},
        qq: {baseUrl: llbot.url, token: LLBOT_TOKEN},
        smtp: {host: "127.0.0.1", port: smtp.port, security: "starttls", from: "cosmos@example.test", to: ["me@example.test"], ca: TEST_CERT_PEM, username: "alerts@example.test", password: SMTP_PASSWORD},
    };
    return {app, llm, feeds, llbot, smtp, stage1};
}

describe("cosmos.onboarding", () => {
    test("第一阶段不调用模型：偏好进 PROFILE.md 摘要，三类凭据只进加密存储，任何响应与落盘文件都没有明文", async () => {
        const {app, llm, stage1} = await boot();
        const fresh = await app.api<OnboardingStatus>(PLUGIN, "GET", "/status");
        expect(fresh.body).toMatchObject({stage1: {done: false}, stage2: {done: false}, credentials: {model: {configured: false}, smtp: {configured: false}}});

        expect((await app.api(PLUGIN, "POST", "/stage1", {...stage1, profile: {...stage1.profile, domains: []}})).status).toBe(400);
        expect((await app.api(PLUGIN, "POST", "/stage1", {...stage1, profile: {...stage1.profile, sourceTypes: ["telegram"]}})).status).toBe(400);

        const done = await app.api<OnboardingStatus>(PLUGIN, "POST", "/stage1", stage1);
        expect(done.status).toBe(200);
        expect(done.body).toMatchObject({
            stage1: {done: true},
            profile: {domains: ["液冷", "AI 基础设施"], sourceTypes: ["RSS 订阅", "QQ 群"], microApps: ["每日词汇"]},
            credentials: {model: {configured: true, hasKey: true, modelId: "onboarding-model"}, qq: {hasToken: true}, smtp: {configured: true, hasCredentials: true}},
        });
        expect(llm.requests).toHaveLength(0);

        const profileMd = readFileSync(join(app.stateRoot, "memory", "PROFILE.md"), "utf8");
        expect(profileMd).toContain("- 液冷");
        expect(profileMd).toContain("模型：已配置（onboarding-model）");
        for (const secret of SECRETS) {
            expect(profileMd).not.toContain(secret);
            expect(JSON.stringify(done.body)).not.toContain(secret);
            expect(JSON.stringify((await app.api(PLUGIN, "GET", "/status")).body)).not.toContain(secret);
            expect(app.filesContaining(secret)).toEqual([]);
        }
    });

    test("第二阶段必须先完成第一阶段；装配后返回结构化步骤日志，单个源失败不中断，重跑幂等", async () => {
        const {app, feeds, stage1} = await boot();
        const early = await app.api<{error: {code: string}}>(PLUGIN, "POST", "/stage2", {});
        expect(early.status).toBe(409);
        expect(early.body.error.code).toBe("stage1_required");

        await app.api(PLUGIN, "POST", "/stage1", stage1);
        feeds.set("/cooling.xml", {body: rssXml([{guid: "c1", title: "UQD 液冷快接头良率爬坡", description: "供应商披露良率 80%。"}], "液冷周刊"), contentType: "application/rss+xml"});
        const sources = [
            {name: "液冷周刊", url: `${feeds.url}/cooling.xml`, tags: ["cooling"]},
            {name: "坏掉的源", url: `${feeds.url}/missing.xml`},
        ];

        const staged = await app.api<Stage2Log>(PLUGIN, "POST", "/stage2", {rssSources: sources});
        expect(staged.status).toBe(200);
        const byId = Object.fromEntries(staged.body.steps.map((step) => [step.id, step]));
        expect(staged.body.steps.map((step) => step.id)).toEqual(["rss_sources", "watchdog_rules", "daily_micro_app", "trial_probe"]);
        expect(byId["rss_sources"]).toMatchObject({status: "ok", items: [{label: "液冷周刊", status: "ok"}, {label: "坏掉的源", status: "ok"}]});
        expect(byId["watchdog_rules"]!.items.map((item) => [item.label, item.status])).toEqual([["被 @ 提醒", "ok"], ["领域关注：液冷", "ok"], ["领域关注：AI 基础设施", "ok"]]);
        expect(byId["daily_micro_app"]).toMatchObject({status: "ok", items: [{label: "每日词汇", status: "ok", note: "5 starter words"}]});
        // 试探：好源采集成功，坏源探测失败但不影响其他步骤；QQ 与邮件探测都经过本机假服务
        expect(byId["trial_probe"]!.items.map((item) => [item.label, item.status, item.note])).toEqual([
            ["液冷周刊", "ok", "collect succeeded"],
            ["坏掉的源", "failed", "probe http_error"],
            ["QQ 渠道", "ok", "probe ok"],
            ["邮件通知", "ok", "probe ok"],
        ]);

        // 落地结果：订阅源、规则、词表、已入库条目
        expect((await app.api<{sources: RssSourceView[]}>("cosmos.collectors.rss", "GET", "/sources")).body.sources.map((source) => source.name).sort()).toEqual(["坏掉的源", "液冷周刊"]);
        expect((await app.api<{rules: WatchdogRuleView[]}>("cosmos.watchdog", "GET", "/rules")).body.rules).toHaveLength(3);
        expect((await app.api<VocabTodayView>("cosmos.digest", "GET", "/vocab/today")).body).toMatchObject({newCount: 5, total: 5});
        expect(app.sqlite().query("SELECT COUNT(*) AS n FROM items").get()).toEqual({n: 1});
        expect((await app.api<OnboardingStatus>(PLUGIN, "GET", "/status")).body.stage2).toMatchObject({done: true, log: {steps: [{id: "rss_sources"}, {id: "watchdog_rules"}, {id: "daily_micro_app"}, {id: "trial_probe"}]}});

        // 重跑：什么都不重复添加
        const rerun = await app.api<Stage2Log>(PLUGIN, "POST", "/stage2", {rssSources: sources});
        const rerunSteps = Object.fromEntries(rerun.body.steps.map((step) => [step.id, step]));
        expect(rerunSteps["rss_sources"]!.items.map((item) => item.status)).toEqual(["skipped", "skipped"]);
        expect(rerunSteps["watchdog_rules"]!.items.every((item) => item.status === "skipped")).toBe(true);
        expect(rerunSteps["daily_micro_app"]!.items[0]).toMatchObject({status: "skipped"});
        expect((await app.api<{rules: WatchdogRuleView[]}>("cosmos.watchdog", "GET", "/rules")).body.rules).toHaveLength(3);
    });

    test("并发提交第二阶段（双击、两个标签页）：订阅源、规则与起步词都只装一次，两次响应都是完整日志", async () => {
        const {app, feeds, stage1} = await boot();
        await app.api(PLUGIN, "POST", "/stage1", stage1);
        const sources = ["a", "b", "c", "d"].map((name) => {
            feeds.set(`/${name}.xml`, {body: rssXml([{guid: `${name}1`, title: `文章 ${name}`, description: "正文"}], `源 ${name}`), contentType: "application/rss+xml"});
            return {name: `源 ${name}`, url: `${feeds.url}/${name}.xml`};
        });

        const [first, second] = await Promise.all([
            app.api<Stage2Log>(PLUGIN, "POST", "/stage2", {rssSources: sources}),
            app.api<Stage2Log>(PLUGIN, "POST", "/stage2", {rssSources: sources}),
        ]);
        expect([first.status, second.status]).toEqual([200, 200]);
        const listed = (await app.api<{sources: RssSourceView[]}>("cosmos.collectors.rss", "GET", "/sources")).body.sources;
        expect(listed.map((source) => source.name).sort()).toEqual(["源 a", "源 b", "源 c", "源 d"]);
        expect((await app.api<{rules: WatchdogRuleView[]}>("cosmos.watchdog", "GET", "/rules")).body.rules).toHaveLength(3);
        // 排在后面的那次看到的是前一次装好的结果：所有源都是已订阅。
        const statuses = [first, second].map((reply) => reply.body.steps.find((step) => step.id === "rss_sources")!.items.map((item) => item.status));
        expect(statuses.map((list) => list.filter((status) => status === "ok").length).sort()).toEqual([0, 4]);
        // 起步词只放一次：先到的那次放入，后到的那次看到词表已有内容。
        const vocab = [first, second].map((reply) => reply.body.steps.find((step) => step.id === "daily_micro_app")!.items[0]!.status);
        expect(vocab.sort()).toEqual(["ok", "skipped"]);
        expect((await app.api<VocabTodayView>("cosmos.digest", "GET", "/vocab/today")).body).toMatchObject({total: 5});
    });

    test("地址校验与凭据随地址走：非回环 LLBot、非 http(s) 模型地址被拒；换到别的 origin 而没给新密钥时旧模型密钥被清掉，同 origin 改写不动", async () => {
        const {app, llm, llbot, stage1} = await boot();
        const rejectedQq = await app.api<{error: {code: string}}>(PLUGIN, "POST", "/stage1", {...stage1, qq: {baseUrl: "http://198.51.100.7:3000"}});
        expect(rejectedQq.status).toBe(400);
        expect(rejectedQq.body.error.code).toBe("invalid_connection");
        const rejectedModel = await app.api<{error: {code: string}}>(PLUGIN, "POST", "/stage1", {...stage1, model: {baseUrl: "file:///etc/passwd", modelId: "m"}});
        expect(rejectedModel.status).toBe(400);
        expect(rejectedModel.body.error.code).toBe("invalid_connection");
        const rejectedRelative = await app.api(PLUGIN, "POST", "/stage1", {...stage1, model: {baseUrl: "/v1", modelId: "m"}});
        expect(rejectedRelative.status).toBe(400);

        expect((await app.api<OnboardingStatus>(PLUGIN, "POST", "/stage1", stage1)).body.credentials.model).toMatchObject({hasKey: true});
        const sameOrigin = await app.api<OnboardingStatus>(PLUGIN, "POST", "/stage1", {...stage1, model: {baseUrl: `${llm.baseUrl}/v2`, modelId: "renamed"}, qq: {baseUrl: llbot.url}});
        expect(sameOrigin.body.credentials).toMatchObject({model: {hasKey: true, modelId: "renamed"}, qq: {hasToken: true}});

        const other = startFakeLlm();
        cleanups.push(() => other.stop());
        const moved = await app.api<OnboardingStatus>(PLUGIN, "POST", "/stage1", {...stage1, model: {baseUrl: other.baseUrl, modelId: "elsewhere"}, qq: {baseUrl: llbot.url}});
        expect(moved.body.credentials.model).toMatchObject({configured: true, hasKey: false, modelId: "elsewhere"});
        expect(app.filesContaining(MODEL_KEY)).toEqual([]);
        // 旧密钥没有被带去新地址：研究机器人无密钥可用，新端点一个请求都没收到。
        const reply = await app.api("cosmos.research-bot", "POST", "/chat", {message: "你好"});
        expect(reply.status).not.toBe(200);
        expect(other.requests).toHaveLength(0);
    });

    test("引导里保存的模型密钥真的被研究机器人用上：请求带 Bearer 密钥，上下文与响应里没有密钥", async () => {
        const {app, llm, stage1} = await boot();
        await app.api(PLUGIN, "POST", "/stage1", stage1);
        llm.enqueue({text: "已就绪。"});
        const reply = await app.api<Extract<ResearchChatResult, {ok: true}>>("cosmos.research-bot", "POST", "/chat", {message: "你好"});
        expect(reply.status).toBe(200);
        expect(reply.body.text).toBe("已就绪。");
        expect(llm.headers[0]!["authorization"]).toBe(`Bearer ${MODEL_KEY}`);
        expect(llm.transcript()).not.toContain(MODEL_KEY);
        expect(app.filesContaining(MODEL_KEY)).toEqual([]);
    });
});
