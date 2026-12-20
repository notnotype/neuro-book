/**
 * 重连时重取 RPC 端点：真实的连接对象与 fetch，对面是只回引导接口的 `Bun.serve`，按用例给出真实后端不会给的响应。
 */

import {afterEach, describe, expect, it} from "bun:test";

import {BROWSER_BOOTSTRAP_PATH, BROWSER_PROTOCOL_VERSION} from "nbook/shared/browser-bootstrap";

import {createConnection} from "./connection";
import {refreshEndpoint} from "./endpoint-refresh";

const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
    await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** 引导接口按 `respond` 回答；返回服务地址。 */
function serveBootstrap(respond: () => Response | Promise<Response>): string {
    const server = Bun.serve({hostname: "127.0.0.1", port: 0, fetch: (request) => (new URL(request.url).pathname === BROWSER_BOOTSTRAP_PATH ? respond() : new Response(null, {status: 404}))});
    stops.push(() => server.stop(true));
    return server.url.href;
}

const valid = {protocolVersion: BROWSER_PROTOCOL_VERSION, rpc: {port: 4100, path: "/"}, revision: "r", catalogs: [], plugins: []};
const live = (): AbortSignal => new AbortController().signal;

describe("重取 RPC 端点", () => {
    it("引导合法：交回其中的 rpc 端点", async () => {
        const url = serveBootstrap(() => Response.json(valid));
        expect(await refreshEndpoint(createConnection(url), live())).toEqual({port: 4100, path: "/"});
    });

    it("引导合法时把它交给 observe（窗口靠它记下 restartedFrom）；结构不符或取不到时不交", async () => {
        const seen: unknown[] = [];
        const observe = (bootstrap: unknown) => void seen.push(bootstrap);
        const url = serveBootstrap(() => Response.json({...valid, runId: "run-2", restartedFrom: "run-1"}));
        await refreshEndpoint(createConnection(url), live(), observe);
        expect(seen).toMatchObject([{runId: "run-2", restartedFrom: "run-1"}]);

        const broken = serveBootstrap(() => Response.json({...valid, rpc: {port: 0, path: "/"}}));
        await refreshEndpoint(createConnection(broken), live(), observe);
        const restarting = serveBootstrap(() => Response.json({error: {code: "server-starting"}}, {status: 503}));
        await refreshEndpoint(createConnection(restarting), live(), observe);
        expect(seen).toHaveLength(1);
    });

    it("协议版本不是本页面的：交回 incompatible，原因写明两边的版本；先于结构校验", async () => {
        const url = serveBootstrap(() => Response.json({protocolVersion: BROWSER_PROTOCOL_VERSION + 1}));
        expect(await refreshEndpoint(createConnection(url), live())).toEqual({incompatible: expect.stringMatching(new RegExp(`${String(BROWSER_PROTOCOL_VERSION + 1)}.*${String(BROWSER_PROTOCOL_VERSION)}`, "u"))});
    });

    it("版本相同但结构不符，或没有声明版本：交回 retry", async () => {
        const broken = serveBootstrap(() => Response.json({...valid, rpc: {port: 0, path: "/"}}));
        expect(await refreshEndpoint(createConnection(broken), live())).toEqual({retry: expect.any(String)});
        const unversioned = serveBootstrap(() => Response.json({rpc: valid.rpc}));
        expect(await refreshEndpoint(createConnection(unversioned), live())).toEqual({retry: expect.any(String)});
    });

    it("取引导失败（服务端正在重启回 503、服务端不在）：交回 retry，原因是连接对象给的", async () => {
        const restarting = serveBootstrap(() => Response.json({error: {code: "server-starting"}}, {status: 503}));
        expect(await refreshEndpoint(createConnection(restarting), live())).toEqual({retry: expect.stringMatching(/503.*server-starting/u)});

        const gone = serveBootstrap(() => Response.json(valid));
        await stops.pop()!();
        expect(await refreshEndpoint(createConnection(gone), live())).toEqual({retry: expect.any(String)});
    });

    it("signal 中止：在途的引导请求被取消，交回 retry 而不抛错", async () => {
        const held = Promise.withResolvers<Response>();
        const requested = Promise.withResolvers<void>();
        const url = serveBootstrap(() => {
            requested.resolve();
            return held.promise;
        });
        const controller = new AbortController();
        const refreshing = refreshEndpoint(createConnection(url), controller.signal);
        await requested.promise;
        controller.abort();
        expect(await refreshing).toEqual({retry: expect.any(String)});
        held.resolve(Response.json(valid));
    });
});
