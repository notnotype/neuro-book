/** 从变量脚本的声明里读变量（docs/specs/roleplay/card-import.md）：只读数据，读不懂就当没有，写成什么样都很快结束。 */

import {describe, expect, test} from "bun:test";

import {parseYaml, readCard, VARIABLES_MAX} from "../src/index";
import type {CardVariable} from "../src/index";
import {SAMPLE_CARD} from "../src/testing/build-card";

const plain = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function read(entries: readonly object[], more: object = {}): readonly CardVariable[] {
    const card = {...SAMPLE_CARD, data: {...SAMPLE_CARD.data, ...more, character_book: {entries: [...SAMPLE_CARD.data.character_book.entries, ...entries]}}};
    const result = readCard(new TextEncoder().encode(JSON.stringify(card)));
    if (!result.ok) throw new Error(result.code);
    return result.card.variables ?? [];
}
const init = (content: string): object => ({keys: [], comment: "[InitVar]初始化", enabled: false, content});

describe("够用的 YAML", () => {
    test("缩进的键值、列表、引号、注释与写在一行里的都认", () => {
        expect(plain(parseYaml(`---
角色: # 主角
  名字: "林: 霁"
  生命: 80
  标签: [冷静, '不#说话']
  位置: {城: 灰雾港, 层: 2}
物品:
- 名: 灯
  数: 1
- 名: 信
  数: 3
空:
`))).toEqual({角色: {名字: "林: 霁", 生命: 80, 标签: ["冷静", "不#说话"], 位置: {城: "灰雾港", 层: 2}}, 物品: [{名: "灯", 数: 1}, {名: "信", 数: 3}], 空: null});
    });

    test("锚点、标签、多行文字、制表符缩进与残缺的都当读不懂", () => {
        for (const source of ["a: &x 1", "a: *x", "a: !!js/function 'x'", "a: |\n  b", "a:\n\tb: 1", "a: [1, 2", "只有一句话", "a: \"没收", ""]) expect({source, value: parseYaml(source)}).toEqual({source, value: undefined});
    });

    test("`__proto__` 只是一个键，碰不到原型", () => {
        const value = parseYaml("__proto__:\n  坏: 1") as Record<string, unknown>;
        expect(Object.getPrototypeOf(value)).toBeNull();
        expect(({} as Record<string, unknown>)["坏"]).toBeUndefined();
    });
});

describe("读出变量", () => {
    test("JSON 与 YAML 两种声明；数、是否、文字、带说明的一对与写成“几分之几”的条", () => {
        const wanted: CardVariable[] = [
            {key: "沈栖.好感度", label: "沈栖 · 好感度", type: "number", initial: 12, note: "聊得来就加"},
            {key: "沈栖.在场", label: "沈栖 · 在场", type: "boolean", initial: true},
            {key: "玩家.生命", label: "玩家 · 生命", type: "number", initial: 80, min: 0, max: 100},
            {key: "玩家.心情_今天", label: "玩家 · 心情_今天", type: "string", initial: "平静"},
        ];
        expect(read([init("```yaml\n沈栖:\n  好感度: [12, \"聊得来就加\"]\n  在场: true\n玩家:\n  生命: 80/100\n  \"心情(今天)\": 平静\n```")])).toEqual(wanted);
        expect(read([init(JSON.stringify({沈栖: {$meta: {extensible: true}, 好感度: [12, "聊得来就加"], 在场: true}, 玩家: {生命: "80/100", "心情(今天)": "平静"}}))])).toEqual(wanted);
    });

    test("`<initvar>` 块也认；脚本与模板不执行、不当初值；读不懂的那一份跳过，别的照读", () => {
        expect(read([{keys: ["x"], comment: "变量", content: "<UpdateVariable><initvar>{\"金币\": 3}</initvar></UpdateVariable>"}])).toMatchObject([{key: "金币", initial: 3}]);
        expect(read([init("_.set('生命', globalThis.process)"), init("时间: \"{{time}}\"\n攻击: ${Math.random()}\n防御: 2")])).toMatchObject([{key: "防御", initial: 2}]);
        expect(read([])).toEqual([]);
    });

    test("`[initvar]` 条目不算设定，记进去掉的变量脚本；旁边的条目照收", () => {
        const names = (entries: readonly object[]) => {
            const result = readCard(new TextEncoder().encode(JSON.stringify({...SAMPLE_CARD, data: {...SAMPLE_CARD.data, character_book: {entries}}})));
            if (!result.ok) throw new Error(result.code);
            return {lore: result.card.entries.map((entry) => entry.name), removed: result.report.removed.find((item) => item.group === "variables")?.count ?? 0};
        };
        const plainEntry = {keys: ["灯塔"], comment: "灯塔", content: "塔顶的灯七年没亮过。"};
        const before = names([plainEntry]);
        expect(before.lore).toEqual(["灯塔"]);
        expect(names([init("金币: 3"), plainEntry])).toEqual({lore: ["灯塔"], removed: before.removed + 1});
    });

    test("数量、深度与长度有上限，很大的一份也很快读完", () => {
        expect(read([init(Array.from({length: 500}, (_v, index) => `v${index}: ${index}`).join("\n"))])).toHaveLength(VARIABLES_MAX);
        const started = performance.now();
        for (const source of ["[".repeat(50_000), `a: ${"[".repeat(50_000)}`, `a: ${"{a: ".repeat(10_000)}`, "- ".repeat(20_000), `a: ${"\"\\".repeat(20_000)}`, Array.from({length: 1900}, (_v, index) => `${" ".repeat(index % 30)}k:`).join("\n")]) read([init(source)]);
        expect(performance.now() - started).toBeLessThan(2000);
    });
});
