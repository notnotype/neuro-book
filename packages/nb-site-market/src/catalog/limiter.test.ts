import {describe, expect, it} from "bun:test";

import {createCatalogLimiter} from "./limiter";

const MINUTE = 60_000;
const START = Math.floor(Date.parse("2026-12-12T12:00:00Z") / MINUTE) * MINUTE;

function limiter() {
    let now = START;
    return {limiter: createCatalogLimiter(() => now), setNow: (ms: number) => void (now = ms)};
}

describe("公开目录的限流（输出 29）", () => {
    it("每分钟第 120 个过、第 121 个拒，下一分钟又能过", () => {
        const {limiter: l, setNow} = limiter();
        const results = Array.from({length: 121}, () => l.take("198.51.100.1").ok);
        expect(results.slice(0, 120).every(Boolean)).toBe(true);
        expect(results[120]).toBe(false);
        // 漏写 windowMs 时缺省是 10 分钟窗口，这一步会还被拒。
        setNow(START + MINUTE);
        expect(l.take("198.51.100.1").ok).toBe(true);
    });

    it("同一个 /64 下的两个 IPv6 地址合计", () => {
        const {limiter: l} = limiter();
        for (let index = 0; index < 120; index += 1) l.take(index % 2 === 0 ? "2001:db8:0:1::1" : "2001:db8:0:1::2");
        expect(l.take("2001:db8:0:1::3").ok).toBe(false);
    });

    it("health 的 rejected 与 sources 随窗口清零", () => {
        const {limiter: l, setNow} = limiter();
        for (let index = 0; index < 122; index += 1) l.take("198.51.100.1");
        l.take("198.51.100.2");
        expect(l.health()).toEqual({rejected: 2, sources: 2});
        setNow(START + MINUTE);
        expect(l.health()).toEqual({rejected: 0, sources: 0});
    });
});
