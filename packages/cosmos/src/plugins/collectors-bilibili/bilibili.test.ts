import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";
import {createHash} from "node:crypto";

import type {DeepReadView, FeedView} from "cosmos/plugins/digest/shared/contracts";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {startTestApp} from "cosmos/server/testing/test-app";

import {renderQrSvg} from "./backend/qr-svg";
import {deriveMixinKey, extractWbiKeyFromUrl, signWbiParams} from "./backend/wbi";
import type {
    BilibiliCollectResult,
    BilibiliProbeResult,
    BilibiliQrCodeView,
    BilibiliQrPollView,
    BilibiliStatusView,
} from "./shared/contracts";

setDefaultTimeout(30_000);

const PLUGIN = "cosmos.collectors.bilibili";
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

describe("B 站 WBI 与离线二维码", () => {
    test("WBI 签名按官方 64 位置换表过滤特殊字符并算出确定性 w_rid", () => {
        const imgKey = extractWbiKeyFromUrl("https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png");
        const subKey = extractWbiKeyFromUrl("https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png");
        expect(imgKey).toBe("7cd084941338484aae1ad9425b84077c");
        const mixin = deriveMixinKey(imgKey, subKey);
        expect(mixin).toBe("ea1db124af3c7062474693fa704f4ff8");

        const query = signWbiParams({foo: "114", bar: "514!", baz: "1919810"}, {imgKey, subKey}, 1702204169_000);
        const params = new URLSearchParams(query);
        expect(params.get("bar")).toBe("514");
        expect(params.get("wts")).toBe("1702204169");
        const unsigned = "bar=514&baz=1919810&foo=114&wts=1702204169";
        expect(params.get("w_rid")).toBe(createHash("md5").update(unsigned + mixin).digest("hex"));
    });

    test("离线 SVG 二维码生成器产出完整合法 SVG 路径，无外网依赖", () => {
        const svg = renderQrSvg("https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=testkey123456");
        expect(svg.startsWith("<svg ")).toBe(true);
        expect(svg).toContain('viewBox="0 0 ');
        expect(svg).toContain('<path fill="#111111" d="M');
        expect(svg.endsWith("</svg>")).toBe(true);
    });
});

