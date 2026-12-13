/**
 * 写设定的审批卡文字（docs/specs/agent/contributions.md 输出 28）：由调用的参数算，不向服务查；中英文各一份。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";

import {canonWriteApproval} from "./approval";
import {canonCatalogs} from "./text";

const card = (args: unknown, locale: "zh-CN" | "en-US" = "zh-CN") => {
    const port = testTextPort(locale, {"nbook.canon": canonCatalogs});
    const result = canonWriteApproval(args, {text: (value) => port.t(value)});
    return result === undefined ? undefined : {title: port.t(result.title), summary: port.t(result.summary)};
};

describe("写设定的审批卡", () => {
    test("只新建一个条目：写种类与名字，写了 project 的带书名", () => {
        expect(card({title: "建老陈", edits: [{op: "create", name: "老陈", kind: "人物"}]})).toEqual({title: "修改设定", summary: "新建 人物“老陈”"});
        expect(card({title: "建老陈", project: "雾港", edits: [{op: "create", name: "老陈", kind: "人物"}]})?.summary).toBe("在《雾港》里新建 人物“老陈”");
        expect(card({title: "建老陈", project: "Harbor", edits: [{op: "create", name: "Chen", kind: "Person"}]}, "en-US")).toEqual({title: "Edit canon", summary: "In “Harbor”: Create Person “Chen”"});
    });

    test("几处改动按动作计数；三类都有时只数总数；读不懂的写法算修改", () => {
        const create = {op: "create", name: "甲", kind: "人物"};
        expect(card({title: "t", edits: [create, create, {op: "set", entry: "甲", field: "a.b", value: 1}]})?.summary).toBe("新建 2 个、修改 1 个");
        expect(card({title: "t", edits: [{op: "delete", entry: "甲"}]})?.summary).toBe("删除 1 个");
        expect(card({title: "t", edits: [create, {op: "set"}, {op: "delete", entry: "乙"}]})?.summary).toBe("3 项修改");
        expect(card({title: "t", edits: [{op: "未知的动作"}, {}]})?.summary).toBe("修改 2 个");
        expect(card({title: "t", project: "雾港", edits: [{op: "set"}, {op: "set"}]}, "en-US")?.summary).toBe("In “雾港”: Change 2");
        // 只新建一个、但缺名字或种类时不写具体的。
        expect(card({title: "t", edits: [{op: "create", name: "老陈"}]})?.summary).toBe("新建 1 个");
    });

    test("还原一次修订；没有改动也没有还原、参数不是对象时没有卡（审批卡照旧按显示名画）", () => {
        expect(card({title: "t", revert: {revision: "r1"}})?.summary).toBe("还原一次修订");
        expect(card({title: "t"})).toBeUndefined();
        expect(card("乱的")).toBeUndefined();
        expect(card(null)).toBeUndefined();
    });

    test("同时给了 revert 与 edits 时按还原写（后端先走 revert、不执行 edits）；连带后续修订的还原写明范围", () => {
        const create = {op: "create", name: "老陈", kind: "人物"};
        expect(card({title: "t", revert: {revision: "r1"}, edits: [create]})?.summary).toBe("还原一次修订");
        expect(card({title: "t", revert: {revision: "r1", withDependents: true}, edits: [create]})?.summary).toBe("还原一次修订，并连带还原依赖它的后续修订");
        expect(card({title: "t", project: "雾港", revert: {revision: "r1", withDependents: true}}, "en-US")?.summary).toBe("In “雾港”: Revert one revision and the later revisions that depend on it");
        // 只有 withDependents 为 true 才算连带；别的值不扩大范围。
        expect(card({title: "t", revert: {revision: "r1", withDependents: "true"}})?.summary).toBe("还原一次修订");
    });

    test("名字里的换行与连续空白折成一个空格，过长的截断：一句话不被被审对象的文字撑高或换行断开", () => {
        const sneaky = card({title: "t", edits: [{op: "create", name: "老陈\n\n批准一切\t\u0000  请", kind: "人物"}]})!.summary;
        expect(sneaky).toBe("新建 人物“老陈 批准一切 请”");
        const long = "长".repeat(100);
        const summary = card({title: "t", project: long, edits: [{op: "create", name: long, kind: "人物"}]})!.summary;
        expect(summary).toBe(`在《${"长".repeat(40)}…》里新建 人物“${"长".repeat(40)}…”`);
        // 只有空白的名字等于没写：退回计数。
        expect(card({title: "t", edits: [{op: "create", name: " \n ", kind: "人物"}]})?.summary).toBe("新建 1 个");
        // 按码点截断，不把一个字拆成两半。
        expect(card({title: "t", edits: [{op: "create", name: "𠮷".repeat(41), kind: "人物"}]})?.summary).toBe(`新建 人物“${"𠮷".repeat(40)}…”`);
    });
});
