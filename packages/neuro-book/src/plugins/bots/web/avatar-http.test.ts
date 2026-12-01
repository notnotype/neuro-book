/**
 * 头像路由的浏览器一侧（docs/specs/bots/bots.md 输出 11、12）：请求的方法、地址与表单，失败时交回的码。`fetch` 换成记录请求的替身，
 * 回包照服务端 `createAvatarRoutes` 的形状（`{error: {code, message}}`），路由本身在 `backend/service.test.ts` 里测。
 */

import {describe, expect, test} from "bun:test";

import {createAvatarHttp} from "./avatar-http";

function recorder(answer: () => Promise<Response>) {
    const requests: Array<{url: string; init: RequestInit}> = [];
    const reports: string[] = [];
    const http = createAvatarHttp(async (url, init) => {
        requests.push({url, init});
        return answer();
    }, (code) => void reports.push(code));
    return {http, requests, reports};
}

describe("头像路由的请求", () => {
    test("换头像：PUT 到 /api/nbook.bots/avatar/<id>，multipart 的 file 字段是导出的图；恢复：DELETE 同一地址；成功交回回执里的头像", async () => {
        let avatar = {version: "v9", custom: true};
        const {http, requests, reports} = recorder(async () => Response.json({avatar}));
        const image = new Blob(["webp"], {type: "image/webp"});
        expect(await http.upload("lyra", image)).toEqual({ok: true, avatar: {version: "v9", custom: true}});
        avatar = {version: null, custom: false} as unknown as typeof avatar;
        expect(await http.reset("lyra")).toEqual({ok: true, avatar: {version: null, custom: false}});
        expect(reports).toEqual([]);
        expect(requests.map((request) => [request.init.method, request.url])).toEqual([["PUT", "/api/nbook.bots/avatar/lyra"], ["DELETE", "/api/nbook.bots/avatar/lyra"]]);
        const file = (requests[0]!.init.body as FormData).get("file") as Blob;
        expect(file.type).toBe("image/webp");
        expect(await file.text()).toBe("webp");
        expect(requests[1]!.init.body).toBeUndefined();
    });

    test("成功但回执读不出头像：仍算成功（头像跟着 botsChanged 换），头像为 null，写一条诊断", async () => {
        const {http, reports} = recorder(async () => new Response(null, {status: 204}));
        expect(await http.upload("lyra", new Blob(["x"]))).toEqual({ok: true, avatar: null});
        expect(reports).toEqual(["avatar-receipt-unreadable"]);
    });

    test("失败交回服务端的码；回包读不出码时是 http-<状态>；请求发不出去是 unavailable；认不出的码与发不出去写诊断", async () => {
        const failed = recorder(async () => Response.json({error: {code: "too-large", message: "超过 1 MiB"}}, {status: 413}));
        expect(await failed.http.upload("lyra", new Blob(["x"]))).toEqual({ok: false, failure: {code: "too-large"}});
        expect(failed.reports).toEqual([]);
        const bare = recorder(async () => new Response("bad gateway", {status: 502}));
        expect(await bare.http.reset("lyra")).toEqual({ok: false, failure: {code: "http-502"}});
        expect(bare.reports).toEqual(["avatar-request-failed"]);
        const strange = recorder(async () => Response.json({error: {code: "teapot"}}, {status: 418}));
        expect(await strange.http.reset("lyra")).toEqual({ok: false, failure: {code: "teapot"}});
        expect(strange.reports).toEqual(["avatar-request-failed"]);
        const offline = recorder(async () => {
            throw new TypeError("Failed to fetch");
        });
        expect(await offline.http.reset("lyra")).toEqual({ok: false, failure: {code: "unavailable"}});
        expect(offline.reports).toEqual(["avatar-request-failed"]);
    });
});
