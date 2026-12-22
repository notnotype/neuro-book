/**
 * 失败码（connect-failure.ts，docs/specs/models/connect.md 输出 10、11）：按模型服务真实给出的“类别加码”分；经真实服务端走一遍的
 * 在 connector.test.ts。
 */

import {describe, expect, it} from "bun:test";

import {connectFailureOf, listingFailureOf} from "./connect-failure";

const remote = {local: false};
const local = {local: true};

describe("检测失败的码（输出 10、11）", () => {
    it("限流是 busy、余额是 quota，两者分开", () => {
        expect(connectFailureOf({kind: "rate_limit", code: null}, remote)).toBe("busy");
        expect(connectFailureOf({kind: "quota", code: null}, remote)).toBe("quota");
    });

    it.each([
        [{kind: "auth", code: "missing-key"}, remote, "auth"],
        [{kind: "network", code: "timeout"}, remote, "network"],
        [{kind: "network", code: null}, local, "local"],
        [{kind: "local", code: "proxy-unsupported"}, remote, "network"],
        [{kind: "local", code: "model-incomplete"}, remote, "window"],
        [{kind: "provider", code: "model-not-found"}, remote, "model"],
        [{kind: "provider", code: "not-found"}, remote, "address"],
        [{kind: "provider", code: null}, remote, "other"],
        [{kind: "context_overflow", code: null}, remote, "other"],
    ] as const)("%j → %s", (failure, place, code) => {
        expect(connectFailureOf(failure, place)).toBe(code);
    });

    it("列表报错：bad-response 是没拿到名单，cancelled 接着等", () => {
        expect(listingFailureOf("bad-response", remote)).toBe("no-model");
        expect(listingFailureOf("not-found", remote)).toBe("address");
        expect(listingFailureOf("unreachable", local)).toBe("local");
        expect(listingFailureOf("no-credentials", remote)).toBe("auth");
        expect(listingFailureOf("cancelled", remote)).toBeNull();
    });
});
