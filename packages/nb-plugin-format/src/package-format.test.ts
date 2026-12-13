/**
 * 插件包的格式（plugin-sources 场景 1 的一部分）：包说明的读取规则与路径、上限检查。打包、解包与安装的整条链路在
 * 应用的 `plugin-sdk/plugin-package.test.ts`。这里用 acme 的取值：格式与应用无关。
 */

import {describe, expect, it} from "bun:test";

import {checkPackageRange, packageFileName, parsePackageInfo, summarizeContributions} from "./package-format";
import {UPLOAD_LIMITS} from "./plugin-upload";
import {ACME} from "./testing/acme";

const SHA = "a".repeat(64);

function info(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        schema: "acme.plugin-package/v1",
        id: "acme.notes",
        version: "1.2.0",
        engines: {acme: "^0.1.0"},
        contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0},
        file: "acme.notes-1.2.0.acme.zip",
        size: 10,
        sha256: SHA,
        ...overrides,
    };
}

function problemsOf(value: unknown): ReadonlyArray<string> {
    const result = parsePackageInfo(ACME, value);
    return result.ok ? [] : result.problems;
}

describe("包说明", () => {
    it("合格的说明读得出来，不认识的字段忽略、extra 原样保留", () => {
        const result = parsePackageInfo(ACME, info({future: 1, extra: {signature: {by: "someone"}}, repository: "https://github.com/acme/notes"}));
        expect(result).toMatchObject({ok: true, info: {id: "acme.notes", sha256: SHA, extra: {signature: {by: "someone"}}}});
        expect(packageFileName(ACME, "acme.notes", "1.2.0")).toBe("acme.notes-1.2.0.acme.zip");
    });

    it("分类与标签：写错的不让包说明不合格，读出来是规范后的样子，没有或全不合格时没有这两个键", () => {
        const read = parsePackageInfo(ACME, info({categories: ["writing", "nope"], keywords: ["Fantasy", "a b"]}));
        expect(read).toMatchObject({ok: true, info: {categories: ["writing"], keywords: ["fantasy"]}});
        for (const overrides of [{categories: [1], keywords: "x"}, {categories: ["nope"], keywords: ["a b"]}, {}]) {
            const result = parsePackageInfo(ACME, info(overrides));
            expect(result.ok).toBe(true);
            expect(result.ok && ("categories" in result.info || "keywords" in result.info)).toBe(false);
        }
    });

    it("需要的宿主特性原样读出；不是字符串数组或超过上限时拒绝；没写时没有这一项", () => {
        expect(parsePackageInfo(ACME, info({hostFeatures: ["acme.views", "acme.themes/glass"]}))).toMatchObject({ok: true, info: {hostFeatures: ["acme.views", "acme.themes/glass"]}});
        const plain = parsePackageInfo(ACME, info());
        expect(plain.ok).toBe(true);
        expect(plain.ok && "hostFeatures" in plain.info).toBe(false);
        for (const hostFeatures of ["acme.views", [""], [1], Array.from({length: 65}, (_, index) => `acme.f${String(index)}`)]) {
            expect(problemsOf(info({hostFeatures})).length).toBeGreaterThan(0);
        }
    });

    it("模式标记、sha256 的写法、大小、文件名、引擎键与版本写法不对都拒绝", () => {
        expect(problemsOf(info({schema: "acme.plugin-package/v2"}))).not.toEqual([]);
        expect(problemsOf(info({sha256: "A".repeat(64)}))).not.toEqual([]);
        expect(problemsOf(info({sha256: "a".repeat(63)}))).not.toEqual([]);
        expect(problemsOf(info({size: 0}))).not.toEqual([]);
        expect(problemsOf(info({file: "../acme.notes-1.2.0.acme.zip"}))).toEqual([expect.stringContaining("file：")]);
        expect(problemsOf(info({file: "other.acme.zip"}))).toEqual([expect.stringContaining("file：")]);
        expect(problemsOf(info({engines: {other: "^1.0.0"}}))).toEqual([expect.stringContaining("engines.acme")]);
        expect(problemsOf(info({engines: {acme: "not a range"}}))).toEqual([expect.stringContaining("版本范围")]);
        expect(problemsOf(info({version: "v1.2.0", file: "acme.notes-v1.2.0.acme.zip"}))).toEqual([expect.stringContaining("version：")]);
        expect(problemsOf(info({id: "notes"}))).not.toEqual([]);
        expect(problemsOf("not an object")).not.toEqual([]);
    });
});

