import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";

import type {DeepReadView, FeedView} from "cosmos/plugins/digest/shared/contracts";
import type {WatchdogStatusView} from "cosmos/plugins/watchdog/shared/contracts";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";

import {parseXTimelineResponse} from "./backend/graphql";
import type {XCollectResult, XProbeResult, XStatusView} from "./shared/contracts";

setDefaultTimeout(30_000);

const PLUGIN = "cosmos.collectors.x";
const START = Date.parse("2026-12-17T08:00:00.000Z");

const SAMPLE_PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
    0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
    0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
    0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
]);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

function makeTimelinePayload(tweetId: string, screenName: string, name: string, text: string, mediaUrl: string, quotedText?: string) {
    return {
        data: {
            home: {
                home_timeline_urt: {
                    instructions: [{
                        type: "TimelineAddEntries",
                        entries: [{
                            entryId: `tweet-${tweetId}`,
                            content: {
                                itemContent: {
                                    tweet_results: {
                                        result: {
                                            __typename: "Tweet",
                                            rest_id: tweetId,
                                            core: {
                                                user_results: {
                                                    result: {
                                                        legacy: {name, screen_name: screenName},
                                                    },
                                                },
                                            },
                                            views: {count: "42000"},
                                            legacy: {
                                                id_str: tweetId,
                                                full_text: text,
                                                created_at: "Thu Dec 17 07:30:00 +0000 2026",
                                                favorite_count: 320,
                                                retweet_count: 68,
                                                reply_count: 19,
                                                extended_entities: {
                                                    media: [{
                                                        type: "photo",
                                                        media_url_https: mediaUrl,
                                                    }],
                                                },
                                            },
                                            ...(quotedText ? {
                                                quoted_status_result: {
                                                    result: {
                                                        rest_id: `${tweetId}99`,
                                                        core: {user_results: {result: {legacy: {name: "Quoted Lab", screen_name: "quoted_lab"}}}},
                                                        legacy: {
                                                            id_str: `${tweetId}99`,
                                                            full_text: quotedText,
                                                            favorite_count: 50,
                                                            retweet_count: 10,
                                                            reply_count: 2,
                                                        },
                                                    },
                                                },
                                            } : {}),
                                        },
                                    },
                                },
                            },
                        }],
                    }],
                },
            },
        },
    };
}

describe("X GraphQL 解析与风控识别", () => {
    test("解析推文正文、引用推文与图片媒体，并准确识别错误码 226 风控", () => {
        const parsed = parseXTimelineResponse(
            makeTimelinePayload("10001", "karpathy", "Andrej", "Local-first agents are shipping fast.", "https://pbs.twimg.com/media/abc.png", "Original benchmark thread"),
            "for_you",
        );
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.tweets).toHaveLength(1);
        expect(parsed.tweets[0]).toMatchObject({
            tweetId: "10001",
            authorName: "Andrej",
            authorHandle: "@karpathy",
            likes: 320,
            retweets: 68,
            replies: 19,
            views: 42000,
            quotedTweet: {authorHandle: "@quoted_lab", text: "Original benchmark thread"},
        });

        const risk = parseXTimelineResponse({errors: [{code: 226, message: "This request looks like it might be automated."}]}, "for_you");
        expect(risk).toMatchObject({ok: false, riskCode: 226});
    });
});

