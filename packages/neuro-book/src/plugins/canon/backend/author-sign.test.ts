/**
 * 轻量进程内 HMAC 作者确认签发与远程边界测试（docs/specs/canon/revisions.md 输出 21）。
 */

import {readdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import type {Decision, WriteRequest} from "@notnotype/nb-canon";
import type {RemoteConsumer, RemoteMethodContext} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {BUILTIN_COMPONENTS} from "../shared/components";
import type {canonWorldContract} from "../shared/contracts";
import {createAuthorSigner} from "./author-sign";
import {remoteWorld} from "./remote";
import {createWorldHost, type WorldHost} from "./world-host";

const browserConsumer: RemoteConsumer = {
    instanceId: "browser-1",
    location: "browser",
    client: "author-client",
    plugin: "nbook.plot",
    entry: "web",
    generation: 1,
    via: null,
};

const serverConsumer: RemoteConsumer = {
    instanceId: "server-1",
    location: "server",
    client: null,
    plugin: "nbook.agent",
    entry: "server",
    generation: 1,
    via: null,
};

const methodContext = {
    signal: new AbortController().signal,
    ok: (value: unknown) => ({ok: true as const, value}),
    fail: (code: string, detail?: unknown) => ({ok: false as const, code, ...(detail === undefined ? {} : {detail})}),
} as unknown as RemoteMethodContext<(typeof canonWorldContract)["methods"]["publish"]> & RemoteMethodContext<(typeof canonWorldContract)["methods"]["revert"]>;

function decidedRequest(requestId: string, baseVersion: number, id = "tmp:d1", extra: Partial<WriteRequest> = {}): WriteRequest {
    const decision: Decision = {
        id,
        text: "星瑕何时知晓真相",
        candidates: ["第 3 章", "第 10 章"],
        about: [],
        hints: [],
        status: "decided",
        conclusion: "第 10 章",
        reason: "留足悬念",
    };
    return {
        requestId,
        by: {kind: "author"},
        what: "edit",
        title: "拍板真相揭示时机",
        baseVersion,
        puts: [{ref: {kind: "decision", id}, after: decision}],
        ...extra,
    };
}

let root = "";
let host: WorldHost | null = null;

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-canon", "author-sign");
});

afterEach(async () => {
    await host?.stop();
    host = null;
    await rm(root, {recursive: true, force: true});
});

async function setup() {
    host = createWorldHost(root, () => undefined, "proj-t48");
    host.setComponents(BUILTIN_COMPONENTS);
    const service = await host.ready();
    if ("code" in service) throw new Error(service.code);
    const browser = remoteWorld(host, {tokens: new Set(), views: new Set()}, browserConsumer);
    const server = remoteWorld(host, {tokens: new Set(), views: new Set()}, serverConsumer);
    return {host, service, browser, server};
}

describe("author-sign：签名格式与进程内临时密钥", () => {
    it("非 64 位十六进制签名直接返回 false，不抛 timingSafeEqual 长度异常", () => {
        const signer = createAuthorSigner("proj-1");
        const base = {
            author: "author",
            via: "confirm" as const,
            id: "c1",
            quote: "确认",
            time: "2026-12-07T00:00:00.000Z",
            binds: {project: "proj-1", requestId: "r1", request: "a", decision: "d1", transition: "new→decided", fields: "b"},
        };
        expect(signer.verify({...base, signature: ""})).toBe(false);
        expect(signer.verify({...base, signature: "abcd"})).toBe(false);
        expect(signer.verify({...base, signature: "z".repeat(64)})).toBe(false);
        expect(signer.verify({...base, signature: "0".repeat(64)})).toBe(false);
    });
});

