import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";

import {startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startFakeLlbot} from "cosmos/server/testing/fake-llbot-server";
import {startFakeLlm} from "cosmos/server/testing/fake-llm-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {seedRssSource} from "cosmos/server/testing/seed";
import type {SeedItem} from "cosmos/server/testing/seed";
import {startTestApp} from "cosmos/server/testing/test-app";

import type {BriefView, FeedView, PushView, TopicView} from "./shared/contracts";

const PLUGIN = "cosmos.digest";
const QQ = "cosmos.channels.qq";
const START = Date.parse("2026-12-17T08:00:00.000Z");
const GROUP_ID = 123456789012;
const USER_ID = 556677889;
const TOKEN = "llbot-access-token-abcdef123456";

// 整机启动是确定的 CPU 工作，高负载下会越过 bun 默认的 5 秒。
setDefaultTimeout(30_000);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

type Failure = {readonly error: {readonly code: string; readonly message: string}};

const ITEMS: readonly SeedItem[] = [
    {guid: "a", title: "快接头良率 [CQ:at,qq=all] 复盘", description: `供应商群 ${String(GROUP_ID)} 里披露良率 80%。`, pubDate: "Wed, 16 Dec 2026 07:00:00 GMT"},
    {guid: "b", title: "液冷机柜交期", description: "机柜交期整体延后两周。", pubDate: "Wed, 16 Dec 2026 06:00:00 GMT"},
];

