import {describe, expect, it} from "bun:test";

import {cooldownClock, cooldownSeconds} from "../src/console/cooldown";

describe("手动检查的冷却", () => {
    const now = Date.parse("2026-12-10T12:00:00.000Z");
    it("没有冷却或已过是 0，未到按秒向上取整", () => {
        expect(cooldownSeconds(null, now)).toBe(0);
        expect(cooldownSeconds("2026-12-10T11:59:59.000Z", now)).toBe(0);
        expect(cooldownSeconds("2026-12-10T12:00:00.001Z", now)).toBe(1);
        expect(cooldownSeconds("2026-12-10T12:04:30.000Z", now)).toBe(270);
        expect(cooldownSeconds("不是时间", now)).toBe(0);
    });
    it("写法：分:秒", () => {
        expect(cooldownClock(45)).toBe("0:45");
        expect(cooldownClock(270)).toBe("4:30");
        expect(cooldownClock(60)).toBe("1:00");
    });
});
