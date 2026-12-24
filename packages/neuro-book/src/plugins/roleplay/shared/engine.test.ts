/** 纯计算的三样（docs/specs/roleplay/trial.md 输出 30、33）：骰子的写法与结算、表达式、规则变量。点数由测试排好。 */

import {describe, expect, test} from "bun:test";

import {EXPLODE_MAX, parseDice, readDice, rollDice} from "./dice";
import {evaluate} from "./expr";
import {BUILTIN_RULESETS} from "./rulesets";
import {activeTriggers, coerceVar, deriveVars, initialVars, mergeSpecs, varSpecProblem} from "./vars";
import type {VarDef, VarSpec} from "./vars";

/** 依次取排好的点数；取完了交回 1。 */
const faces = (...values: number[]) => (): number => values.shift() ?? 1;
const roll = (source: string, ...values: number[]) => {
    const plan = parseDice(source);
    if (plan === null) throw new Error(`认不出 ${source}`);
    return rollDice(plan, faces(...values));
};

describe("骰子", () => {
    test("加值、减值与几组骰子相加，写法收成一种", () => {
        expect(roll("2d6 + 3", 4, 5)).toEqual({text: "2d6+3", dice: [4, 5], dropped: [], bonus: 3, total: 12, against: null, outcome: null});
        expect(roll("D20-1", 17)).toMatchObject({text: "1d20-1", total: 16});
        expect(roll("1d8+2d4-1d6", 8, 1, 2, 5)).toMatchObject({dice: [8, 1, 2, 5], total: 6});
    });

    test("取高取低：没取的还在记录里，不算进总数", () => {
        expect(roll("2d20kh1", 7, 18)).toMatchObject({dice: [7, 18], dropped: [0], total: 18});
        expect(roll("2d20kl1+2", 7, 18)).toMatchObject({dropped: [1], total: 9});
        expect(roll("4d6kh3", 1, 6, 1, 5)).toMatchObject({dropped: [2], total: 12});
    });

    test("爆炸骰连着加掷，次数有上限", () => {
        expect(roll("1d6!", 6, 6, 2)).toMatchObject({dice: [6, 6, 2], total: 14});
        expect(rollDice(parseDice("3d6!")!, () => 6).dice).toHaveLength(3 + EXPLODE_MAX);
    });

    test("百分骰的奖励与惩罚：共用个位，多掷十位取最好或最差；双零是 100", () => {
        // 个位 5，十位 2 与 7。
        expect(roll("1d100b1", 6, 3, 8)).toMatchObject({dice: [25, 75], dropped: [1], total: 25});
        expect(roll("1d100p1", 6, 3, 8)).toMatchObject({dice: [25, 75], dropped: [0], total: 75});
        expect(roll("1d100b1", 1, 1, 4)).toMatchObject({dice: [100, 30], total: 30});
    });

    test("命运骰每颗 -1 到 1", () => {
        expect(roll("4dF+2", 1, 2, 3, 3)).toMatchObject({text: "4dF+2", dice: [-1, 0, 1, 1], total: 3});
    });

    test("骰子池数有几颗够；单颗或带加值的拿总数比", () => {
        expect(roll("5d10>=8", 8, 1, 10, 7, 9)).toMatchObject({total: 3, outcome: "success"});
        expect(roll("3d10>=8", 1, 2, 3)).toMatchObject({total: 0, outcome: "failure"});
        expect(roll("1d20+5>=15", 9)).toMatchObject({total: 14, outcome: "failure"});
        expect(roll("d20+5 dc 14", 9)).toMatchObject({text: "1d20+5>=14", outcome: "success"});
        expect(roll("2d6 dc 9", 4, 5)).toMatchObject({total: 9, outcome: "success"});
        expect(roll("1d100<=55", 56)).toMatchObject({outcome: "failure"});
    });

    test("大成功与大失败压过加值；对抗两边各掷，一样大是平", () => {
        expect(roll("1d20+1>=30", 20).outcome).toBe("critical");
        expect(roll("1d20+30>=5", 1).outcome).toBe("fumble");
        expect(roll("1d100<=5", 1).outcome).toBe("critical");
        expect(roll("1d100<=99", 100).outcome).toBe("fumble");
        expect(roll("1d20+5 vs 1d20+3", 9, 12)).toMatchObject({text: "1d20+5 vs 1d20+3", total: 14, against: 15, outcome: "failure"});
        expect(roll("1d6 vs 1d6", 3, 3).outcome).toBe("tie");
    });

    test("超出范围、写了一半、混进别的字都认不出", () => {
        for (const bad of ["", "5", "0d6", "101d6", "1d1", "1d1001", "2d6kh3", "2d100b1", "1d20b1", "1d6abc", "1d20>=", "1d6+", "60d6+60d6", "4dF!", "d", "1d6;process.exit()", "1".repeat(200)]) expect({bad, plan: parseDice(bad)}).toEqual({bad, plan: null});
        expect(readDice("2d6+3，再听动静")).toMatchObject({length: 5, plan: {text: "2d6+3"}});
    });
});