async function boot(items: readonly SeedItem[] = ITEMS) {
    const feeds = startFakeFeedServer();
    cleanups.push(() => feeds.stop());
    const llm = startFakeLlm();
    cleanups.push(() => llm.stop());
    const llbot = startFakeLlbot({token: TOKEN, groups: [GROUP_ID]});
    cleanups.push(() => llbot.stop());
    const clock = new ManualClock(START);
    const app = await startTestApp({clock, settings: {"qq.llbotBaseUrl": llbot.url, "agent.model": {baseUrl: llm.baseUrl, modelId: "push-model", keyless: true}}});
    cleanups.push(() => app.stop());
    await app.api(QQ, "PUT", "/connection", {token: TOKEN});
    await seedRssSource(app, feeds, {name: "液冷周刊", path: "/cooling.xml", items});
    const cards = (await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=30")).body.cards.filter((card) => card.kind === "deep_article");
    const itemId = (title: string): string => cards.find((card) => card.title.includes(title))!.itemId;
    const addRule = async (alias: string, target: {readonly groupId: string} | {readonly userId: string}, cooldownSeconds = 300): Promise<string> => {
        const created = await app.api<{rule: {id: string}}>(QQ, "POST", "/rules", {
            name: `${alias}推送`,
            target: "groupId" in target ? {kind: "group", alias, ...target} : {kind: "private", alias, ...target},
            cooldownSeconds,
        });
        expect(created.status).toBe(201);
        return created.body.rule.id;
    };
    const push = (body: Record<string, unknown>) => app.api<PushView & Partial<Failure>>(PLUGIN, "POST", "/push", body);
    return {app, llm, llbot, clock, itemId, addRule, push};
}

describe("cosmos.digest 单条推 QQ", () => {
    test("文字由服务端从库里取并脱敏，以纯文本消息段发出；响应只带目标别名，账本记一行", async () => {
        const {app, llbot, itemId, addRule, push} = await boot();
        await addRule("情报群", {groupId: String(GROUP_ID)});
        const id = itemId("快接头");

        const sent = await push({kind: "deep_article", id});

        expect(sent.status).toBe(200);
        expect(sent.body).toEqual({status: "sent", errorCode: null, target: "情报群"});
        expect(llbot.sent).toHaveLength(1);
        const message = llbot.sent[0]!;
        expect(message).toMatchObject({kind: "group", targetId: GROUP_ID, segmentTypes: ["text"]});
        // CQ 码按字面留在 text 段里，OneBot 不会把它解析成 @全体成员
        expect(message.text).toContain("[CQ:at,qq=all]");
        expect(message.text).toContain("group_***012 里披露良率 80%");
        expect(message.text).toContain("来源：液冷周刊");
        expect(message.text).toContain("https://example.test/");
        expect(message.text).not.toContain(String(GROUP_ID));
        expect(llbot.calls.at(-1)?.authorization).toBe(`Bearer ${TOKEN}`);
        expect(app.sqlite().query("SELECT status, idempotency_key LIKE 'push:%' AS manual FROM delivery_logs").all()).toEqual([{status: "sent", manual: 1}]);
        expect(JSON.stringify(sent.body)).not.toContain(TOKEN);
    });

    test("群号恰好压在截断点上时，不会剩半截跟着发出去", async () => {
        // 标题在 120 字、摘要在 280 字处截断，群号从截断点前 8 位开始
        const straddling = (filler: string, limit: number): string => `${filler.repeat(limit - 8)}${String(GROUP_ID)} 之后的内容`;
        const {app, llbot, itemId, addRule, push} = await boot([
            {guid: "c", title: straddling("题", 120), description: straddling("摘", 280), pubDate: "Wed, 16 Dec 2026 05:00:00 GMT"},
        ]);
        await app.api(QQ, "POST", "/groups", {alias: "一线群", groupId: String(GROUP_ID)});
        await addRule("值班", {userId: String(USER_ID)});

        expect((await push({kind: "deep_article", id: itemId("题题")})).body.status).toBe("sent");

        const {text} = llbot.sent[0]!;
        expect(text).toContain(`${"摘".repeat(272)}group_**`);
        expect(text).not.toContain(String(GROUP_ID).slice(0, 4));
    });

    test("同一条对同一目标只发一次；手动推送之间按规则冷却，但不占用告警通知的冷却", async () => {
        const {app, llbot, clock, itemId, addRule, push} = await boot();
        await addRule("值班", {userId: String(USER_ID)});
        const first = {kind: "deep_article", id: itemId("快接头")};
        const second = {kind: "deep_article", id: itemId("交期")};

        // 两条同时点：冷却看得到在途的那一次，只发出一条
        const both = await Promise.all([push(first), push(second)]);
        expect(both.map((response) => response.body.status).sort()).toEqual(["sent", "skipped"]);
        expect(both.find((response) => response.body.status === "skipped")!.body.errorCode).toBe("cooldown");
        expect(llbot.sent).toHaveLength(1);
        // 告警通知按规则的 lastSentAt 冷却，手动推送不写它
        const rules = await app.api<{rules: Array<{lastSentAt: number | null}>}>(QQ, "GET", "/rules");
        expect(rules.body.rules[0]!.lastSentAt).toBeNull();

        clock.advance(300_000);
        const retried = await push(both[0]!.body.status === "sent" ? second : first);
        expect(retried.body.status).toBe("sent");
        clock.advance(300_000);
        expect((await push(first)).body.status).toBe("duplicate");
        expect((await push(second)).body.status).toBe("duplicate");
        expect(llbot.sent).toHaveLength(2);
    });

    test("没配目标、多个目标、别名与规则 id 的选择；失败的响应里没有账号", async () => {
        const {llbot, itemId, addRule, push} = await boot();
        const id = itemId("交期");

        const none = await push({kind: "deep_article", id});
        expect(none.status).toBe(409);
        expect(none.body.error?.code).toBe("qq_not_configured");

        await addRule("情报群", {groupId: String(GROUP_ID)});
        const duty = await addRule("值班", {userId: String(USER_ID)});
        const ambiguous = await push({kind: "deep_article", id});
        expect(ambiguous.status).toBe(409);
        expect(ambiguous.body.error?.code).toBe("target_required");
        expect(llbot.sent).toEqual([]);

        expect((await push({kind: "deep_article", id, target: "情报群"})).body).toMatchObject({status: "sent", target: "情报群"});
        expect((await push({kind: "deep_article", id, ruleId: duty})).body).toMatchObject({status: "sent", target: "值班"});
        expect(llbot.sent.map((message) => [message.kind, message.targetId])).toEqual([["group", GROUP_ID], ["private", USER_ID]]);

        for (const [body, code] of [[{kind: "deep_article", id, target: "没有这个群"}, "target_not_found"], [{kind: "deep_article", id, ruleId: "rule_missing"}, "target_not_found"], [{kind: "deep_article", id: "item_missing", ruleId: duty}, "content_not_found"]] as const) {
            const response = await push(body);
            expect(response.status).toBe(404);
            expect(response.body.error?.code).toBe(code);
        }
        await addRule("值班", {userId: "998877665"});
        expect((await push({kind: "deep_article", id, target: "值班"})).body.error?.code).toBe("target_ambiguous");
        // 调用方给不了要发的文字
        expect((await push({kind: "deep_article", id, ruleId: duty, text: "随便发点什么"})).status).toBe(400);
        for (const response of [ambiguous, none]) {
            for (const secret of [String(GROUP_ID), String(USER_ID), TOKEN]) expect(JSON.stringify(response.body)).not.toContain(secret);
        }
    });

    test("LLBot 失败时回类别码并记账，恢复后同一条可以重试", async () => {
        const {app, llbot, itemId, addRule, push} = await boot();
        await addRule("值班", {userId: String(USER_ID)});
        const body = {kind: "deep_article", id: itemId("交期")};

        llbot.failAction("send_private_msg", {httpStatus: 500});
        const failed = await push(body);
        expect(failed.status).toBe(200);
        expect(failed.body).toEqual({status: "failed", errorCode: "http", target: "值班"});
        expect(app.sqlite().query("SELECT status, error_code FROM delivery_logs").all()).toEqual([{status: "failed", error_code: "http"}]);

        llbot.failAction("send_private_msg", null);
        expect((await push(body)).body.status).toBe("sent");
        expect(llbot.sent).toHaveLength(1);
        expect(app.sqlite().query("SELECT status FROM delivery_logs").all()).toEqual([{status: "sent"}]);
    });

    test("简报与 QQ 话题也能推，话题摘要里的群号是掩码", async () => {
        const {app, llm, llbot, itemId, addRule, push} = await boot();
        await addRule("值班", {userId: String(USER_ID)}, 0);
        llm.enqueue({text: JSON.stringify({headline: "液冷日报", summary: "良率爬坡。", html: "<p>良率爬坡。</p>", evidence: [{itemId: itemId("交期"), quote: "机柜交期整体延后两周", sourceName: "液冷周刊"}]})});
        const brief = await app.api<{brief: BriefView}>(PLUGIN, "POST", "/briefs/daily/generate", {});
        expect(brief.status).toBe(200);

        const group = (await app.api<{group: {id: string}}>(QQ, "POST", "/groups", {alias: "一线群", groupId: String(GROUP_ID)})).body.group;
        [`群 ${String(GROUP_ID)} 里液冷良率下降了`, "液冷良率还在掉"].forEach((text, index) => llbot.pushGroupMessage(GROUP_ID, {
            time: Math.floor(START / 1000) - 60 + index, user_id: 777000100, message: [{type: "text", data: {text}}],
        }));
        await app.api(QQ, "POST", `/groups/${group.id}/poll`);
        const [topic] = (await app.api<{topics: TopicView[]}>(PLUGIN, "POST", "/topics/aggregate", {})).body.topics;

        expect((await push({kind: "interactive_brief", id: brief.body.brief.id})).body.status).toBe("sent");
        expect((await push({kind: "qq_topic", id: topic!.storyId})).body.status).toBe("sent");

        expect(llbot.sent[0]!.text).toBe("【Cosmos 简报】液冷日报\n良率爬坡。");
        expect(llbot.sent[1]!.text).toContain("【Cosmos 话题】一线群");
        expect(llbot.sent[1]!.text).not.toContain(String(GROUP_ID));
        expect(app.sqlite().query("SELECT brief_id IS NOT NULL AS brief, story_id IS NOT NULL AS story FROM delivery_logs ORDER BY created_at, rowid").all())
            .toEqual([{brief: 1, story: 0}, {brief: 0, story: 1}]);
    });
});
