import {describe, expect, test} from "bun:test";
import {readNavWidth, writeNavWidth} from "../src/web/host/prefs.js";

describe("左侧导航浮岛宽度偏好", () => {
    test("偏好存取：没存过或存坏了按 260，旧外壳存下的超范围值夹回", () => {
        const store = new Map<string, string>();
        const previous = Reflect.get(globalThis, "window");
        Reflect.set(globalThis, "window", {localStorage: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => void store.set(key, value),
        }});
        try {
            expect(readNavWidth()).toBe(260);
            writeNavWidth(360.4);
            expect(readNavWidth()).toBe(360);
            for (const [stored, expected] of [["480", 440], ["150", 200], ["300", 300], ["abc", 260], ["-5", 260]] as const) {
                store.set("nbdev-panel:nav-width", stored);
                expect(readNavWidth()).toBe(expected);
            }
        } finally {
            Reflect.set(globalThis, "window", previous);
        }
    });
});
