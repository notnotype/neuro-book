/** 认名字的规则（docs/specs/workbench/prose-marks.md 的“设定名词”）：词表进、命中出。 */

import {describe, expect, it} from "bun:test";

import {NAME_KINDS} from "../../shared/name-marks";
import {buildNameIndex} from "./name-index";
import type {NamedEntry, NameRules} from "./name-index";

const RULES: NameRules = {aliases: true, kinds: NAME_KINDS, skipCommon: true, always: [], never: []};
const entry = (id: string, name: string, extra: Partial<NamedEntry> = {}): NamedEntry => ({id, name, aliases: [], kind: "人物", ...extra});
/** 每一处写成“字:颜色:条目”。 */
const marks = (text: string, entries: readonly NamedEntry[], rules: Partial<NameRules> = {}): string[] =>
    buildNameIndex(entries, {...RULES, ...rules}).find(text).map(({from, to, tone, entries: ids}) => `${text.slice(from, to)}:${tone}:${ids.join("+")}`);

describe("认名字", () => {
    it("名字与别名都认，颜色随种类；自己起的种类归在“物品与概念”", () => {
        const world = [entry("a", "星瑕", {aliases: ["小瑕"]}), entry("b", "临渊城", {kind: "地点"}), entry("c", "影税", {kind: "世界规则"})];
        expect(marks("小瑕和星瑕到了临渊城，说起影税。", world)).toEqual(["小瑕:person:a", "星瑕:person:a", "临渊城:place:b", "影税:thing:c"]);
        expect(marks("小瑕和星瑕", world, {aliases: false})).toEqual(["星瑕:person:a"]);
        expect(marks("星瑕到了临渊城", world, {kinds: ["place"]})).toEqual(["临渊城:place:b"]);
    });

    it("长名盖短名，不论谁先登记；短名单独出现时照样认", () => {
        const world = [entry("a", "星瑕"), entry("b", "星瑕城", {kind: "地点"})];
        expect(marks("星瑕城里的星瑕", world)).toEqual(["星瑕城:place:b", "星瑕:person:a"]);
        expect(marks("星瑕城里的星瑕", [...world].reverse())).toEqual(["星瑕城:place:b", "星瑕:person:a"]);
    });

    it("单个字与常用称呼不标，写进“始终标出”的才标；常用词里的字也不被单字名认走", () => {
        const world = [entry("a", "彗", {aliases: ["师父", "妹妹"]}), entry("b", "明")];
        expect(marks("彗喊师父，妹妹没应", world)).toEqual([]);
        expect(marks("彗喊师父，妹妹没应", world, {always: ["彗", "师父"]})).toEqual(["彗:person:a", "师父:person:a"]);
        expect(marks("明天，明来了", world, {always: ["明"]})).toEqual(["明:person:b"]);
        expect(marks("师父来了，彗没来", world, {skipCommon: false})).toEqual(["师父:person:a"]);
    });

    it("“始终标出”只放行条目真有的名字，不受种类与别名开关管；和“不标”撞了听“不标”的", () => {
        const world = [entry("a", "星瑕", {aliases: ["小瑕"]})];
        expect(marks("星瑕、小瑕、路人", world, {always: ["小瑕", "路人"], kinds: [], aliases: false})).toEqual(["小瑕:person:a"]);
        expect(marks("星瑕", world, {always: ["星瑕"], never: ["星瑕"]})).toEqual([]);
    });

    it("不标的词占着位置：不退而标出它里面的短名", () => {
        expect(marks("星瑕城与星瑕", [entry("a", "星瑕"), entry("b", "星瑕城", {kind: "地点"})], {never: ["星瑕城"]})).toEqual(["星瑕:person:a"]);
    });

    it("同名只标一次、几个条目都带上；种类不同时不挑颜色", () => {
        expect(marks("青岚", [entry("b", "青岚"), entry("a", "青岚")])).toEqual(["青岚:person:a+b"]);
        expect(marks("青岚", [entry("a", "青岚"), entry("b", "青岚", {kind: "组织"})])).toEqual(["青岚:name:a+b"]);
        // 同一个条目的名字和别名写成一样，只算一个。
        expect(marks("青岚", [entry("a", "青岚", {aliases: ["青岚", " 青岚 "]})])).toEqual(["青岚:person:a"]);
    });

    it("马甲只认自己的名字，不带出本体；本体的别名里写着马甲名时，命中里没有本体", () => {
        const world = [entry("body", "林墨", {aliases: ["黑衣人"], kind: "组织"}), entry("mask", "黑衣人", {sameAs: "body", aliases: ["林墨", "墨先生"]})];
        expect(marks("黑衣人走了，墨先生是谁？林墨不知道。", world)).toEqual(["黑衣人:person:mask", "林墨:organization:body"]);
    });

    it("拉丁字母的名字要是完整的词、分大小写；挨着中文算词界", () => {
        const world = [entry("a", "Ann"), entry("b", "7号", {kind: "物品"})];
        expect(marks("Ann见到Anna和ann，17号、7号", world)).toEqual(["Ann:person:a", "7号:thing:b"]);
    });

    it("两千个名字、两万字的一章认得完整", () => {
        const names = Array.from({length: 2000}, (_, index) => `${String.fromCharCode(0x4e00 + (index % 100))}${String.fromCharCode(0x5e00 + Math.floor(index / 100))}名`);
        const text = Array.from({length: 1000}, (_, index) => `${names[(index * 7) % 2000]!}走过了长街，没有回头再看。`).join("");
        expect(marks(text, names.map((name, index) => entry(String(index), name)))).toHaveLength(1000);
    });
});
