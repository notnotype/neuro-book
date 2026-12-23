import {describe, expect, it} from "bun:test";

import {matchLore} from "../src";
import type {LoreEntry} from "../src";

const entry = (id: string, over: Partial<LoreEntry> = {}): LoreEntry => ({id, name: id, keys: [id], secondary: [], logic: "any", constant: false, enabled: true, priority: 0, text: "十个字的设定文字内容", ...over});
const ids = (list: ReadonlyArray<{entry: LoreEntry}>): string[] => list.map((hit) => hit.entry.id);

describe("挑设定（roleplay.rounds 输出 7、8）", () => {
    it("子串匹配、不分大小写；停用与没出现的不带，常驻总带", () => {
        const entries = [entry("Tower"), entry("钟楼"), entry("灯塔"), entry("总则", {constant: true}), entry("旧令", {keys: ["钟楼"], enabled: false})];
        const result = matchLore(entries, "他望着TOWER与钟楼。");
        expect(ids(result.hits)).toEqual(["Tower", "钟楼", "总则"]);
        expect(result.hits[1]!.matched).toEqual(["钟楼"]);
        expect(result.chars).toBe(30);
    });

    it("次要词的四种关系", () => {
        const logic = (kind: LoreEntry["logic"], text: string): boolean => matchLore([entry("主", {secondary: ["甲", "乙"], logic: kind})], text).hits.length === 1;
        expect([logic("any", "主甲"), logic("any", "主")]).toEqual([true, false]);
        expect([logic("all", "主甲乙"), logic("all", "主甲")]).toEqual([true, false]);
        expect([logic("none", "主"), logic("none", "主甲")]).toEqual([true, false]);
        expect([logic("not-all", "主甲"), logic("not-all", "主甲乙")]).toEqual([true, false]);
    });

    it("超出上限按优先级留，放不下的跳过、接着试后面的；常驻放不下而触发到的按触发的带", () => {
        const long = "长".repeat(50);
        const entries = [entry("低", {priority: 1}), entry("大", {priority: 9, text: long}), entry("高", {priority: 5}), entry("常", {constant: true, priority: 7, text: "常".repeat(15)})];
        const result = matchLore(entries, "低大高常", {constant: 10, triggered: 30});
        expect(ids(result.hits)).toEqual(["常", "高"]);
        expect(ids(result.dropped)).toEqual(["大", "低"]);
    });

    it("临时开关压过条目自己的设置", () => {
        const entries = [entry("甲"), entry("乙", {enabled: false})];
        expect(ids(matchLore(entries, "甲", undefined, {甲: "off", 乙: "on"}).hits)).toEqual(["乙"]);
    });
});