describe("cosmos.collectors.bilibili", () => {
    test("页内二维码扫码状态机、凭据加密防泄漏、WBI 双流采集、防盗链封面入库与官方 AI 视频导读全链路", async () => {
        const IMG_KEY = "7cd084941338484aae1ad9425b84077c";
        const SUB_KEY = "4932caff0ff746eab6f01bf08b70ac45";
        const MIXIN = deriveMixinKey(IMG_KEY, SUB_KEY);
        const SECRET_SESSDATA = "SESSDATA_SUPER_SECRET_TOKEN_998877";
        const SECRET_JCT = "BILI_JCT_SECRET_445566";
        const SECRET_REFRESH = "REFRESH_TOKEN_SECRET_332211";
        const RAW_UID = "382910475";

        let pollStep = 0;
        let coverRefererOk = false;
        let wbiVerifiedOnRcmd = false;
        let aiSummaryFetched = false;

        const fakeBili = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(req): Response {
                const url = new URL(req.url);
                const cookie = req.headers.get("cookie") ?? "";

                if (url.pathname === "/x/passport-login/web/qrcode/generate") {
                    return Response.json({
                        code: 0,
                        data: {
                            url: "https://passport.bilibili.com/h5-app/passport/login/scan?qrcode_key=qr_key_demo_001",
                            qrcode_key: "qr_key_demo_001",
                        },
                    });
                }

                if (url.pathname === "/x/passport-login/web/qrcode/poll") {
                    const key = url.searchParams.get("qrcode_key");
                    if (key === "expired_key") {
                        return Response.json({code: 0, data: {code: 86038, message: "二维码已失效"}});
                    }
                    pollStep += 1;
                    if (pollStep === 1) {
                        return Response.json({code: 0, data: {code: 86101, message: "未扫码"}});
                    }
                    if (pollStep === 2) {
                        return Response.json({code: 0, data: {code: 86090, message: "二维码已扫码未确认"}});
                    }
                    const headers = new Headers({"content-type": "application/json"});
                    headers.append("set-cookie", `SESSDATA=${SECRET_SESSDATA}; Path=/; HttpOnly`);
                    headers.append("set-cookie", `bili_jct=${SECRET_JCT}; Path=/`);
                    headers.append("set-cookie", `DedeUserID=${RAW_UID}; Path=/`);
                    return new Response(JSON.stringify({
                        code: 0,
                        data: {
                            code: 0,
                            message: "",
                            refresh_token: SECRET_REFRESH,
                            url: `https://www.bilibili.com/?DedeUserID=${RAW_UID}`,
                        },
                    }), {status: 200, headers});
                }

                if (url.pathname === "/x/frontend/finger/spi") {
                    return Response.json({code: 0, data: {b_3: "BUVID3_FAKE_112233", b_4: "BUVID4_FAKE_445566"}});
                }

                if (url.pathname === "/x/web-interface/nav") {
                    const loggedIn = cookie.includes(`SESSDATA=${SECRET_SESSDATA}`);
                    return Response.json({
                        code: loggedIn ? 0 : -101,
                        data: {
                            isLogin: loggedIn,
                            uname: loggedIn ? "硬核极客UP" : "",
                            mid: loggedIn ? Number(RAW_UID) : 0,
                            wbi_img: {
                                img_url: `https://i0.hdslb.com/bfs/wbi/${IMG_KEY}.png`,
                                sub_url: `https://i0.hdslb.com/bfs/wbi/${SUB_KEY}.png`,
                            },
                        },
                    });
                }

                if (url.pathname === "/x/web-interface/wbi/index/top/feed/rcmd") {
                    if (!cookie.includes(`SESSDATA=${SECRET_SESSDATA}`)) {
                        return Response.json({code: -101, message: "账号未登录"});
                    }
                    const wRid = url.searchParams.get("w_rid") ?? "";
                    const entries = [...url.searchParams.entries()].filter(([k]) => k !== "w_rid").sort(([a], [b]) => a.localeCompare(b));
                    const unsigned = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
                    const expectedRid = createHash("md5").update(unsigned + MIXIN).digest("hex");
                    if (wRid !== expectedRid) {
                        return Response.json({code: -403, message: "WBI 校验失败"});
                    }
                    wbiVerifiedOnRcmd = true;
                    return Response.json({
                        code: 0,
                        data: {
                            item: [{
                                bvid: "BV1CosmosTest1",
                                id: 1001,
                                cid: 2001,
                                title: "本地优先架构与 SQLite WAL 深度拆解",
                                desc: "用实测压测数据讲透单写多读并发边界。",
                                pic: `${url.origin}/img/bili-cover.png`,
                                duration: 754,
                                pubdate: Math.floor((START - 3_600_000) / 1000),
                                owner: {name: "系统架构研究所", mid: 556677},
                                stat: {view: 128500, like: 9600},
                                rcmd_reason: {content: "高口碑技术长视频"},
                            }],
                        },
                    });
                }

                if (url.pathname === "/x/web-interface/view/conclusion/get") {
                    aiSummaryFetched = true;
                    return Response.json({
                        code: 0,
                        data: {
                            model_result: {
                                summary: "本视频系统拆解了 SQLite WAL 在本地优先工作台中的写锁与 FTS5 同步实践。",
                                outline: [{
                                    title: "核心实践",
                                    part_outline: [
                                        {content: "先设 busy_timeout 再切 WAL 模式避免冷启动锁冲突"},
                                        {content: "通过同事务触发器保证全文检索索引不留孤儿行"},
                                    ],
                                }],
                            },
                        },
                    });
                }

                if (url.pathname === "/x/polymer/web-dynamic/v1/feed/all") {
                    if (!cookie.includes(`SESSDATA=${SECRET_SESSDATA}`)) {
                        return Response.json({code: -101, message: "账号未登录"});
                    }
                    return Response.json({
                        code: 0,
                        data: {
                            items: [{
                                id_str: "9988776655",
                                modules: {
                                    module_author: {name: "硬件供应链前线", mid: 889900, pub_ts: Math.floor((START - 1_800_000) / 1000)},
                                    module_dynamic: {
                                        desc: {text: "今晚更新液冷机柜二供最新实拍对比"},
                                        major: {
                                            archive: {
                                                bvid: "BV1CosmosDyn02",
                                                aid: 1002,
                                                cid: 2002,
                                                title: "液冷快接头二供实测拆解",
                                                desc: "现场压力测试结果与良率变化分析。",
                                                cover: `${url.origin}/img/bili-cover.png`,
                                                duration_text: "08:42",
                                                stat: {play: "45200"},
                                            },
                                        },
                                    },
                                    module_stat: {like: {count: 2300}},
                                },
                            }],
                        },
                    });
                }

                if (url.pathname === "/img/bili-cover.png") {
                    if (req.headers.get("referer") !== "https://www.bilibili.com/") {
                        return new Response("Hotlink Blocked", {status: 403});
                    }
                    coverRefererOk = true;
                    return new Response(SAMPLE_PNG, {headers: {"content-type": "image/png"}});
                }

                return new Response("Not Found", {status: 404});
            },
        });
        cleanups.push(() => fakeBili.stop(true));

        const baseUrl = `http://127.0.0.1:${String(fakeBili.port)}`;
        const clock = new ManualClock(START);
        const app = await startTestApp({
            clock,
            settings: {
                "bilibili.passportBase": baseUrl,
                "bilibili.apiBase": baseUrl,
            },
        });
        cleanups.push(() => app.stop());

        // 1. 生成二维码并走完 waiting -> scanned -> confirmed 及 expired 状态
        const qr = await app.api<BilibiliQrCodeView>(PLUGIN, "POST", "/auth/qrcode");
        expect(qr.status).toBe(200);
        expect(qr.body.qrcodeKey).toBe("qr_key_demo_001");
        expect(qr.body.svg).toContain("<svg ");

        expect((await app.api<BilibiliQrPollView>(PLUGIN, "GET", "/auth/poll?key=expired_key")).body.status).toBe("expired");
        expect((await app.api<BilibiliQrPollView>(PLUGIN, "GET", "/auth/poll?key=qr_key_demo_001")).body.status).toBe("waiting");
        expect((await app.api<BilibiliQrPollView>(PLUGIN, "GET", "/auth/poll?key=qr_key_demo_001")).body.status).toBe("scanned");

        const confirmed = await app.api<BilibiliQrPollView>(PLUGIN, "GET", "/auth/poll?key=qr_key_demo_001");
        expect(confirmed.body).toMatchObject({
            status: "confirmed",
            loggedIn: true,
            nickname: "硬核极客UP",
            maskedUid: "uid_***475",
        });

        // 严格防泄漏校验：明文 SESSDATA / bili_jct / refresh_token / 真实 UID 不得出现在响应或状态根文件
        expect(JSON.stringify(confirmed.body)).not.toContain(SECRET_SESSDATA);
        expect(JSON.stringify(confirmed.body)).not.toContain(RAW_UID);
        expect(app.filesContaining(SECRET_SESSDATA)).toEqual([]);
        expect(app.filesContaining(SECRET_JCT)).toEqual([]);
        expect(app.filesContaining(SECRET_REFRESH)).toEqual([]);
        expect(app.filesContaining(RAW_UID)).toEqual([]);

        // 2. 探活 + 采集双流
        const probed = await app.api<BilibiliProbeResult>(PLUGIN, "POST", "/auth/probe");
        expect(probed.body).toMatchObject({ok: true, loggedIn: true, nickname: "硬核极客UP", maskedUid: "uid_***475"});

        const collected = await app.api<BilibiliCollectResult>(PLUGIN, "POST", "/collect", {stream: "all"});
        expect(collected.status).toBe(200);
        expect(collected.body.status).toBe("succeeded");
        expect(wbiVerifiedOnRcmd).toBe(true);
        expect(coverRefererOk).toBe(true);
        expect(aiSummaryFetched).toBe(true);
        expect(collected.body.streams).toHaveLength(2);
        expect(collected.body.streams.every((s) => s.status === "succeeded" && s.created === 1)).toBe(true);

        // 3. 验证 digest 信息流、精读详情与受控图片代理均可读取
        const feed = await app.api<FeedView>("cosmos.digest", "GET", "/feed?limit=10");
        const biliCard = feed.body.cards.find((card) => card.kind === "deep_article" && card.sourceKind === "bilibili");
        expect(biliCard).toBeDefined();
        if (biliCard?.kind !== "deep_article") return;
        expect(biliCard.coverUrl?.startsWith("/api/cosmos.media/assets/med_")).toBe(true);
        expect(biliCard.platformMeta?.platform).toBe("bilibili");

        const coverRes = await fetch(`${app.baseUrl}${biliCard.coverUrl!}`);
        expect(coverRes.status).toBe(200);
        expect(coverRes.headers.get("content-type")).toBe("image/png");

        const readRes = await app.api<DeepReadView>("cosmos.digest", "GET", `/items/${encodeURIComponent(biliCard.itemId)}`);
        expect(readRes.status).toBe(200);
        expect(readRes.body.provenance.kind).toBe("bilibili");
        expect(readRes.body.media?.length).toBeGreaterThan(0);

        // 4. 登出清凭据
        const loggedOut = await app.api<{loggedIn: boolean}>(PLUGIN, "POST", "/auth/logout");
        expect(loggedOut.body.loggedIn).toBe(false);
        const afterLogout = await app.api<BilibiliStatusView>(PLUGIN, "GET", "/status");
        expect(afterLogout.body.loggedIn).toBe(false);
    });
});
