import {describe, expect, it} from "bun:test";
import {collectLabFixtureEntries, collectLabFixtures, defineDraftFixture, defineLabFixture, draftGroupPathFromModule} from "./define";
import {defineSubjectFixture} from "./subject-fixture";

const load = async () => ({});

describe("场景登记的形状", () => {
    // 文案前缀 `nb-lab:` 同时是产物门禁的标记（define.ts 的 checkLabFixture）。
    it("缺 load 或 scenes 的登记直接报错，错误以 nb-lab: 开头并带组件名", () => {
        expect(() => defineLabFixture({component: "Probe", scenes: []} as never)).toThrow(/^nb-lab: defineLabFixture .*Probe/u);
        expect(() => defineLabFixture({component: "Probe", load} as never)).toThrow(/^nb-lab: /u);
        expect(defineLabFixture({component: "Probe", scenes: [], load} as never).component).toBe("Probe");
    });

    it("透传夹具的登记同样核对：没有组件名时报错", () => {
        const subject = async () => ({default: {}});
        expect(() => defineSubjectFixture({component: "", scenes: [], subject} as never)).toThrow(/^nb-lab: defineSubjectFixture /u);
        expect(typeof defineSubjectFixture({component: "Probe", scenes: [], subject} as never).load).toBe("function");
    });

    it("defineDraftFixture 省去包装组件与分层输入，保留形状校验与元数据", () => {
        expect(() => defineDraftFixture({component: "", load} as never)).toThrow(/^nb-lab: defineDraftFixture /u);
        expect(() => defineDraftFixture({component: "DraftProbe", load: null as never})).toThrow(/^nb-lab: defineDraftFixture .*DraftProbe/u);
        expect(() => defineDraftFixture({component: "DraftProbe", scenes: [{id: "", label: "坏场景"}], load})).toThrow(/^nb-lab: defineDraftFixture.*DraftProbe/u);
        expect(() => defineDraftFixture({
            component: "DraftProbe",
            scenes: [{id: "dup", label: "甲"}, {id: "dup", label: "乙"}],
            load,
        })).toThrow(/^nb-lab: defineDraftFixture.*重复：dup/u);

        const minimal = defineDraftFixture({component: "MinimalDraft", load});
        expect(minimal.component).toBe("MinimalDraft");
        expect(minimal.scenes).toEqual([{id: "default", label: "默认"}]);
        expect(minimal.noInput).toContain("defineDraftFixture");
        expect(minimal.draft).toEqual({});

        const full = defineDraftFixture({
            component: "FullDraft",
            title: "模型挑拣 · 方案 A",
            displayMode: "fill",
            scenes: [
                {id: "default", label: "默认态"},
                {id: "empty", label: "空态", props: {empty: true}},
            ],
            load,
        });
        expect(full.scenes).toEqual([{id: "default", label: "默认态"}, {id: "empty", label: "空态"}]);
        expect(full.draft).toEqual({title: "模型挑拣 · 方案 A", displayMode: "fill"});
    });

    it("收集时模块没导出 fixtures 数组、或里面有坏登记，报出是哪个文件；二级盲评目录自动解析分组路径", () => {
        const good = {component: "Probe", scenes: [{id: "a", label: "甲"}], load};
        expect(collectLabFixtures({"../../../a/web/lab/fixtures.ts": {fixtures: [good]}, "../../../b/web/lab/fixtures.ts": {fixtures: []}}).map((fixture) => fixture.component)).toEqual(["Probe"]);
        expect(() => collectLabFixtures({"../../../a/web/lab/fixtures.ts": {fixture: [good]}})).toThrow(/^nb-lab: \.\.\/\.\.\/\.\.\/a\/web\/lab\/fixtures\.ts 要导出 fixtures 数组/u);
        expect(() => collectLabFixtures({"../../../b/web/lab/fixtures.ts": {fixtures: [good, {component: "Broken"}]}})).toThrow(/b\/web\/lab\/fixtures\.ts.*Broken/u);

        const armA = defineDraftFixture({component: "ArmADraft", load});
        const armB = defineDraftFixture({component: "ArmBDraft", load});
        const entries = collectLabFixtureEntries({
            "./w00076-t14/r1-b/fixtures.ts": {fixtures: [armB]},
            "./w00076-t14/r1-a/fixtures.ts": {fixtures: [armA]},
        });
        expect(entries.map((entry) => [entry.fixture.component, draftGroupPathFromModule(entry.path)])).toEqual([
            ["ArmADraft", ["drafts", "w00076-t14", "r1-a"]],
            ["ArmBDraft", ["drafts", "w00076-t14", "r1-b"]],
        ]);
        expect(draftGroupPathFromModule("./w00032-t49/fixtures.ts")).toEqual(["drafts", "w00032-t49"]);
        expect(draftGroupPathFromModule(".\\w00076-t14\\r1-a\\fixtures.ts")).toEqual(["drafts", "w00076-t14", "r1-a"]);
        expect(draftGroupPathFromModule("./fixtures.ts")).toEqual(["drafts"]);
        expect(draftGroupPathFromModule("fixtures.ts")).toEqual(["drafts"]);
        expect(draftGroupPathFromModule("../w00076-t14/./r1-a/fixtures.ts")).toEqual(["drafts", "w00076-t14", "r1-a"]);
    });
});
