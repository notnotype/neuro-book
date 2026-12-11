/**
 * `releases.atom` 的读法（github.ts）。录制样本锁住格式：GitHub 没有承诺它（`fixtures/README.md`）。选版本与取包说明的整条链路
 * 在应用的 `plugin-platform/backend/sources/github.test.ts`。
 */

import {readFileSync} from "node:fs";
import {join} from "node:path";

import {describe, expect, it} from "bun:test";

import {parseAtomReleases} from "./github";

const SAMPLE = readFileSync(join(import.meta.dir, "fixtures/vuejs-core-releases.atom"), "utf8");
const entry = (tag: string, id?: string): string => `<entry>${id === undefined ? "" : `<id>${id}</id>`}<link rel="alternate" href="https://github.com/o/r/releases/tag/${tag}"/></entry>`;

describe("parseAtomReleases", () => {
    it("真实样本：按订阅的先后读出 10 个 Release 与仓库编号，不读订阅自己的链接", () => {
        const releases = parseAtomReleases(SAMPLE)!;
        expect(releases.map((release) => release.tag)).toEqual(["v3.6.0-rc.18", "v3.5.47", "v3.6.0-rc.17", "v3.6.0-rc.16", "v3.5.46", "v3.6.0-rc.15", "v3.5.45", "v3.6.0-rc.14", "v3.6.0-rc.13", "v3.6.0-rc.12"]);
        expect(new Set(releases.map((release) => release.repositoryId))).toEqual(new Set([137078487]));
    });

    it("标签带转义时解开；条目没有 id 或 id 的写法认不出时仓库编号为 null，标签照读", () => {
        expect(parseAtomReleases(`<feed>${entry("feature%2Fx")}</feed>`)).toEqual([{tag: "feature/x", repositoryId: null}]);
        expect(parseAtomReleases(`<feed>${entry("v1", "tag:github.com,2008:Repository/abc/v1")}${entry("v2", "urn:uuid:1")}</feed>`)).toEqual([
            {tag: "v1", repositoryId: null},
            {tag: "v2", repositoryId: null},
        ]);
    });

    it("没有条目是空表；不是 Atom 订阅为 null", () => {
        expect(parseAtomReleases(`<feed xmlns="http://www.w3.org/2005/Atom"><title>empty</title></feed>`)).toEqual([]);
        expect(parseAtomReleases("<html><body>rate limited</body></html>")).toBeNull();
        expect(parseAtomReleases("")).toBeNull();
    });

    it("最多 10 个", () => {
        expect(parseAtomReleases(`<feed>${Array.from({length: 15}, (_, index) => entry(`v${String(index)}`)).join("")}</feed>`)).toHaveLength(10);
    });
});
