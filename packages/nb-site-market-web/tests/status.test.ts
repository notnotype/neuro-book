import {describe, expect, it} from "bun:test";

import {pluginStatusKind} from "../src/console/status";

const base = {checking: false, delisted: false, sourcePending: null, verified: true};

describe("插件状态行的状态", () => {
    it("按检查中、已下架、来源待批准、未验证、已验证的优先级取一个", () => {
        expect(pluginStatusKind({...base, checking: true, delisted: true})).toBe("checking");
        expect(pluginStatusKind({...base, delisted: true, sourcePending: {repoId: 1, path: "a/b", requested: true}})).toBe("delisted");
        expect(pluginStatusKind({...base, sourcePending: {repoId: 1, path: "a/b", requested: false}})).toBe("sourcePending");
        expect(pluginStatusKind({...base, verified: false})).toBe("unverified");
        expect(pluginStatusKind(base)).toBe("verified");
    });
});
