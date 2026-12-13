import {describe, expect, it} from "bun:test";

import type {QueuedSource, QueuedVersion} from "@notnotype/nb-site-market-contract/constants";

import {defaultSelection, groupQueue} from "../src/admin/queue-groups";

const common = (id: string) => ({pluginId: id, publisher: id.split(".")[0]!, repository: "o/r", repositoryOwner: "o", ownerMismatch: id.startsWith("acme"), author: {userId: 1, username: "chen"}});
const version = (id: string, v: string, reasons: Array<"first" | "source" | "secret" | "restore">): QueuedVersion => ({
    ...common(id),
    version: {version: v, tag: `v${v}`, state: "pending", failure: null, pendingReasons: reasons, findings: [], checkedSource: null, sha256: null, size: null, decisionReason: null, withdrawnReason: null, includedAt: null, hostedProblem: null},
});
const source = (id: string): QueuedSource => ({...common(id), current: {repoId: 1, path: "o/r"}, proposed: {repoId: 2, path: "o/r2", requested: true}});

describe("待批准队列分组", () => {
    it("按插件 id 分组，版本与来源进同一组，组按首次出现排", () => {
        const groups = groupQueue({versions: [version("acme.a", "1.0.0", ["first"]), version("zed.b", "1.0.0", ["first"]), version("acme.a", "1.1.0", ["source"])], sources: [source("acme.a"), source("new.c")]});
        expect(groups.map((group) => group.pluginId)).toEqual(["acme.a", "zed.b", "new.c"]);
        expect(groups[0]!.versions.map((item) => item.version.version)).toEqual(["1.0.0", "1.1.0"]);
        expect(groups[0]!.source?.proposed.path).toBe("o/r2");
        expect(groups[0]!.ownerMismatch).toBe(true);
        expect(groups[2]!.versions).toEqual([]);
    });

    it("默认勾选不需要先批来源的版本", () => {
        const [group] = groupQueue({versions: [version("acme.a", "1.0.0", ["first"]), version("acme.a", "1.1.0", ["first", "source"])], sources: [source("acme.a")]});
        expect(defaultSelection(group!)).toEqual(["1.0.0"]);
    });
});
