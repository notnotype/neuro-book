/**
 * 求最新兼容版本（select.ts，plugin-sources 输出 9）。
 */

import {describe, expect, it} from "bun:test";

import {noCompatibleDetail, pickVersion} from "./select";
import type {Candidate} from "./select";

/** 宿主：产品 0.13.0，兼容 0.12.1 起的插件；有宿主特性 `acme.views`。 */
const host = {productName: "Acme", productVersion: "0.13.0", pluginApiSince: "0.12.1", hostFeatures: new Set(["acme.views"])};

function candidate(version: string, engines = "^0.13.0"): Candidate<string> {
    return {version, engines, fetch: `plan-${version}`};
}

const versionsOf = (items: ReadonlyArray<Candidate<string>>): string[] => items.map((item) => item.version);

describe("pickVersion", () => {
    it("取兼容的最新稳定版；选择只看版本，不看候选的先后", () => {
        const picked = pickVersion([candidate("1.0.0"), candidate("1.2.0"), candidate("1.1.0")], {host, current: null});
        expect(picked.latest?.version).toBe("1.2.0");
        expect(picked.latest?.fetch).toBe("plan-1.2.0");
        expect(picked.newestIncompatible).toBeNull();
        expect(picked.hasUpdate).toBe(false);
    });

    it("去掉预发布；显式指定的版本不去", () => {
        const items = [candidate("1.0.0"), candidate("2.0.0-rc.1")];
        expect(pickVersion(items, {host, current: null}).latest?.version).toBe("1.0.0");
        expect(pickVersion([candidate("2.0.0-rc.1")], {host, current: null}).latest).toBeNull();
        expect(pickVersion([candidate("2.0.0-rc.1")], {host, current: null, explicit: true}).latest?.version).toBe("2.0.0-rc.1");
    });

    it("比 latest 新但不兼容的最新一个记作 newestIncompatible；比它旧的不算", () => {
        const picked = pickVersion([candidate("1.0.0"), candidate("1.5.0", "^0.14.0"), candidate("1.3.0", "^0.14.0"), candidate("0.9.0", "^0.1.0")], {host, current: null});
        expect(picked.latest?.version).toBe("1.0.0");
        expect(picked.newestIncompatible?.version).toBe("1.5.0");
        const older = pickVersion([candidate("1.0.0"), candidate("0.9.0", "^0.1.0")], {host, current: null});
        expect(older.newestIncompatible).toBeNull();
    });

    it("全部不兼容：latest 为空，newestIncompatible 是全部里最新的稳定版", () => {
        const picked = pickVersion([candidate("1.0.0", "^0.14.0"), candidate("2.0.0", "^0.15.0"), candidate("3.0.0-beta.1", "^0.15.0")], {host, current: null});
        expect(picked.latest).toBeNull();
        expect(picked.newestIncompatible?.version).toBe("2.0.0");
        expect(noCompatibleDetail(picked, host)).toBe("最新版本 2.0.0 要求 Acme ^0.15.0，当前是 0.13.0（兼容 0.12.1 起的插件）");
    });

    it("有更新当且仅当 latest 比目标版本新：更旧、相等、没装都不算", () => {
        const items = [candidate("1.2.0")];
        expect(pickVersion(items, {host, current: "1.1.0"}).hasUpdate).toBe(true);
        expect(pickVersion(items, {host, current: "1.2.0"}).hasUpdate).toBe(false);
        expect(pickVersion(items, {host, current: "1.3.0"}).hasUpdate).toBe(false);
        expect(pickVersion(items, {host, current: null}).hasUpdate).toBe(false);
        expect(pickVersion(items, {host, current: "1.2.0-rc.1"}).hasUpdate).toBe(true);
        expect(pickVersion([candidate("1.2.0+b")], {host, current: "1.2.0"}).hasUpdate).toBe(true);
    });

    it("exclude 排除的版本既不当最新，也不当最新不兼容", () => {
        const items = [candidate("1.0.0"), candidate("1.1.0"), candidate("1.2.0", "^0.14.0")];
        const picked = pickVersion(items, {host, current: null, exclude: (item) => item.version === "1.1.0" || item.version === "1.2.0"});
        expect(picked.latest?.version).toBe("1.0.0");
        expect(picked.newestIncompatible).toBeNull();
    });

    it("没有候选或只有预发布时说明写没有可安装的稳定版本；有兼容版本时没有说明", () => {
        expect(noCompatibleDetail(pickVersion([], {host, current: null}), host)).toContain("没有可安装的稳定版本");
        expect(noCompatibleDetail(pickVersion([candidate("1.0.0")], {host, current: null}), host)).toBeNull();
    });

    it("要宿主没有的宿主特性的版本不兼容，说明写缺什么；没写 hostFeatures 的旧候选照常兼容", () => {
        const items = [candidate("1.0.0"), {...candidate("1.1.0"), hostFeatures: ["acme.views"]}, {...candidate("1.2.0"), hostFeatures: ["acme.views", "acme.stages"]}];
        const picked = pickVersion(items, {host, current: null});
        expect(picked.latest?.version).toBe("1.1.0");
        expect(picked.newestIncompatible?.version).toBe("1.2.0");
        expect(noCompatibleDetail(pickVersion([items[2]!], {host, current: null}), host)).toBe("最新版本 1.2.0 需要 acme.stages，当前 Acme 没有");
        // 版本范围与宿主特性都对不上时两句都写。
        expect(noCompatibleDetail(pickVersion([{...candidate("2.0.0", "^0.14.0"), hostFeatures: ["acme.stages"]}], {host, current: null}), host)).toBe("最新版本 2.0.0 要求 Acme ^0.14.0，当前是 0.13.0（兼容 0.12.1 起的插件）；需要 acme.stages，当前 Acme 没有");
    });

    it("相同版本的重复候选取靠前的", () => {
        const first = {...candidate("1.0.0"), fetch: "first"};
        const second = {...candidate("1.0.0"), fetch: "second"};
        expect(pickVersion([first, second], {host, current: null}).latest?.fetch).toBe("first");
        expect(versionsOf([first, second])).toEqual(["1.0.0", "1.0.0"]);
    });
});
