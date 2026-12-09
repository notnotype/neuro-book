import {describe, expect, it} from "bun:test";

import type {DeadlineClock} from "./deadline";
import {createManifestOnlyUpdater, parseBaseUrl, parseUpdateManifest, updateManifestUrl} from "./portable-update";
import {UpdateController} from "./update";
import type {CurrentHint} from "./update";

const BASE = "https://github.com/notnotype/neuro-book/releases/latest/download";

describe("便携版的更新清单地址", () => {
    it("按更新器的命名规则：<通道>-<系统>-<架构>-update.json；更新源末尾的斜杠不影响", () => {
        expect(updateManifestUrl({baseUrl: BASE, channel: "stable"}, "win32", "x64")).toBe(`${BASE}/stable-win-x64-update.json`);
        expect(updateManifestUrl({baseUrl: `${BASE}//`, channel: "stable"}, "darwin", "arm64")).toBe(`${BASE}/stable-macos-arm64-update.json`);
    });

    it("更新源或通道为空、通道带路径字符、平台不认识：没有地址", () => {
        expect(updateManifestUrl({baseUrl: "", channel: "stable"}, "win32", "x64")).toBeNull();
        expect(updateManifestUrl({baseUrl: BASE, channel: ""}, "win32", "x64")).toBeNull();
        expect(updateManifestUrl({baseUrl: BASE, channel: "../x"}, "win32", "x64")).toBeNull();
        expect(updateManifestUrl({baseUrl: BASE, channel: "stable"}, "freebsd", "x64")).toBeNull();
        expect(updateManifestUrl({baseUrl: BASE, channel: "stable"}, "win32", "ia32")).toBeNull();
    });

    it("version.json 里的 baseUrl：取 http(s) 地址，其余为空串", () => {
        expect(parseBaseUrl(JSON.stringify({baseUrl: BASE}))).toBe(BASE);
        for (const text of ["", "not json", "[]", JSON.stringify({}), JSON.stringify({baseUrl: 1}), JSON.stringify({baseUrl: "not a url"}), JSON.stringify({baseUrl: "file:///etc"})]) {
            expect(parseBaseUrl(text)).toBe("");
        }
    });
});

describe("读更新清单", () => {
    it("取版本与哈希，其余字段忽略", () => {
        expect(parseUpdateManifest(JSON.stringify({schemaVersion: 1, version: "0.15.0", hash: "abc123", channel: "stable"}))).toEqual({ok: true, version: "0.15.0", hash: "abc123"});
    });

    it("不是 JSON、不是对象、缺版本或哈希：失败并说明", () => {
        for (const text of ["", "<html>", "[]", "null", JSON.stringify({hash: "a"}), JSON.stringify({version: "1.0.0"}), JSON.stringify({version: 1, hash: "a"})]) {
            expect(parseUpdateManifest(text).ok).toBe(false);
        }
    });
});

describe("只会检查的更新器：交给 notify-only 的更新控制器（desktop-update 输出 10 的便携部分）", () => {
    /** 手动时钟与记录：控制器 `start()` 后检查一次，`settle` 让异步步骤走完。 */
    const run = async (read: (url: string) => Promise<string>, local = "0.14.0") => {
        const timers: Array<() => void> = [];
        const clock: DeadlineClock = {now: () => 0, schedule: (callback) => (timers.push(callback), () => undefined)};
        const hints: Array<CurrentHint | null> = [];
        const reports: string[] = [];
        const urls: string[] = [];
        const updater = createManifestOnlyUpdater({
            local: {version: local, hash: "local-hash"},
            manifestUrl: `${BASE}/stable-win-x64-update.json`,
            readManifest: (url) => (urls.push(url), read(url)),
        });
        const controller = new UpdateController({
            mode: {kind: "notify-only", envRoot: false},
            updater,
            clock,
            onHint: (current) => void hints.push(current),
            openDownloadPage: () => undefined,
            report: (event, detail) => void reports.push(typeof detail === "string" ? `${event} ${detail}` : event),
        });
        controller.start();
        for (let index = 0; index < 20; index += 1) await Promise.resolve();
        return {updater, controller, hints, reports, urls};
    };

    it("清单里的版本高于本地：提示“可以下载”（notify-only），取的是清单地址", async () => {
        const h = await run(() => Promise.resolve(JSON.stringify({version: "0.15.0", hash: "remote-hash"})));
        expect(h.urls).toEqual([`${BASE}/stable-win-x64-update.json`]);
        expect(h.controller.current?.hint).toEqual({kind: "notify-only", version: "0.15.0"});
    });

    it("清单里的版本等于或低于本地：不提示，记下检查结论", async () => {
        for (const remote of ["0.14.0", "0.13.9"]) {
            const h = await run(() => Promise.resolve(JSON.stringify({version: remote, hash: "remote-hash"})));
            expect(h.controller.current).toBeNull();
            expect(h.reports.some((report) => report.startsWith("desktop.update.checked"))).toBe(true);
        }
    });

    it("取清单失败（网络、非 200、不是清单、版本不是稳定版本号）：只记日志，不提示", async () => {
        const failures: Array<(url: string) => Promise<string>> = [
            () => Promise.reject(new Error("HTTP 404")),
            () => Promise.resolve("<html>not found</html>"),
            () => Promise.resolve(JSON.stringify({version: "0.15.0-beta.1", hash: "h"})),
            () => Promise.resolve(JSON.stringify({version: "", hash: "h"})),
        ];
        for (const read of failures) {
            const h = await run(read);
            expect(h.controller.current).toBeNull();
            expect(h.hints.every((hint) => hint === null)).toBe(true);
            expect(h.reports).toContain("desktop.update.check-failed");
        }
    });

    it("下载与换上不可用：交回失败，不抛错", async () => {
        const h = await run(() => Promise.resolve(JSON.stringify({version: "0.15.0", hash: "h"})));
        expect(await h.updater.download({version: "0.15.0", hash: "h"})).toMatchObject({ok: false});
        expect(await h.updater.apply()).toMatchObject({failed: expect.any(String)});
        expect(await h.updater.results()).toEqual([]);
        expect(await h.updater.helperRunning()).toBe(false);
    });
});
