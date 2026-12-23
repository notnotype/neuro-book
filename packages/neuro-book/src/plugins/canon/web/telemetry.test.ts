/** 仪带的投影（docs/specs/canon/author-ui.md 输出 6、65）：挑哪几格、怎么画，与基准的差别，藏书票上的字。 */

import {describe, expect, it} from "bun:test";

import type {EntryView, FieldDeclaration} from "@notnotype/nb-canon";

import {ORG_COMPONENT, PANEL_COMPONENT, PERSON_COMPONENT, PLACE_COMPONENT, REALM_COMPONENT} from "../shared/components";
import type {CanonBoundText} from "./positions";
import {kindSeal, panelLeftovers, plateGlyph, telemetryCells, telemetryChanges} from "./telemetry";
import type {TelemetryInput} from "./telemetry";

const text = ((key: string, params?: Readonly<Record<string, unknown>>) => (params === undefined ? key : `${key}(${Object.values(params).join(",")})`)) as CanonBoundText;
type Module = {readonly type: string; readonly fields: Record<string, unknown>; readonly declarations?: readonly FieldDeclaration[]};
/** 一个条目：每个命名空间一个模块；没写声明的字段都按文字。 */
function input(modules: Record<string, Module>, extra: Partial<TelemetryInput> = {}): TelemetryInput {
    return {
        view: {namespaces: Object.fromEntries(Object.entries(modules).map(([namespace, module]) => [namespace, {type: module.type, fields: Object.fromEntries(Object.entries(module.fields).map(([id, value]) => [id, {value}]))}]))} as unknown as EntryView,
        declarations: Object.fromEntries(Object.entries(modules).map(([namespace, module]) => [namespace, module.declarations ?? Object.keys(module.fields).map((id): FieldDeclaration => ({id, label: id, kind: "text"}))])),
        refNames: {},
        place: () => "",
        text,
        ...extra,
    };
}
const NUMBERS: readonly FieldDeclaration[] = [
    {id: "存款", label: "存款", kind: "number", unit: "元"},
    {id: "魔力上限", label: "魔力上限", kind: "number"},
    {id: "魔力", label: "魔力", kind: "number", max: "魔力上限"},
    {id: "次数", label: "次数", kind: "number", max: 3},
    {id: "名声", label: "名声", kind: "number"},
];
const hero = (fields: Record<string, number>, extra: Record<string, Module> = {}) => input({
    character: {type: PERSON_COMPONENT, fields: {现在在哪: "旧钟楼", 现在的状态: "左腕旧伤发作"}},
    panel: {type: PANEL_COMPONENT, fields, declarations: NUMBERS},
    ...extra,
});

describe("挑哪几格", () => {
    it("有数值的人物：带上限的在前（小的整数上限画点、别的画刻度条），再是单个数，最后一格是处境；至多四格", () => {
        const cells = telemetryCells(hero({存款: 900, 魔力上限: 1000, 魔力: 250, 次数: 2, 名声: 7}));
        expect(cells.map((cell) => [cell.label, cell.kind, cell.value])).toEqual([["魔力", "gauge", "250"], ["次数", "pips", "2"], ["存款", "number", "900"], ["现在在哪", "text", "旧钟楼"]]);
        expect(cells[0]!.ratio).toBeCloseTo(0.25, 6);
        expect([cells[1]!.filled, cells[1]!.total]).toEqual([2, 3]);
        expect(cells[2]!.suffix).toBe("元");
        expect(cells[3]!.sub).toBe("左腕旧伤发作");
    });
    it("有境界时处境一格写境界，下面写所在", () => {
        const cells = telemetryCells(hero({存款: 900}, {realm: {type: REALM_COMPONENT, fields: {境界: "第三环"}}}));
        expect(cells.at(-1)).toMatchObject({value: "第三环", sub: "旧钟楼", path: "realm.境界"});
    });
    it("没有数值的人物至多三格文字，前面的没有值时让给后面的，不画空格子", () => {
        const cells = telemetryCells(input({character: {type: PERSON_COMPONENT, fields: {现在在哪: "星家", 现在的状态: null, 身份: "学生", 年龄: "15 岁"}}}));
        expect(cells.map((cell) => cell.value)).toEqual(["星家", "学生", "15 岁"]);
        expect(cells.every((cell) => cell.kind === "text")).toBe(true);
    });
    it("地点、组织各有自己的摘要；地点上在场的人算出来，不能点", () => {
        const place = telemetryCells(input({place: {type: PLACE_COMPONENT, fields: {性质: "建筑", 归属: "星瑕"}}}, {people: {total: 2, names: ["星瑕", "星瑾"]}}));
        expect(place.map((cell) => [cell.value, cell.path])).toEqual([["建筑", "place.性质"], ["星瑕", "place.归属"], ["2", null]]);
        const org = telemetryCells(input({org: {type: ORG_COMPONENT, fields: {性质: "秘密结社", 首领: "会长"}}}));
        expect(org.map((cell) => cell.value)).toEqual(["秘密结社", "会长"]);
    });
    it("什么都没有时没有格子", () => {
        expect(telemetryCells(input({}))).toEqual([]);
    });
    it("总览里的数值只列没进仪带的字段；当上限用的那个跟着本体，也不列", () => {
        const given = hero({存款: 900, 魔力上限: 1000, 魔力: 250, 次数: 2, 名声: 7});
        expect(panelLeftovers(given, telemetryCells(given))).toEqual(["名声"]);
        const small = hero({存款: 900});
        expect(panelLeftovers(small, telemetryCells(small))).toEqual([]);
    });
});

describe("与基准的差别", () => {
    it("数写差额与方向，带着基准的比例与点数；没变的、那一侧没有的不列", () => {
        const before = telemetryCells(hero({存款: 1200, 魔力上限: 1000, 魔力: 250, 次数: 3}));
        const after = telemetryCells(hero({存款: 900, 魔力上限: 1000, 魔力: 500, 次数: 2}));
        const changes = telemetryChanges(before, after, text);
        expect(Object.keys(changes)).toEqual(["panel.魔力", "panel.次数", "panel.存款"]);
        expect(changes["panel.魔力"]).toMatchObject({before: "250", delta: "+250", trend: "up", ratio: 0.25});
        expect(changes["panel.次数"]).toMatchObject({delta: "−1", trend: "down", filled: 3});
        expect(changes["panel.存款"]).toMatchObject({delta: "−300", trend: "down"});
        expect(telemetryChanges([], after, text)).toEqual({});
    });
});

describe("藏书票上的字", () => {
    it("中文名取最后一个字，别的取首字母；种类盖一个字", () => {
        expect(["星瑕", "Xia Li", "「钟楼」", ""].map(plateGlyph)).toEqual(["瑕", "X", "楼", ""]);
        expect(["人物", "地点", "组织", "法器", ""].map(kindSeal)).toEqual(["人", "地", "组", "法", ""]);
    });
});
