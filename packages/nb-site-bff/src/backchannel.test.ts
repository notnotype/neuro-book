import {describe, expect, it} from "bun:test";

import {IDENTITY_API_PREFIX, IDENTITY_PATHS} from "@notnotype/nb-site-identity-contract";

import {lookupUserStatus} from "./backchannel";
import type {BffOptions} from "./types";

/** 只填 `lookupUserStatus` 用到的字段；账号站用进程内函数代替，请求体原样交给 `answer`。 */
function options(answer: (body: {userIds: number[]}, request: Request) => Response | Promise<Response>): {options: BffOptions; logs: string[]} {
    const logs: string[] = [];
    const fail = ((code: string, message: string) => new Error(`${code}: ${message}`)) as BffOptions["fail"];
    const made = {
        siteUrl: "https://account.example",
        logEventPrefix: "market",
        config: {clientId: "market", clientSecret: "secret", internalUrl: null, recheckSeconds: 60},
        log: {warn: (event: string) => logs.push(`warn ${event}`), error: (event: string) => logs.push(`error ${event}`)},
        oauthBackchannel: undefined,
        fail,
        firstPartyIdentity: async (request: Request) => {
            expect(new URL(request.url).pathname).toBe(`${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartyUserStatus}`);
            expect(request.headers.get("authorization")).toStartWith("Basic ");
            return answer((await request.json()) as {userIds: number[]}, request);
        },
    } as unknown as BffOptions;
    return {options: made, logs};
}

const ok = (users: unknown) => new Response(JSON.stringify({users}), {status: 200, headers: {"content-type": "application/json"}});

describe("lookupUserStatus：回答必须恰好覆盖请求的每个 id", () => {
    it("按 id 给出 known 与 banned", async () => {
        const {options: o} = options((body) => ok(body.userIds.map((id) => ({id, known: id !== 3, banned: id === 2}))));
        const result = await lookupUserStatus(o, [1, 2, 3]);
        expect([...result]).toEqual([
            [1, {known: true, banned: false}],
            [2, {known: true, banned: true}],
            [3, {known: false, banned: false}],
        ]);
    });

    it.each([
        ["多回了没问的 id", (ids: number[]) => [...ids, 99].map((id) => ({id, known: true, banned: true}))],
        ["少回了一个", (ids: number[]) => ids.slice(1).map((id) => ({id, known: true, banned: false}))],
        ["同一个 id 回了两次", (ids: number[]) => [...ids, ids[0]!].map((id) => ({id, known: true, banned: false}))],
        ["换了一个 id", (ids: number[]) => ids.map((id) => ({id: id === 2 ? 98 : id, known: true, banned: false}))],
    ])("%s：当作回答不对，抛 unavailable 并记 error", async (_name, make) => {
        const {options: o, logs} = options((body) => ok(make(body.userIds)));
        await expect(lookupUserStatus(o, [1, 2])).rejects.toThrow("unavailable");
        expect(logs).toContain("error market.identity_user_status_mismatch");
    });

    it.each([
        ["401", () => new Response("", {status: 401})],
        ["403", () => new Response("", {status: 403})],
        ["500", () => new Response("", {status: 500})],
        ["坏 JSON", () => new Response("{", {status: 200})],
        ["缺 known", () => ok([{id: 1, banned: false}])],
        ["多一个字段", () => ok([{id: 1, known: true, banned: false, role: "admin"}])],
    ])("账号站回 %s：抛 unavailable", async (_name, make) => {
        const {options: o} = options(() => make());
        await expect(lookupUserStatus(o, [1])).rejects.toThrow("unavailable");
    });

    it("账号站调不通：抛 unavailable", async () => {
        const {options: o} = options(() => {
            throw new TypeError("connection refused");
        });
        await expect(lookupUserStatus(o, [1])).rejects.toThrow("unavailable");
    });
});
