import {describe, expect, it} from "vitest";

import {
    DEFAULT_LOCAL_PLAYWRIGHT_WORKERS,
    DEFAULT_LOCAL_VITEST_MAX_WORKERS,
    isCiEnvironment,
    playwrightWorkers,
    vitestMaxWorkers,
} from "../src/runner-limits";

describe("runner-limits 进程并发上限", () => {
    it("本机默认限制 Vitest 为 2、Playwright 为 1", () => {
        expect(isCiEnvironment({})).toBe(false);
        expect(isCiEnvironment({CI: ""})).toBe(false);
        expect(isCiEnvironment({CI: "0"})).toBe(false);
        expect(isCiEnvironment({CI: "false"})).toBe(false);

        expect(vitestMaxWorkers({})).toBe(DEFAULT_LOCAL_VITEST_MAX_WORKERS);
        expect(vitestMaxWorkers({CI: "false"})).toBe(2);
        expect(playwrightWorkers({})).toBe(DEFAULT_LOCAL_PLAYWRIGHT_WORKERS);
        expect(playwrightWorkers({CI: "0"})).toBe(1);
    });

    it("CI 环境默认不限制并发，保持运行器原有并发不变慢", () => {
        expect(isCiEnvironment({CI: "true"})).toBe(true);
        expect(isCiEnvironment({CI: "1"})).toBe(true);

        expect(vitestMaxWorkers({CI: "true"})).toBeUndefined();
        expect(vitestMaxWorkers({CI: "1"})).toBeUndefined();
        expect(playwrightWorkers({CI: "true"})).toBeUndefined();
        expect(playwrightWorkers({CI: "1"})).toBeUndefined();
    });

    it("可通过环境变量放宽或取消限制，专用环境变量优先于通用变量", () => {
        expect(vitestMaxWorkers({VITEST_MAX_WORKERS: "4"})).toBe(4);
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "6", VITEST_MAX_WORKERS: "2"})).toBe(6);
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "50%"})).toBe("50%");
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "0"})).toBeUndefined();

        expect(playwrightWorkers({PLAYWRIGHT_WORKERS: "2"})).toBe(2);
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "3", PLAYWRIGHT_WORKERS: "1"})).toBe(3);
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "100%"})).toBe("100%");
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "0"})).toBeUndefined();

        // CI 下显式设置环境变量仍可按需覆盖。
        expect(vitestMaxWorkers({CI: "true", NBOOK_VITEST_MAX_WORKERS: "3"})).toBe(3);
        expect(playwrightWorkers({CI: "true", NBOOK_PLAYWRIGHT_WORKERS: "2"})).toBe(2);
    });

    it("非法环境变量值尽早报错，不静默回退", () => {
        for (const invalid of ["-1", "1.5", "many", "0%", "101%", "%"]) {
            expect(() => vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: invalid})).toThrow(/NBOOK_VITEST_MAX_WORKERS/u);
            expect(() => playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: invalid})).toThrow(/NBOOK_PLAYWRIGHT_WORKERS/u);
        }
    });
});
