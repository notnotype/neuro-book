/**
 * 市场索引的宽容读取（plugin-marketplace 输出 1、验收 2 与 4 的“私网地址被拒”）：坏的条目、版本项、封禁项只丢它自己，顶层坏了整份失败。
 * 用 acme 的取值：格式与应用无关。
 */

import {describe, expect, it} from "bun:test";

import {MARKET_REASON_MAX, marketVersionInfo, readMarketplace} from "./marketplace-format";
import {ACME} from "./testing/acme";

const BASE = "https://market.example/index/acme-marketplace.json";

function read(value: unknown, options: {readonly relaxRemote?: boolean} = {}) {
    return readMarketplace(ACME, value, {baseUrl: BASE, ...options});
}

/** 一个合格的版本项（索引里的写法：包说明去掉 `file`、加上 `url`）。 */
function version(id: string, number: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        version: number,
        engines: {acme: "^0.1.0"},
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        size: 10,
        sha256: "a".repeat(64),
        url: `packages/${id}-${number}.zip`,
        ...overrides,
    };
}

/** 一个合格的索引；`plugins` 缺省是一个插件。 */
function index(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        schema: ACME.marketSchema,
        name: "example-market",
        plugins: [{id: "example.notes", displayName: "Notes", versions: [version("example.notes", "1.0.0")]}],
        ...overrides,
    };
}

function plugin(id: string, versions: unknown[], overrides: Record<string, unknown> = {}) {
    return {id, versions, ...overrides};
}

/** 读成功的结果；失败时让用例报出原因。 */
function ok(value: unknown, options: {readonly relaxRemote?: boolean} = {}) {
    const result = read(value, options);
    if (!result.ok) throw new Error(`读取失败：${result.detail}`);
    return result;
}

describe("顶层", () => {
    it("合格的索引读成功：相对地址按索引地址解析，预留字段与不认识的字段被忽略", () => {
        const result = ok(index({
            displayName: "示例市场",
            owner: {name: "Someone", url: "https://someone.example"},
            signature: {by: "later"},
            future: 1,
            plugins: [plugin("example.notes", [version("example.notes", "1.0.0", {publishedAt: "2026-12-01", future: true})], {rating: 5, publisher: {name: "Someone", verified: true}})],
        }));
        expect(result.problems).toEqual([]);
        expect(result.index).toMatchObject({name: "example-market", displayName: "示例市场", owner: {name: "Someone", url: "https://someone.example"}});
        const [entry] = result.index.plugins;
        expect(entry).toMatchObject({id: "example.notes", publisher: {name: "Someone"}});
        expect(entry).not.toHaveProperty("rating");
        expect(entry!.publisher).not.toHaveProperty("verified");
        expect(entry!.versions[0]).toMatchObject({version: "1.0.0", url: "https://market.example/index/packages/example.notes-1.0.0.zip", publishedAt: "2026-12-01"});
        expect(result.index).not.toHaveProperty("signature");
        expect(result.index).not.toHaveProperty("future");
    });

    it("插件条目的 categories、keywords、firstIncludedAt 读得出来；版本项里写错的分类与标签不让它被跳过", () => {
        const result = read(index({plugins: [{id: "example.notes", keywords: ["fantasy"], categories: ["writing"], firstIncludedAt: "2026-12-01T00:00:00.000Z", versions: [version("example.notes", "1.0.0", {keywords: [1], categories: "x"})]}]}));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.index.plugins[0]).toMatchObject({keywords: ["fantasy"], categories: ["writing"], firstIncludedAt: "2026-12-01T00:00:00.000Z"});
        expect(result.index.plugins[0]!.versions).toHaveLength(1);
        expect(result.problems).toEqual([]);
    });

    it("版本项的贡献摘要：旧索引没有 botPresets 照读且读出来也没有这个键，写了的原样带出", () => {
        const base = {serverCode: true, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0};
        const result = ok(index({plugins: [plugin("example.notes", [version("example.notes", "1.0.0"), version("example.notes", "1.1.0", {contributes: {...base, botPresets: 2}})])]}));
        const [oldVersion, newVersion] = result.index.plugins[0]!.versions;
        expect(oldVersion!.contributes).not.toHaveProperty("botPresets");
        expect(newVersion!.contributes).toMatchObject({botPresets: 2});
    });

    it("模式标记不对、plugins 不是数组、不是对象：整份失败；同一格式的别的版本提示更新应用", () => {
        expect(read(index({schema: "other/v1"}))).toMatchObject({ok: false, kind: "invalid"});
        expect(read(index({plugins: {}}))).toMatchObject({ok: false, kind: "invalid"});
        expect(read(index({plugins: undefined}))).toMatchObject({ok: false, kind: "invalid"});
        expect(read([])).toMatchObject({ok: false, kind: "invalid"});
        expect(read("text")).toMatchObject({ok: false, kind: "invalid"});
        const future = read(index({schema: "acme.marketplace/v2"}));
        expect(future).toMatchObject({ok: false, kind: "unknown-schema"});
        expect(!future.ok && future.detail).toContain("需要更新 Acme");
    });

    it("name 不合规矩不让整份失败，只记一条问题", () => {
        const result = ok(index({name: "Bad Name"}));
        expect(result.index.name).toBe("Bad Name");
        expect(result.problems.join("\n")).toContain("name");
        expect(ok(index({name: undefined})).problems.join("\n")).toContain("没写");
    });
});