describe("cosmos.collectors.x", () => {
    test("凭据加密存储防泄漏、For You/Following 双流采集与真图缓存，遇 401/226 立即熔断且绝不死循环重试", async () => {
        const SECRET_AUTH_TOKEN = "X_AUTH_TOKEN_SUPER_SECRET_AABBCC1122";
        const SECRET_CT0 = "X_CT0_CSRF_TOKEN_SECRET_DDEEFF3344";

        let mode: "ok" | "http401" | "risk226" = "ok";
        let graphqlHits = 0;

        const fakeX = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(req): Response {
                const url = new URL(req.url);
                const cookie = req.headers.get("cookie") ?? "";
                const csrf = req.headers.get("x-csrf-token") ?? "";
                const authed = cookie.includes(`auth_token=${SECRET_AUTH_TOKEN}`) && csrf === SECRET_CT0;

                if (url.pathname === "/i/api/1.1/account/settings.json") {
                    if (!authed) return new Response("Unauthorized", {status: 401});
                    return Response.json({screen_name: "cosmos_reader"});
                }

                if (url.pathname.includes("/HomeTimeline") || url.pathname.includes("/HomeLatestTimeline")) {
                    graphqlHits += 1;
                    if (!authed || mode === "http401") return new Response("Unauthorized", {status: 401});
                    if (mode === "risk226") {
                        return Response.json({errors: [{code: 226, message: "Automated request rejected"}]});
                    }
                    const imgUrl = `${url.origin}/media/tweet.png`;
                    if (url.pathname.includes("/HomeTimeline")) {
                        return Response.json(makeTimelinePayload("20001", "ai_builder", "AI Builder", "For You: Local SQLite FTS5 benchmarks.", imgUrl, "Quoted: WAL mode details"));
                    }
                    return Response.json(makeTimelinePayload("20002", "sys_eng", "Sys Eng", "Following: Zero-browser GraphQL collector notes.", imgUrl));
                }

                if (url.pathname === "/media/tweet.png") {
                    return new Response(SAMPLE_PNG, {headers: {"content-type": "image/png"}});
                }

                return new Response("Not Found", {status: 404});
            },
        });
        cleanups.push(() => fakeX.stop(true));

        const clock = new ManualClock(START);
        const app = await startTestApp({
            clock,
            settings: {
                "x.apiBase": `http://127.0.0.1:${String(fakeX.port)}`,
                "x.tickSeconds": 600,
            },
        });
        cleanups.push(() => app.stop());

        // 1. 加密保存凭据，确保明文永不出现在响应或状态根文件中
        const saved = await app.api<XStatusView>(PLUGIN, "POST", "/auth/credentials", {
            authToken: SECRET_AUTH_TOKEN,
            ct0: SECRET_CT0,
        });
        expect(saved.status).toBe(200);
        expect(saved.body.configured).toBe(true);
        expect(saved.body.intervalMinutes).toBeGreaterThanOrEqual(30);
        expect(JSON.stringify(saved.body)).not.toContain(SECRET_AUTH_TOKEN);
        expect(JSON.stringify(saved.body)).not.toContain(SECRET_CT0);
        expect(app.filesContaining(SECRET_AUTH_TOKEN)).toEqual([]);
        expect(app.filesContaining(SECRET_CT0)).toEqual([]);

        // 2. 探活 + 双流采集
        const probed = await app.api<XProbeResult>(PLUGIN, "POST", "/auth/probe");
        expect(probed.body).toMatchObject({ok: true, loggedIn: true, screenName: "@cosmos_reader"});

        const collected = await app.api<XCollectResult>(PLUGIN, "POST", "/collect", {stream: "all"});
        expect(collected.status).toBe(200);
        expect(collected.body.status).toBe("succeeded");
        expect(collected.body.streams).toHaveLength(2);
        expect(collected.body.streams.every((s) => s.status === "succeeded" && s.created === 1)).toBe(true);

        // 验证信息流卡片、媒体代理与精读引用结构
        const feed = await app.api<FeedView>("cosmos.digest", "GET", "/feed?limit=10");
        const xCards = feed.body.cards.filter((card) => card.kind === "deep_article" && card.sourceKind === "x");
        expect(xCards).toHaveLength(2);
        const quotedCard = xCards.find((card) => card.kind === "deep_article" && card.platformMeta?.platform === "x" && card.platformMeta.quotedTweet !== null);
        expect(quotedCard).toBeDefined();
        if (quotedCard?.kind !== "deep_article") return;
        expect(quotedCard.coverUrl?.startsWith("/api/cosmos.media/assets/med_")).toBe(true);

        const deep = await app.api<DeepReadView>("cosmos.digest", "GET", `/items/${encodeURIComponent(quotedCard.itemId)}`);
        expect(deep.body.provenance.kind).toBe("x");
        expect(deep.body.platformMeta?.platform).toBe("x");
        expect(deep.body.media?.length).toBe(1);

        // 3. 遇到 226 风控立即熔断暂停，并通过 Watchdog 柔和提醒，后续定时与手动采集均不再请求上游
        mode = "risk226";
        clock.advance(5_000);
        const tripped = await app.api<XCollectResult>(PLUGIN, "POST", "/collect", {stream: "all"});
        expect(tripped.body.status).toBe("paused");
        expect(tripped.body.reason).toBe("x_226");

        const statusPaused = await app.api<XStatusView>(PLUGIN, "GET", "/status");
        expect(statusPaused.body.paused).toBe(true);
        expect(statusPaused.body.pausedReason).toContain("登录态失效/触发风控");

        const wd = await app.api<WatchdogStatusView>("cosmos.watchdog", "GET", "/status");
        const xChannel = wd.body.channels.find((ch) => ch.id === "x");
        expect(xChannel?.status).toBe("degraded");

        const hitsAtPause = graphqlHits;
        // 推进 2 小时定时 tick + 再次手动触发：必须零重试请求
        clock.advance(2 * 3_600_000);
        const blockedManual = await app.api<XCollectResult>(PLUGIN, "POST", "/collect", {stream: "all"});
        expect(blockedManual.body.status).toBe("paused");
        expect(graphqlHits).toBe(hitsAtPause);

        // 4. 重新同步凭据解除熔断，再测试 401 同样立即熔断
        mode = "http401";
        await app.api<XStatusView>(PLUGIN, "POST", "/auth/credentials", {
            authToken: SECRET_AUTH_TOKEN,
            ct0: SECRET_CT0,
        });
        const tripped401 = await app.api<XCollectResult>(PLUGIN, "POST", "/collect", {stream: "for_you"});
        expect(tripped401.body).toMatchObject({status: "paused", reason: "http_401"});

        // 5. 清除凭据
        const cleared = await app.api<{configured: boolean}>(PLUGIN, "POST", "/auth/clear");
        expect(cleared.body.configured).toBe(false);
    });
});
