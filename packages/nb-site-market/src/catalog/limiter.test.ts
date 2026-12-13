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

describe("来源数记满（输出 29）", () => {
    it("10 万个来源记满之后，新来源照样放行、不计数；已记着的来源照常计数", () => {
        const {limiter: l} = limiter();
        const address = (index: number): string => `10.${String(Math.floor(index / 65_536))}.${String(Math.floor(index / 256) % 256)}.${String(index % 256)}`;
        for (let index = 0; index < 100_000; index += 1) l.take(address(index));
        expect(l.health().sources).toBe(100_000);
        // 第 100001 个新来源连发超过额度也不被拒，也不进表。
        expect(Array.from({length: 130}, () => l.take("203.0.113.1").ok).every(Boolean)).toBe(true);
        expect(l.health().sources).toBe(100_000);
        // 已记着的来源仍按额度计。
        expect(Array.from({length: 121}, () => l.take(address(0)).ok).filter((ok) => !ok)).toHaveLength(2);
    });
});