describe("插件条目", () => {
    it("坏条目被跳过并记进问题，好条目照收", () => {
        const result = ok(index({
            plugins: [
                "not an object",
                {id: "example.noversions"},
                plugin("Not-An-Id", [version("example.a", "1.0.0")]),
                plugin("example.empty", []),
                plugin("example.good", [version("example.good", "1.0.0")]),
            ],
        }));
        expect(result.index.plugins.map((entry) => entry.id)).toEqual(["example.good"]);
        expect(result.problems).toHaveLength(4);
    });

    it("内置命名空间的 id 丢弃：市场不能顶替内置插件", () => {
        const result = ok(index({plugins: [plugin("acme.agent", [version("acme.agent", "1.0.0")]), plugin("example.ok", [version("example.ok", "1.0.0")])]}));
        expect(result.index.plugins.map((entry) => entry.id)).toEqual(["example.ok"]);
        expect(result.problems.join("\n")).toContain("acme.agent");
    });

    it("同一个 id 出现两次时只收前一条", () => {
        const result = ok(index({plugins: [plugin("example.a", [version("example.a", "1.0.0")]), plugin("example.a", [version("example.a", "2.0.0")])]}));
        expect(result.index.plugins).toHaveLength(1);
        expect(result.index.plugins[0]!.versions[0]!.version).toBe("1.0.0");
    });

    it("repository、homepage 与发布者、所有者的网址不是 https 时当没写", () => {
        const result = ok(index({
            owner: {name: "O", url: "http://insecure.example"},
            plugins: [plugin("example.a", [version("example.a", "1.0.0")], {repository: "http://git.example/a", homepage: "javascript:alert(1)", publisher: {name: "P", url: "ftp://p.example"}}), plugin("example.b", [version("example.b", "1.0.0")], {repository: "https://git.example/b", homepage: "https://b.example"})],
        }));
        expect(result.index.owner).toEqual({name: "O"});
        const [a, b] = result.index.plugins;
        expect(a).not.toHaveProperty("repository");
        expect(a).not.toHaveProperty("homepage");
        expect(a!.publisher).toEqual({name: "P"});
        expect(b).toMatchObject({repository: "https://git.example/b", homepage: "https://b.example"});
    });
});

