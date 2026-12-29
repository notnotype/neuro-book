import {describe, expect, test} from "bun:test";
import {readNavWidth, readSidebarMode, writeNavWidth, writeSidebarMode} from "../src/web/host/prefs.js";

/** 用例期间把 `window.localStorage` 换成内存里的一份。 */
function withStore(run: (store: Map<string, string>) => void): void {
    const store = new Map<string, string>();
    const previous = Reflect.get(globalThis, "window");
    Reflect.set(globalThis, "window", {localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
    }});
    try {
        run(store);
    } finally {
        Reflect.set(globalThis, "window", previous);
    }
}

describe("左侧导航浮岛宽度偏好", () => {
    test("偏好存取：没存过或存坏了按 280，旧外壳存下的超范围值夹回", () => withStore((store) => {
        expect(readNavWidth()).toBe(280);
        writeNavWidth(360.4);
        expect(readNavWidth()).toBe(360);
        for (const [stored, expected] of [["480", 440], ["150", 200], ["300", 300], ["abc", 280], ["-5", 280]] as const) {
            store.set("nbdev-panel:nav-width", stored);
            expect(readNavWidth()).toBe(expected);
        }
    }));
});

describe("侧栏展开与收起", () => {
    test("旧版存下的浮层速览按展开读；两态能存能读", () => withStore((store) => {
        store.set("nbdev-panel:sidebar-mode", "overlay");
        expect(readSidebarMode()).toBe("docked");
        writeSidebarMode("collapsed");
        expect(readSidebarMode()).toBe("collapsed");
        writeSidebarMode("docked");
        expect(readSidebarMode()).toBe("docked");
    }));
});
