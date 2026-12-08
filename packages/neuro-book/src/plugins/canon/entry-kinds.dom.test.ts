/**
 * 条目种类的登记（`canon.entry-kinds`，docs/specs/canon/author-ui.md 输入一节）：同一个词的几条登记并成一条；默认里写到没登记的
 * 类型时，用到时当作没写、项目实例写一条诊断（每处一条）。
 */

import {rm} from "node:fs/promises";

import {Value} from "typebox/value";
import {afterEach, beforeEach, describe, expect, it} from "vitest";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticsService} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {descriptor as plotDescriptor} from "../plot/plugin";
import {BUILTIN_COMPONENTS, BUILTIN_ENTRY_KINDS} from "./shared/components";
import {PLOT_COMPONENTS} from "../plot/shared/declarations";
import {CANON_ENTRY_KINDS_POINT, defaultComponents, EntryKindDeclarationSchema, kindPresets, mergeEntryKinds, presetProblems} from "./shared/entry-kinds";
import type {EntryKindDeclaration} from "./shared/entry-kinds";
import {canonNodeWorld} from "./testing/node-world";
import type {CanonNodeWorld} from "./testing/node-world";

let tmp: string;
let world: CanonNodeWorld | null = null;

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "entry-kinds");
});

afterEach(async () => {
    await world?.close();
    world = null;
    await rm(tmp, {recursive: true, force: true});
});

