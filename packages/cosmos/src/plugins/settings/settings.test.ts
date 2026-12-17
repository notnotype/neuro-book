import {afterEach, describe, expect, test} from "bun:test";
import {mkdtempSync, rmSync} from "node:fs";
import {join} from "node:path";

import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";

import {openFileSettingsStore} from "./backend/store";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = mkdtempSync(join(resolveAgentTempRoot(), "cosmos-settings-"));
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        const dir = createdDirs.pop()!;
        rmSync(dir, {recursive: true, force: true});
    }
});

describe("cosmos.settings", () => {
    test("使用 nb-file-lock 持久化读写设置、触发订阅并支持 CAS 冲突检测", async () => {
        const dir = createTempDir();
        const filePath = join(dir, "settings.json");
        const store = await openFileSettingsStore({filePath});

        const observed: string[][] = [];
        const unsubscribe = store.onDidChange((keys) => observed.push([...keys]));

        expect(store.get("appearance", "light")).toBe("light");
        expect(await store.set("appearance", "dark", {expect: {value: undefined}})).toEqual({ok: true});
        expect(store.get("appearance", "light")).toBe("dark");
        expect(observed).toEqual([["appearance"]]);

        // 错误的 expect 必须返回 conflict 且不覆盖值
        const conflict = await store.set("appearance", "light", {expect: {value: "light"}});
        expect(conflict.ok).toBe(false);
        if (!conflict.ok) expect(conflict.code).toBe("conflict");
        expect(store.get("appearance", "light")).toBe("dark");

        unsubscribe();

        // 重启重新打开读取到持久化值
        const reloaded = await openFileSettingsStore({filePath});
        expect(reloaded.get("appearance", "light")).toBe("dark");
    });
});
