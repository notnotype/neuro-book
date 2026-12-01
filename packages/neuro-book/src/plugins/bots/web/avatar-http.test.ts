/**
 * 头像路由的浏览器一侧（docs/specs/bots/bots.md 输出 11、12）：请求的方法、地址与表单，失败时交回的码。`fetch` 换成记录请求的替身，
 * 回包照服务端 `createAvatarRoutes` 的形状（`{error: {code, message}}`），路由本身在 `backend/service.test.ts` 里测。
 */

import {describe, expect, test} from "bun:test";

import {createAvatarHttp} from "./avatar-http";

function recorder(answer: () => Promise<Response>) {
    const requests: Array<{url: string; init: RequestInit}> = [];
    const http = createAvatarHttp(async (url, init) => {
        requests.push({url, init});
        return answer();
    });
    return {http, requests};
}

describe("头像路由的请求", () => {
    test("换头像：PUT 到 /api/nbook.bots/avatar/<id>，multipart 的 file 字段是导出的图；恢复：DELETE 同一地址", async () => {
        const {http, requests} = recorder(async () => new Response(null, {status: 204}));
        const image = new Blob(["webp"], {type: "image/webp"});
        expect(await http.upload("lyra", image)).toEqual({ok: true});
        expect(await http.reset("lyra")).toEqual({ok: true});
        expect(requests.map((request) => [request.init.method, request.url])).toEqual([["PUT", "/api/nbook.bots/avatar/lyra"], ["DELETE", "/api/nbook.bots/avatar/lyra"]]);
        const file = (requests[0]!.init.body as FormData).get("file") as Blob;
        expect(file.type).toBe("image/webp");
        expect(await file.text()).toBe("webp");
        expect(requests[1]!.init.body).toBeUndefined();
    });

    test("失败交回服务端的码；回包读不出码时是 http-<状态>；请求发不出去是 unavailable", async () => {
        const failed = recorder(async () => Response.json({error: {code: "too-large", message: "超过 1 MiB"}}, {status: 413}));
        expect(await failed.http.upload("lyra", new Blob(["x"]))).toEqual({ok: false, failure: {code: "too-large"}});
        const bare = recorder(async () => new Response("bad gateway", {status: 502}));
        expect(await bare.http.reset("lyra")).toEqual({ok: false, failure: {code: "http-502"}});
        const offline = recorder(async () => {
            throw new TypeError("Failed to fetch");
        });
        expect(await offline.http.reset("lyra")).toEqual({ok: false, failure: {code: "unavailable"}});
    });
});