describe("贡献摘要", () => {
    it("顶层与入口下的贡献都按贡献点计数，服务端与项目位置都算服务端代码", () => {
        const manifest = {
            contributes: [{capability: "workbench.views", id: "a", declaration: {}}, {capability: "agent.tools", id: "t0", declaration: {}}],
            entries: [
                {location: "project", contributes: [{capability: "agent.tools", id: "t1", declaration: {}}, {capability: "agent.profiles", id: "p", declaration: {}}]},
                {location: "browser", contributes: [{capability: "agent.skills", id: "s", declaration: {}}, {capability: "other.point", id: "o", declaration: {}}]},
            ],
        };
        expect(summarizeContributions(manifest as never)).toEqual({serverCode: true, browserCode: true, agentTools: 2, views: 1, skills: 1, profiles: 1});
        expect(summarizeContributions({contributes: [], entries: [{location: "browser", contributes: []}]} as never)).toEqual({serverCode: false, browserCode: true, agentTools: 0, views: 0, skills: 0, profiles: 0});
    });

    it("bot 预设有才写 botPresets：顶层与入口下的都算；没有预设的插件的摘要没有这个键（包说明逐字节不变）", () => {
        const manifest = {
            contributes: [{capability: "bots.presets", id: "a", declaration: {}}],
            entries: [{location: "project", contributes: [{capability: "bots.presets", id: "b", declaration: {}}]}],
        };
        expect(summarizeContributions(manifest as never)).toEqual({serverCode: true, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0, botPresets: 2});
        const none = summarizeContributions({contributes: [], entries: [{location: "project", contributes: []}]} as never);
        expect(Object.keys(none)).not.toContain("botPresets");
        expect(JSON.stringify(none)).toBe('{"serverCode":true,"browserCode":false,"agentTools":0,"views":0,"skills":0,"profiles":0}');
    });

    it("包说明读 botPresets：旧形状（没有这个键）与带多余键的都能读，写了就按非负整数检查", () => {
        expect(problemsOf(info())).toEqual([]);
        expect(problemsOf(info({contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0, botPresets: 1}}))).toEqual([]);
        expect(problemsOf(info({contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0, futureKind: 3}}))).toEqual([]);
        expect(problemsOf(info({contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0, botPresets: -1}}))).toEqual([expect.stringContaining("botPresets")]);
        expect(problemsOf(info({contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0, botPresets: "1"}}))).toEqual([expect.stringContaining("botPresets")]);
    });
});

describe("路径与上限检查", () => {
    const small = {maxFiles: 3, maxTotalBytes: 1000, maxFileBytes: 100};

    it("合格的名单交回写盘用的 NFC 路径，与输入同序", () => {
        const decomposed = "é.txt";
        expect(checkPackageRange([{path: "package.json", size: 10}, {path: decomposed, size: 1}])).toEqual({ok: true, written: ["package.json", "é.txt"]});
    });

    it("路径不合规：越出目录、Windows 保留名、撞名、文件与目录同名、非法字符", () => {
        for (const path of ["../x", "/abs", "a//b", "con.txt", "a/NUL", "bad:name", "trailing.", "a\\b"]) {
            expect(checkPackageRange([{path, size: 1}])).toMatchObject({ok: false, code: "path-invalid"});
        }
        expect(checkPackageRange([{path: "A.txt", size: 1}, {path: "a.txt", size: 1}])).toMatchObject({ok: false, code: "path-invalid"});
        expect(checkPackageRange([{path: "dir", size: 1}, {path: "dir/file", size: 1}])).toMatchObject({ok: false, code: "path-invalid"});
    });

    it("超过文件数、单个文件或总量的上限都拒绝，恰好等于上限的收下", () => {
        expect(checkPackageRange([1, 2, 3, 4].map((n) => ({path: `f${String(n)}`, size: 1})), small)).toMatchObject({ok: false, code: "too-large"});
        expect(checkPackageRange([{path: "big", size: 101}], small)).toMatchObject({ok: false, code: "too-large"});
        expect(checkPackageRange([{path: "a", size: 100}, {path: "b", size: 100}, {path: "c", size: 100}], small)).toMatchObject({ok: true});
        expect(checkPackageRange([{path: "a", size: 100}, {path: "b", size: 100}, {path: "c", size: 100}], {...small, maxTotalBytes: 300})).toMatchObject({ok: false, code: "too-large"});
        expect(checkPackageRange([{path: "a", size: UPLOAD_LIMITS.maxFileBytes + 1}])).toMatchObject({ok: false, code: "too-large"});
    });
});