describe("表达式", () => {
    const names = new Map<string, number | string | boolean>([["hp", 7], ["角色.好感度", 40], ["名字", "沈砚"], ["醒着", true]]);
    const read = (path: string) => names.get(path);
    const value = (source: string) => {
        const result = evaluate(source, read);
        return result.ok ? result.value : result.problem;
    };

    test("优先级、括号、逻辑短路、三元、函数与中文变量", () => {
        expect(value("1 + 2 * 3 - 4 / 2")).toBe(5);
        expect(value("-(hp - 10) % 2")).toBe(1);
        expect(value("0.1 + 0.2 == 0.3")).toBe(true);
        expect(value("hp > 5 && 角色.好感度 >= 40 ? \"好\" : '坏'")).toBe("好");
        expect(value("!醒着 || 名字 == \"沈砚\"")).toBe(true);
        expect(value("醒着 || 没有的 > 1")).toBe(true);
        expect(value("clamp(hp * 3, 0, 20) + max(1, 2, 3) + floor(2.9)")).toBe(25);
        expect(value("hp < 0 ? 1 : hp < 5 ? 2 : 3")).toBe(3);
    });

    test("碰不到原型与全局，也写不出语句", () => {
        for (const name of ["constructor", "__proto__", "hp.constructor", "名字.length", "toString", "globalThis.process", "vars"]) expect({name, value: value(name)}).toEqual({name, value: "unknown-name"});
        for (const call of ["eval(\"1\")", "Function(\"return 1\")", "constructor(1)", "fetch(1)"]) expect({call, value: value(call)}).toEqual({call, value: "unknown-name"});
        for (const bad of ["hp = 1", "hp; hp", "[1][0]", "hp[0]", "`1`", "a => a", "{}", "1 +", "(1", "1 2", "hp..x", "max()", "// 1"]) expect({bad, value: value(bad)}).toEqual({bad, value: "syntax"});
    });

    test("太长、套太深、类型不对、除以零都有结论", () => {
        expect(value("1+".repeat(200) + "1")).toBe("too-complex");
        expect(value(`${"(".repeat(60)}1${")".repeat(60)}`)).toBe("too-complex");
        expect(value("-".repeat(200) + "1")).toBe("too-complex");
        expect(value("名字 + 1")).toBe("type");
        expect(value("hp && true")).toBe("type");
        expect(value("hp == 名字")).toBe("type");
        expect(value("1 / 0")).toBe("not-finite");
    });

    test("长到上限的一条，一千遍在一秒内（一遍不到一毫秒）", () => {
        const source = `${"hp+".repeat(90)}1`;
        const began = performance.now();
        for (let turn = 0; turn < 1000; turn += 1) value(source);
        expect(performance.now() - began).toBeLessThan(1000);
    });
});

describe("规则变量", () => {
    const spec: VarSpec = {
        vars: [
            {key: "hp", label: "生命", type: "number", initial: 10, min: 0, max: 10},
            {key: "mood", label: "心情", type: "enum", initial: "平静", options: ["平静", "慌"]},
            {key: "醒着", label: "醒着", type: "boolean", initial: true},
            {key: "备注", label: "备注", type: "string", initial: ""},
        ],
        derived: [{key: "伤", label: "伤", expr: "10 - hp"}, {key: "重伤", label: "重伤", expr: "伤 >= 7"}],
        triggers: [{id: "慌了", when: "重伤 && vars.mood == \"慌\"", event: "他慌了。"}],
    };

    test("写入按定义收：夹进范围、认得写成文字的数，类型不对的不收", () => {
        const [hp, mood, awake, note] = spec.vars as [VarDef, VarDef, VarDef, VarDef];
        expect([coerceVar(hp, 99), coerceVar(hp, "-3"), coerceVar(hp, "很多"), coerceVar(hp, NaN), coerceVar(hp, true)]).toEqual([10, 0, null, null, null]);
        expect([coerceVar(mood, "慌"), coerceVar(mood, "高兴"), coerceVar(awake, "false"), coerceVar(awake, 1)]).toEqual(["慌", null, false, null]);
        expect(coerceVar(note, `一\n二${"长".repeat(300)}`)).toHaveLength(120);
    });

    test("算出来的能用前面算出来的；触发只在成立时有", () => {
        const values = initialVars(spec);
        expect(deriveVars(spec, values).derived.map((item) => item.value)).toEqual([0, false]);
        expect(activeTriggers(spec, values)).toEqual([]);
        const hurt = new Map(values).set("hp", 2).set("mood", "慌");
        expect(deriveVars(spec, hurt).derived.map((item) => item.value)).toEqual([8, true]);
        expect(activeTriggers(spec, hurt).map((item) => item.event)).toEqual(["他慌了。"]);
    });

    test("写坏的定义说明是哪一处；内置的规则包都过得去", () => {
        expect(varSpecProblem(spec)).toBeNull();
        expect(varSpecProblem({...spec, vars: [...spec.vars, spec.vars[0]!]})).toContain("hp 写了两次");
        expect(varSpecProblem({vars: [{key: "a b", label: "x", type: "boolean", initial: true}]})).toContain("a b");
        expect(varSpecProblem({vars: [{key: "a", label: "x", type: "number", initial: 9, max: 5}]})).toContain("初值");
        expect(varSpecProblem({...spec, derived: [{key: "x", label: "x", expr: "y + 1"}, {key: "y", label: "y", expr: "x + 1"}]})).toContain("没有的变量 y");
        expect(varSpecProblem({...spec, triggers: [{id: "t", when: "hp >"}]})).toContain("t 的表达式不对");
        for (const item of BUILTIN_RULESETS) expect({id: item.id, problem: varSpecProblem(item.declaration.spec), dice: parseDice(item.declaration.dice) === null}).toEqual({id: item.id, problem: null, dice: false});
    });

    test("合并时同名的以前面的为准", () => {
        const merged = mergeSpecs({vars: [spec.vars[0]!]}, {vars: [{key: "hp", label: "卡里的", type: "number", initial: 1}, spec.vars[2]!], derived: [{key: "hp", label: "x", expr: "1"}]});
        expect(merged.vars.map((def) => def.label)).toEqual(["生命", "醒着"]);
        expect(merged.derived).toEqual([]);
    });
});