describe("条目种类的登记", () => {
    it("同一个词的几条登记：默认模块内置的在前（别的插件的贡献 id 排在内置前面时也是）、并起来去重，先后取最小的；没登记的种类没有默认", () => {
        // `declarations.list` 按贡献 id 排：“acme.” 的排在 “nbook.canon.” 前面。
        const kinds = mergeEntryKinds([
            {id: "acme.magic.wand", declaration: {kind: "人物", components: ["nbook.canon.look", "x.magic"], order: 9}},
            {id: "acme.magic.kind", declaration: {kind: "法器", components: ["x.magic"], order: -1}},
            ...BUILTIN_ENTRY_KINDS,
        ]);
        expect(kinds.map((kind) => kind.kind)).toEqual(["法器", "人物", "剧情线", "组织", "地点", "物品", "物种"]);
        expect(kinds.find((kind) => kind.kind === "人物")).toMatchObject({kind: "人物", components: ["nbook.canon.person", "nbook.canon.look", "x.magic"], order: 0, icon: "i-lucide-user-round"});
        const available = new Set(["nbook.canon.person", "nbook.canon.look"]);
        expect(defaultComponents(kinds, " 人物 ", available)).toEqual(["nbook.canon.person", "nbook.canon.look"]);
        expect(defaultComponents(kinds, "城市", available)).toEqual([]);
    });

    it("有名字的模板：同一个 id 的几条登记并起来（内置的在前、去重），显示名取先写的；先后按第一次出现；写到不可用的类型当作没写，没有显示名或一个能用的也没有的不给", () => {
        const descriptors = [
            // 按贡献 id 排在内置前面的别的插件：往“主要角色”里追加，另给一种自己的；显示名写得与内置的不同。
            {id: "acme.magic.person", declaration: {kind: "人物", presets: [{id: "main", label: "主角", components: ["nbook.canon.panel", "x.magic"]}, {id: "acme", label: "魔法使", components: ["x.magic"]}, {id: "nameless", components: ["nbook.canon.person"]}]}},
            ...BUILTIN_ENTRY_KINDS,
            {id: "nbook.plot.person", declaration: {kind: " 人物 ", presets: [{id: " main ", components: ["nbook.plot.knowing", "x.missing"]}]}},
            // 显示名只差首尾空白：同一个名字，不算写了不同的。
            {id: "zz.other.person", declaration: {kind: "人物", presets: [{id: "basic", label: " 基本 ", components: ["nbook.canon.person"]}]}},
        ];
        const kinds = mergeEntryKinds(descriptors);
        expect(kinds.find((kind) => kind.kind === "人物")?.presets).toEqual([
            {id: "minor", label: "龙套", components: ["nbook.canon.person"]},
            {id: "basic", label: "基本", components: ["nbook.canon.person", "nbook.canon.look"]},
            {id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.skill", "nbook.canon.bag", "nbook.canon.rel", "x.magic", "nbook.plot.knowing", "x.missing"]},
            {id: "acme", label: "魔法使", components: ["x.magic"]},
            {id: "nameless", components: ["nbook.canon.person"]},
        ]);
        // 默认模块不受模板影响。
        expect(defaultComponents(kinds, "人物", new Set(["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel"]))).toEqual(["nbook.canon.person", "nbook.canon.look"]);
        const available = new Set(["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.skill", "nbook.canon.bag", "nbook.canon.rel", "nbook.plot.knowing"]);
        expect(kindPresets(kinds, "人物", available)).toEqual([
            {id: "minor", label: "龙套", components: ["nbook.canon.person"]},
            {id: "basic", label: "基本", components: ["nbook.canon.person", "nbook.canon.look"]},
            {id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.skill", "nbook.canon.bag", "nbook.canon.rel", "nbook.plot.knowing"]},
        ]);
        // 地点的两种模板勾的是地点与数值：这里只有数值可用，“一般”一个能用的也没有、不列；“据点”只剩数值。
        expect(kindPresets(kinds, "地点", available)).toEqual([{id: "base", label: "据点", components: ["nbook.canon.panel"]}]);
        // 这里只看人物：内置的组织、地点、物品、物种的模板写到的类型不在这个 `available` 里，各有自己的问题。
        expect(presetProblems(descriptors, available).filter((problem) => problem.kind === "人物")).toEqual([
            {kind: "人物", preset: "main", problem: "missing-component", type: "x.magic"},
            {kind: "人物", preset: "main", problem: "missing-component", type: "x.missing"},
            {kind: "人物", preset: "main", problem: "label-conflict"},
            // 一个能用的也没有：整个不列，报一条，不再逐个报类型。
            {kind: "人物", preset: "acme", problem: "nothing-usable"},
            {kind: "人物", preset: "nameless", problem: "no-label"},
        ]);
    });

    it("剧情插件的真实登记往内置人物的“主要角色”与组织的“主要势力”追加知情，并登记伏笔、知识点与树隐藏的目标，声明合得上贡献点的形状", () => {
        const plot = (plotDescriptor.contributions ?? []).filter((item) => item.capability === CANON_ENTRY_KINDS_POINT).map((item) => ({id: item.id, declaration: item.declaration as EntryKindDeclaration}));
        expect(plot).toHaveLength(5);
        for (const item of plot) expect(Value.Check(EntryKindDeclarationSchema, item.declaration)).toBe(true);
        const merged = mergeEntryKinds([...BUILTIN_ENTRY_KINDS, ...plot]);
        const main = merged.find((kind) => kind.kind === "人物")?.presets.find((preset) => preset.id === "main");
        expect(main).toEqual({id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.skill", "nbook.canon.bag", "nbook.canon.rel", "nbook.plot.knowing"]});
        const power = merged.find((kind) => kind.kind === "组织")?.presets.find((preset) => preset.id === "main");
        expect(power).toEqual({id: "main", label: "主要势力", components: ["nbook.canon.org", "nbook.canon.rel", "nbook.plot.knowing"]});
        expect(merged.find((kind) => kind.kind === "目标")?.hiddenInTree).toBe(true);
        expect(merged.find((kind) => kind.kind === "剧情线")?.components).toEqual(["nbook.canon.plotline"]);
    });

    it("内置的组织、地点、物品、物种：默认各带同名的模块，各有几种模板；内置与剧情插件的类型都在时，全部登记合起来没有一条问题", () => {
        const plot = (plotDescriptor.contributions ?? []).filter((item) => item.capability === CANON_ENTRY_KINDS_POINT).map((item) => ({id: item.id, declaration: item.declaration as EntryKindDeclaration}));
        const descriptors = [...BUILTIN_ENTRY_KINDS, ...plot];
        const available = new Set([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS].map((type) => type.id));
        const kinds = mergeEntryKinds(descriptors);
        expect(["组织", "地点", "物品", "物种"].map((kind) => defaultComponents(kinds, kind, available))).toEqual([["nbook.canon.org"], ["nbook.canon.place"], ["nbook.canon.item"], ["nbook.canon.species"]]);
        const presets = (kind: string) => kindPresets(kinds, kind, available).map((preset) => [preset.label, preset.components]);
        expect(presets("组织")).toEqual([["一般", ["nbook.canon.org", "nbook.canon.rel"]], ["主要势力", ["nbook.canon.org", "nbook.canon.rel", "nbook.plot.knowing"]], ["领地势力", ["nbook.canon.org", "nbook.canon.rel", "nbook.canon.panel", "nbook.canon.bag"]]]);
        expect(presets("地点")).toEqual([["一般", ["nbook.canon.place"]], ["据点", ["nbook.canon.place", "nbook.canon.panel"]]]);
        expect(presets("物品")).toEqual([["一般", ["nbook.canon.item"]], ["法宝装备", ["nbook.canon.item", "nbook.canon.skill", "nbook.canon.panel"]]]);
        expect(presets("物种")).toEqual([["一般", ["nbook.canon.species"]], ["魔物", ["nbook.canon.species", "nbook.canon.skill"]]]);
        expect(presets("人物").map(([label]) => label)).toEqual(["龙套", "基本", "主要角色"]);
        expect(presetProblems(descriptors, available)).toEqual([]);
    });

    it("模板的形状：显示名与 id 要有字、至少勾一个模块、一条登记至多 20 种、不收多余的字段", () => {
        const preset = {id: "p", label: "某", components: ["a"]};
        expect(Value.Check(EntryKindDeclarationSchema, {kind: "k", presets: [preset]})).toBe(true);
        const bad: unknown[] = [
            {kind: "k", presets: [{...preset, components: []}]},
            {kind: "k", presets: [{...preset, components: [""]}]},
            {kind: "k", presets: [{...preset, label: ""}]},
            {kind: "k", presets: [{...preset, label: "  "}]},
            {kind: "k", presets: [{...preset, id: " "}]},
            {kind: "k", presets: [{...preset, extra: true}]},
            {kind: "k", presets: Array.from({length: 21}, (_, index) => ({...preset, id: `p${String(index)}`}))},
        ];
        expect(bad.map((declaration) => Value.Check(EntryKindDeclarationSchema, declaration))).toEqual(bad.map(() => false));
    });

    it("默认里写到没登记的类型、模板的四种问题：项目实例各写一条诊断", async () => {
        const held: {diagnostics: DiagnosticsService | null} = {diagnostics: null};
        const magic: PluginDefinition = {
            id: "x.test",
            contributions: [
                {capability: CANON_ENTRY_KINDS_POINT, id: "x.test.wand", declaration: {kind: "法器", components: ["x.test.missing", "nbook.canon.panel"], presets: [{id: "full", label: "全套", components: ["x.test.missing", "nbook.canon.panel"]}, {id: "gone", label: "没了", components: ["x.test.missing"]}]}},
                // 往内置的“主要角色”里写了另一个显示名；另给一种没有显示名的。
                {capability: CANON_ENTRY_KINDS_POINT, id: "x.test.person", declaration: {kind: "人物", presets: [{id: "main", label: "主角", components: ["nbook.canon.panel"]}, {id: "nameless", components: ["nbook.canon.person"]}]}},
            ],
            entries: [defineEntry({
                id: "probe",
                location: "project",
                activationEvents: ["onStartup"],
                dependencies: [{key: diagnosticsKey}],
                activate: (context) => {
                    held.diagnostics = context.services.require(diagnosticsKey);
                    return {};
                },
            })],
        };
        world = await canonNodeWorld(tmp, {project: [magic]});
        const records = () => held.diagnostics?.query({event: "canon.entry-kinds.missing-component"}).records ?? [];
        await waitUntil("写了诊断", () => records().length > 0);
        expect(records().map((record) => record.data)).toEqual([{kind: "法器", type: "x.test.missing"}]);
        // 模板的问题另记一种，不与默认模块的那条合并。
        const presets = () => held.diagnostics?.query({event: "canon.entry-kinds.preset-problem"}).records ?? [];
        await waitUntil("模板的诊断", () => presets().length > 0);
        await waitUntil("模板的四种诊断", () => presets().length >= 4);
        expect(presets().map((record) => record.data)).toEqual(expect.arrayContaining([
            {kind: "法器", preset: "full", problem: "missing-component", type: "x.test.missing"},
            {kind: "法器", preset: "gone", problem: "nothing-usable"},
            {kind: "人物", preset: "main", problem: "label-conflict"},
            {kind: "人物", preset: "nameless", problem: "no-label"},
        ]));
        expect(presets()).toHaveLength(4);
    });
});
