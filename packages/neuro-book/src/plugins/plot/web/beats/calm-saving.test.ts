import {describe, expect, test} from "bun:test";
import {effectScope, ref} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import {useCalmSaving} from "./calm-saving";

describe("底栏的“正在存”", () => {
    test("存得快不写；一直写着时只写上一次，停下来才换回去", () => {
        const clock = new ManualClock();
        const busy = ref(false);
        const scope = effectScope();
        const shown = scope.run(() => useCalmSaving(busy, clock))!;
        const pass = (now: boolean, ms: number): boolean => {
            busy.value = now;
            clock.advance(ms);
            return shown.value;
        };
        expect([pass(true, 400), pass(false, 5000)]).toEqual([false, false]);
        // 每两秒存一次，中间停几十毫秒。
        expect(pass(true, 1900)).toBe(true);
        expect([pass(false, 40), pass(true, 1900), pass(false, 40), pass(true, 1900)]).toEqual([true, true, true, true]);
        expect([pass(false, 600), pass(false, 200)]).toEqual([true, false]);
        // 组件拆掉以后不再动。
        busy.value = true;
        scope.stop();
        clock.advance(5000);
        expect(shown.value).toBe(false);
    });
});
