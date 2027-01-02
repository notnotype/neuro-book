/**
 * 场景贡献点 `workbench.scenes` 的声明校验、约定键补全与内置三景定义测试（w00066/t05）。
 */

import {describe, expect, it} from "bun:test";

import type {ContributionDescriptor} from "@notnotype/nb-runtime/plugins";

import {PLOT_SCENES} from "nbook/plugins/plot/shared/scenes";

import {
    AGENT_SCENE_ID,
    BUILTIN_SCENE_CONTRIBUTIONS,
    CANON_SCENE_ID,
    scenesPoint,
    validateSceneContribution,
    WORKBENCH_SCENES_POINT,
    WRITING_SCENE_ID,
} from "./scenes";

function descriptor(plugin: string, id: string, declaration: unknown): ContributionDescriptor {
    return {
        capability: WORKBENCH_SCENES_POINT,
        id,
        plugin,
        entry: null,
        location: "browser",
        declaration,
    };
}

describe("workbench.scenes 声明校验与补全", () => {
    it("首批三个内置场景均通过登记校验且顺序为写作(10) < 设定(20) < Agent(30)", () => {
        expect(BUILTIN_SCENE_CONTRIBUTIONS.map((item) => [item.id, item.declaration.order])).toEqual([
            [WRITING_SCENE_ID, 10],
            [CANON_SCENE_ID, 20],
            [AGENT_SCENE_ID, 30],
        ]);
        for (const item of BUILTIN_SCENE_CONTRIBUTIONS) {
            expect(validateSceneContribution(descriptor("nbook.workbench", item.id, item.declaration))).toBeNull();
        }
    });

    it("第三方插件声明自定义场景（如编排、扮演）可正常注册，省略 title 时自动补全约定键", () => {
        const raw = descriptor("acme.roleplay", "acme.roleplay.stage", {
            icon: "i-lucide-drama",
            primaryRegion: "auxiliarybar",
            sidebarContainer: null,
            agentMode: "stage",
        });
        const completed = scenesPoint.complete!(raw);
        expect(completed).toMatchObject({
            title: {kind: "text", ns: "acme.roleplay", key: "scenes.stage.title"},
            icon: "i-lucide-drama",
            primaryRegion: "auxiliarybar",
        });
        expect(validateSceneContribution({...raw, declaration: completed})).toBeNull();
    });

    it("场景动作至多三枚、id 不重复；剧情的因果(25)、编排(28)通过登记校验，排在设定与 Agent 之间", () => {
        const action = (id: string) => ({id, title: "对照", icon: "i-lucide-columns-2", command: {id: "acme.open"}});
        const scene = (titlebarActions: ReadonlyArray<unknown>) => descriptor("acme.x", "acme.x.stage", {title: "台", icon: "i-lucide-drama", primaryRegion: "editor", titlebarActions});
        expect(validateSceneContribution(scene([action("a"), action("b")]))).toBeNull();
        expect(validateSceneContribution(scene([action("a"), action("a")]))).toContain("重复");
        expect(validateSceneContribution(scene([action("a"), action("b"), action("c")]))).toBeNull();
        expect(validateSceneContribution(scene([action("a"), action("b"), action("c"), action("d")]))).toContain("不合格");
        expect(validateSceneContribution(scene([{...action("a"), badge: ""}]))).toContain("不合格");

        for (const [id, declaration] of Object.entries(PLOT_SCENES)) expect(validateSceneContribution(descriptor("nbook.plot", id, declaration))).toBeNull();
        expect(Object.entries(PLOT_SCENES).map(([id, declaration]) => [id, declaration.order])).toEqual([["nbook.scene.causal", 25], ["nbook.scene.arrange", 28]]);
    });

    it("能单独摆的一面要出自按需打开的视图", () => {
        const scene = (from: string) => descriptor("acme.x", "acme.x.stage", {title: "台", icon: "i-lucide-drama", primaryRegion: "editor", onDemandAuxViews: ["acme.main"], detachableViews: [{view: "acme.part", from}]});
        expect(validateSceneContribution(scene("acme.main"))).toBeNull();
        expect(validateSceneContribution(scene("acme.other"))).toContain("acme.other");
    });

    it("拒绝不合规则的场景 id、未知字段与非法的 primaryRegion / agentMode", () => {
        expect(validateSceneContribution(descriptor("nbook.workbench", "InvalidScene", {title: "坏", icon: "i-lucide-feather", primaryRegion: "editor"}))).toContain("点分的小写段");
        expect(validateSceneContribution(descriptor("nbook.workbench", "nbook.scene.bad", {title: "坏", icon: "i-lucide-feather", primaryRegion: "sidebar"}))).toContain("不合格");
        expect(validateSceneContribution(descriptor("nbook.workbench", "nbook.scene.extra", {title: "坏", icon: "i-lucide-feather", primaryRegion: "editor", unknownField: true}))).toContain("不合格");
        expect(validateSceneContribution(descriptor("nbook.workbench", "nbook.scene.agentbad", {title: "坏", icon: "i-lucide-feather", primaryRegion: "editor", agentMode: "popup"}))).toContain("不合格");
    });
});