describe("remoteWorld：浏览器确认签发边界（revisions.md 输出 21）", () => {
    it("无授权定稿报 author-source-required；browser + 匹配 previewVersion 签发 via: confirm 并写入 source，且不落盘密钥", async () => {
        const {service, browser} = await setup();
        const v0 = service.status().version;

        const denied = await browser.methods.publish({request: decidedRequest("req-no-auth", v0)}, methodContext);
        expect(denied).toMatchObject({ok: false, code: "canon", detail: {code: "author-source-required"}});

        const ok = await browser.methods.publish({
            request: decidedRequest("req-confirm", v0),
            authorConfirm: {previewVersion: v0, quote: "作者在待定页确认定稿"},
        }, methodContext);
        expect(ok.ok).toBe(true);
        if (!ok.ok) return;
        const published = ok.value as {revision: string; version: number; ids: Record<string, string>};
        const decisionId = published.ids["tmp:d1"]!;
        const stored = service.world.object({kind: "decision", id: decisionId}) as Decision;
        expect(stored.status).toBe("decided");
        expect(stored.source).toMatchObject({
            author: "author-client",
            via: "confirm",
            quote: "作者在待定页确认定稿",
        });

        // 确认 .nbook/world/ 下只有 log 目录，没有密钥文件。
        const worldFiles = await readdir(join(root, ".nbook", "world"));
        expect(worldFiles).toEqual(["log"]);

        // 幂等重放：版本已推进后重发相同 requestId 仍返回 repeated: true，不误报 version-conflict。
        const repeated = await browser.methods.publish({
            request: decidedRequest("req-confirm", v0),
            authorConfirm: {previewVersion: v0, quote: "作者在待定页确认定稿"},
        }, methodContext);
        expect(repeated).toMatchObject({ok: true, value: {revision: published.revision, repeated: true}});

        // 还原已定决策同样要求授权；browser 带匹配 previewVersion 放行。
        const revertDenied = await browser.methods.revert({
            revision: published.revision,
            withDependents: false,
            requestId: "rev-no-auth",
            by: {kind: "author"},
        }, methodContext);
        expect(revertDenied).toMatchObject({ok: false, code: "canon", detail: {code: "author-source-required"}});

        const v1 = service.status().version;
        const revertOk = await browser.methods.revert({
            revision: published.revision,
            withDependents: false,
            requestId: "rev-confirm",
            by: {kind: "author"},
            authorConfirm: {previewVersion: v1, quote: "确认还原定稿"},
        }, methodContext);
        expect(revertOk.ok).toBe(true);
        expect(service.world.object({kind: "decision", id: decisionId})).toBeUndefined();
    });

    it("previewVersion 过时返回 version-conflict；authorConfirm 与 authorizations 共存及 server 调用均报 author-source-invalid", async () => {
        const {service, browser, server} = await setup();
        const v0 = service.status().version;

        // server 传 authorConfirm 拒收。
        const fromServer = await server.methods.publish({
            request: decidedRequest("req-srv", v0),
            authorConfirm: {previewVersion: v0},
        }, methodContext);
        expect(fromServer).toMatchObject({ok: false, code: "canon", detail: {code: "author-source-invalid", reason: "confirm-not-browser"}});

        // authorConfirm 与 authorizations 互斥。
        const both = await browser.methods.publish({
            request: decidedRequest("req-both", v0, "tmp:d1", {authorizations: []}),
            authorConfirm: {previewVersion: v0},
        }, methodContext);
        expect(both).toMatchObject({ok: false, code: "canon", detail: {code: "author-source-invalid", reason: "confirm-with-authorizations"}});

        // 先推进一次版本，再拿旧 previewVersion 提交：必须报 version-conflict。
        const pendingDecision: Decision = {id: "tmp:p", text: "待定", candidates: [], about: [], hints: [], status: "pending"};
        const bump = await browser.methods.publish({
            request: {requestId: "req-bump", by: {kind: "author"}, what: "edit", title: "推进版本", baseVersion: v0, puts: [{ref: {kind: "decision", id: "tmp:p"}, after: pendingDecision}]},
        }, methodContext);
        expect(bump.ok).toBe(true);
        const v1 = service.status().version;
        expect(v1).toBeGreaterThan(v0);

        const stale = await browser.methods.publish({
            request: decidedRequest("req-stale", v1),
            authorConfirm: {previewVersion: v0},
        }, methodContext);
        expect(stale).toMatchObject({ok: false, code: "canon", detail: {code: "version-conflict"}});

        const staleRevert = await browser.methods.revert({
            revision: "r1",
            withDependents: false,
            requestId: "rev-stale",
            by: {kind: "author"},
            authorConfirm: {previewVersion: v0},
        }, methodContext);
        expect(staleRevert).toMatchObject({ok: false, code: "canon", detail: {code: "version-conflict"}});
    });
});
