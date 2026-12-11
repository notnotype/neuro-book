import {afterEach, describe, expect, it} from "bun:test";

import {download} from "@notnotype/nb-plugin-format/fetch";

import {FakeGithub} from "../testing/github";
import {classifyDownload} from "./classify";
import {createMarketFetch} from "./egress";

let github: FakeGithub | null = null;
afterEach(() => github?.stop());

/** 经市场的出口下载一个固定地址，假 GitHub 按给定的应答；返回归成哪一类。 */
async function outcome(answer: () => Response) {
    github = new FakeGithub();
    github.faults.set("/o/r/", answer);
    const egress = createMarketFetch(github.url);
    const result = await download("https://github.com/o/r/releases.atom", {fetch: egress.fetch, mirrors: [], limit: 1024, trust: "remote"});
    return result.ok ? "ok" : classifyDownload(result, egress.blockedHost());
}

const transient = (reason: string) => ({kind: "transient", reason});
const failed = (code: string) => ({kind: "failed", code});

describe("下载失败归哪一类（site.market 输出 8、9、11）", () => {
    it.each([
        ["服务端错误", () => new Response("", {status: 503}), transient("source-unreachable")],
        ["限流", () => new Response("", {status: 429, headers: {"Retry-After": "120"}}), transient("rate-limited")],
        ["没有这个东西", () => new Response("", {status: 404}), failed("source-not-found")],
        ["别的状态码", () => new Response("", {status: 401}), failed("source-unreachable")],
        ["超过大小上限", () => new Response("x".repeat(2048)), failed("source-unreachable")],
    ])("%s", async (_name, answer, expected) => {
        expect(await outcome(answer)).toMatchObject(expected);
    });

    it("跳到 GitHub 以外的主机：请求不发出，记下是哪台", async () => {
        expect(await outcome(() => Response.redirect("https://evil.example/pkg.zip", 302))).toMatchObject({kind: "failed", code: "source-unreachable", host: "evil.example"});
        expect(github!.requests).toHaveLength(1);
    });
});
