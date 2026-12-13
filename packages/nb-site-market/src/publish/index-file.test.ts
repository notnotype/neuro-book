import {describe, expect, it} from "bun:test";

import {readMarketplace} from "@notnotype/nb-plugin-format/marketplace";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";

import {versionInfo} from "../testing/db";
import {buildIndex, type IndexedBan, type IndexedPlugin} from "./index-file";

const plugin = (id: string, firstIncludedAt: number, versions: readonly string[], padding = 0): IndexedPlugin => ({
    id,
    publisher: id.split(".")[0]!,
    repositoryPath: "pinned/repo",
    firstIncludedAt,
    versions: versions.map((version) => ({
        version,
        info: versionInfo(id, version, padding === 0 ? undefined : {padding: "x".repeat(padding)}),
        url: `https://example.test/${id}-${version}.nbook.zip`,
        publishedAt: 0,
    })),
});

const ban: IndexedBan = {rowId: 1, id: "zed.gone", versions: "*", reason: "malware", at: 5};

function read(bytes: Uint8Array) {
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as {pluginsOmitted?: number; plugins: {id: string; olderVersionsOmitted?: boolean}[]};
    const parsed = readMarketplace(NEUROBOOK_DISTRIBUTION, raw, {baseUrl: "https://example.test/nbook-marketplace.json"});
    if (!parsed.ok) throw new Error(parsed.detail);
    expect(parsed.problems).toEqual([]);
    return {raw, index: parsed.index};
}

describe("索引的字节（site.market 输出 12）", () => {
    it("客户端读得全，版本从高到低，与输入顺序无关", () => {
        const plugins = [plugin("b.two", 2, ["1.0.0"]), plugin("a.one", 1, ["1.2.0", "1.10.0", "0.9.0"])];
        const built = buildIndex({plugins, bans: [ban]});
        const {index} = read(built.bytes);
        expect(index.name).toBe("official");
        expect(index.plugins.map((item) => [item.id, item.versions.map((version) => version.version)])).toEqual([
            ["a.one", ["1.10.0", "1.2.0", "0.9.0"]],
            ["b.two", ["1.0.0"]],
        ]);
        expect(index.plugins[0]!.displayName).toBe("a.one 1.10.0");
        expect(index.blocked).toEqual([{id: "zed.gone", versions: "*", reason: "malware", at: "1970-01-01T00:00:00.005Z"}]);
        expect(buildIndex({plugins: [...plugins].reverse(), bans: [ban]}).bytes).toEqual(built.bytes);
        expect(built.trimmed).toBeNull();
    });

    it("放不下时先按每个插件的预算裁老版本，封禁不裁", () => {
        const versions = Array.from({length: 30}, (_, position) => `1.0.${String(position)}`);
        const input = {plugins: [plugin("a.one", 1, versions, 3000), plugin("b.two", 2, ["1.0.0"])], bans: [ban]};
        const built = buildIndex(input, 60_000);
        const {raw, index} = read(built.bytes);
        expect(built.bytes.length).toBeLessThanOrEqual(60_000);
        expect(built.trimmed).toEqual({budgetBytes: 32 * 1024, omittedPlugins: 0});
        expect(raw.plugins.map((item) => item.olderVersionsOmitted === true)).toEqual([true, false]);
        expect(index.plugins[0]!.versions[0]!.version).toBe("1.0.29");
        expect(index.blocked).toHaveLength(1);
    });

    it("每个插件预算收到 8 KiB 仍放不下时，先只留最高的一个版本，不急着略去插件", () => {
        const versions = Array.from({length: 4}, (_, position) => `1.0.${String(position)}`);
        const input = {plugins: [plugin("a.one", 1, versions, 1500), plugin("b.two", 2, versions, 1500), plugin("c.three", 3, versions, 1500)], bans: [ban]};
        const built = buildIndex(input, 8000);
        const {raw, index} = read(built.bytes);
        expect(built.bytes.length).toBeLessThanOrEqual(8000);
        expect(raw.pluginsOmitted).toBeUndefined();
        expect(index.plugins.map((item) => item.versions.map((version) => version.version))).toEqual([["1.0.3"], ["1.0.3"], ["1.0.3"]]);
        expect(built.trimmed).toEqual({budgetBytes: 0, omittedPlugins: 0});
    });

    it("只剩一个版本仍放不下时，按首次收录从新到旧略去整个插件并写明个数", () => {
        const input = {plugins: [plugin("a.old", 1, ["1.0.0"], 3000), plugin("b.new", 3, ["1.0.0"], 3000), plugin("c.mid", 2, ["1.0.0"], 3000)], bans: [ban]};
        const built = buildIndex(input, 8000);
        const {raw, index} = read(built.bytes);
        expect(built.bytes.length).toBeLessThanOrEqual(8000);
        expect(index.plugins.map((item) => item.id)).toEqual(["a.old", "c.mid"]);
        expect(raw.pluginsOmitted).toBe(1);
        expect(built.trimmed).toEqual({budgetBytes: 0, omittedPlugins: 1});
        expect([...built.downloads.keys()]).toEqual(["https://example.test/a.old-1.0.0.nbook.zip", "https://example.test/c.mid-1.0.0.nbook.zip"]);
        expect(index.blocked).toHaveLength(1);
    });
});

describe("索引的插件条目（site.market 输出 12、31、32）", () => {
    const withInfo = (base: IndexedPlugin, extra: Record<string, unknown>, repositoryPath: string | null = base.repositoryPath): IndexedPlugin => ({
        ...base,
        repositoryPath,
        versions: base.versions.map((version) => ({...version, info: {...version.info, ...extra}})),
    });

    it("repository 是钉住的来源，版本项里保留作者自填的值；首次收录是 ISO 时刻", () => {
        const entry = withInfo(plugin("a.one", 86_400_000, ["1.0.0"]), {repository: "https://example.test/author-claimed"});
        const {raw} = read(buildIndex({plugins: [entry], bans: []}).bytes);
        const plugin0 = raw.plugins[0] as unknown as {repository: string; firstIncludedAt: string; versions: {repository: string}[]};
        expect(plugin0.repository).toBe("https://github.com/pinned/repo");
        expect(plugin0.versions[0]!.repository).toBe("https://example.test/author-claimed");
        expect(plugin0.firstIncludedAt).toBe("1970-01-02T00:00:00.000Z");
    });

    it("还没读到过仓库时不写 repository", () => {
        const entry = withInfo(plugin("a.one", 1, ["1.0.0"]), {}, null);
        const {raw} = read(buildIndex({plugins: [entry], bans: []}).bytes);
        expect("repository" in raw.plugins[0]!).toBe(false);
    });

    it("分类与标签写在插件条目上，不写在版本项上；表里没有的分类被筛掉", () => {
        const entry = withInfo(plugin("a.one", 1, ["1.0.0"]), {categories: ["writing", "removed-from-table"], keywords: ["alpha", "beta"]});
        const {raw, index} = read(buildIndex({plugins: [entry], bans: []}).bytes);
        const plugin0 = raw.plugins[0] as unknown as {categories: string[]; keywords: string[]; versions: Record<string, unknown>[]};
        expect(plugin0.categories).toEqual(["writing"]);
        expect(plugin0.keywords).toEqual(["alpha", "beta"]);
        expect("categories" in plugin0.versions[0]!).toBe(false);
        expect("keywords" in plugin0.versions[0]!).toBe(false);
        expect(index.plugins[0]!.categories).toEqual(["writing"]);
    });
});