describe("版本项", () => {
    it("缺 sha256、缺 url、版本写法不对、兼容范围不对的版本被跳过，同条目里别的版本照收", () => {
        const result = ok(index({
            plugins: [plugin("example.a", [
                version("example.a", "1.0.0", {sha256: undefined}),
                version("example.a", "1.0.1", {url: undefined}),
                version("example.a", "v1.0.2"),
                version("example.a", "1.0.3", {engines: {acme: "not a range"}}),
                version("example.a", "1.0.4", {engines: {}}),
                version("example.a", "1.1.0"),
            ])],
        }));
        expect(result.index.plugins[0]!.versions.map((each) => each.version)).toEqual(["1.1.0"]);
        expect(result.problems).toHaveLength(5);
    });

    it("同一插件里版本重复、版本项的 id 与条目不同：跳过", () => {
        const result = ok(index({plugins: [plugin("example.a", [version("example.a", "1.0.0"), version("example.a", "1.0.0", {size: 20}), version("example.other", "1.0.0")])]}));
        expect(result.index.plugins[0]!.versions).toHaveLength(1);
        expect(result.index.plugins[0]!.versions[0]!.size).toBe(10);
        expect(result.problems.join("\n")).toContain("重复");
        expect(result.problems.join("\n")).toContain("example.other");
    });

    it("下载地址只收 https 且不指向私网（验收 4）：http、回环、私网、内网地址、带口令的地址都被拒，公网的绝对与相对地址收", () => {
        const urls = ["http://cdn.example/a.zip", "https://127.0.0.1/a.zip", "https://192.168.1.5/a.zip", "https://localhost/a.zip", "https://[::1]/a.zip", "https://user:pw@cdn.example/a.zip", "ftp://cdn.example/a.zip"];
        const result = ok(index({
            plugins: [
                ...urls.map((url, position) => plugin(`example.p${String(position)}`, [version(`example.p${String(position)}`, "1.0.0", {url})])),
                plugin("example.abs", [version("example.abs", "1.0.0", {url: "https://cdn.example/a.zip"})]),
                plugin("example.rel", [version("example.rel", "1.0.0", {url: "../other/a.zip"})]),
            ],
        }));
        expect(result.index.plugins.map((entry) => entry.id)).toEqual(["example.abs", "example.rel"]);
        expect(result.index.plugins[1]!.versions[0]!.url).toBe("https://market.example/other/a.zip");
        expect(result.problems.filter((problem) => problem.includes("下载地址被拒"))).toHaveLength(urls.length);
    });

    it("相对地址指到私网时同样被拒：解析之后再查", () => {
        const result = readMarketplace(ACME, index({plugins: [plugin("example.a", [version("example.a", "1.0.0", {url: "/a.zip"})])]}), {baseUrl: "https://10.0.0.1/index.json"});
        expect(result.ok && result.index.plugins).toEqual([]);
    });

    it("relaxRemote（测试放宽）下回环的 http 地址收", () => {
        const result = readMarketplace(ACME, index({plugins: [plugin("example.a", [version("example.a", "1.0.0", {url: "/a.zip"})])]}), {baseUrl: "http://127.0.0.1:9/index.json", relaxRemote: true});
        expect(result.ok && result.index.plugins[0]!.versions[0]!.url).toBe("http://127.0.0.1:9/a.zip");
    });

    it("版本项里写的 file 不被采用，还原成包说明时 file 由 id 与版本推出", () => {
        const result = ok(index({plugins: [plugin("example.a", [version("example.a", "1.0.0", {file: "../../evil.zip"})])]}));
        const info = marketVersionInfo(ACME, result.index.plugins[0]!.versions[0]!);
        expect(info).toMatchObject({schema: "acme.plugin-package/v1", file: "example.a-1.0.0.acme.zip", id: "example.a"});
        expect(info).not.toHaveProperty("url");
    });

    it("包说明的预留字段 extra 原样保留；版本项里的 schema 不是本平台的包说明格式时跳过", () => {
        const result = ok(index({plugins: [plugin("example.a", [version("example.a", "1.0.0", {extra: {signature: "later"}}), version("example.a", "1.1.0", {schema: "acme.plugin-package/v2"}), version("example.a", "1.2.0", {schema: "acme.plugin-package/v1"})])]}));
        expect(result.index.plugins[0]!.versions.map((each) => each.version)).toEqual(["1.0.0", "1.2.0"]);
        expect(result.index.plugins[0]!.versions[0]!.extra).toEqual({signature: "later"});
    });
});

describe("封禁项", () => {
    it("不合格的封禁项被跳过：versions 不是 semver 范围、缺字段；\"*\" 与预发布范围合格", () => {
        const result = ok(index({
            blocked: [
                {id: "example.a", versions: "*", reason: "bad", at: "2026-12-01"},
                {id: "example.b", versions: "not a range", reason: "bad", at: "2026-12-01"},
                {id: "example.c", versions: "<1.2.0", at: "2026-12-01"},
                "text",
                {id: "example.d", versions: ">=1.0.0-0 <2.0.0", reason: "pre", at: "2026-12-01"},
            ],
        }));
        expect(result.index.blocked.map((ban) => ban.id)).toEqual(["example.a", "example.d"]);
        expect(result.problems).toHaveLength(3);
    });

    it("reason 截到 500 个字符；缺 at 不让封禁失效", () => {
        const result = ok(index({blocked: [{id: "example.a", versions: "*", reason: "字".repeat(MARKET_REASON_MAX + 50)}]}));
        expect(result.index.blocked[0]!.reason).toBe("字".repeat(MARKET_REASON_MAX));
        expect(result.index.blocked[0]!.at).toBe("");
    });

    it("blocked 不是数组时当没有", () => {
        expect(ok(index({blocked: "everything"})).index.blocked).toEqual([]);
    });
});
