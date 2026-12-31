/** “人物”“伏笔”两页的推导（docs/specs/plot/author-ui.md 输出 37、38）。 */

import {describe, expect, test} from "bun:test";

import type {AuthorDecisionItem} from "../../core/author/decisions";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {AuthorOutputs} from "../author";
import {knowingMatrix, mapLayout, MATRIX_ROWS_MAX, personCard, relationsAmong, sealsOf, shortAttitude, tintsOf, UNKNOWN_TINT} from "./chapter-people";
import type {PersonRead} from "./chapter-people";
import {chapterSeeds, dueDecisions, seedsWaiting} from "./chapter-seeds";

const goal = (id: string, status: string, conflicts: readonly string[] = []): PersonRead["goals"][number] => ({id, name: id, 状态: status, conflicts: conflicts.map((holder) => ({id: `${holder}-goal`, writtenOn: "this", holder}))}) as unknown as PersonRead["goals"][number];
const attitude = (object: string, over: Partial<PersonRead["attitudes"][number]>): PersonRead["attitudes"][number] => ({object, 态度: null, notReduced: false, 起因: null, 称呼: null, 关系: null, 备注: null, ...over});
const person = (id: string, over: Partial<PersonRead> = {}): PersonRead => ({id, goals: [], attitudes: [], knowing: [], ...over});

describe("人物", () => {
    test("印章取分得开的字，括号里的不算，外文名取首字母", () => {
        expect([...sealsOf([{id: "a", name: "星瑕"}, {id: "b", name: "星瑾"}, {id: "c", name: "魔法精灵（名字未定）"}, {id: "d", name: "Lena"}]).values()]).toEqual(["瑕", "瑾", "灵", "L"]);
    });

    test("没有视角色的人各有一种颜色：七个人以内不重，别人加进来、删掉都不换", () => {
        const ids = ["e3", "e17", "e24", "e40", "e51", "e66", "e78"];
        const tints = tintsOf(ids);
        expect(new Set(tints.values()).size).toBe(ids.length);
        expect(Math.max(...tints.values())).toBeLessThan(UNKNOWN_TINT);
        expect([...tintsOf([...ids, "e90"])].slice(0, ids.length)).toEqual([...tints]);
        // 单独在场时和一群人里是同一套规则：删掉排在后面的人不影响前面的。
        expect([...tintsOf(ids.slice(0, 3))]).toEqual([...tints].slice(0, 3));
    });

    test("关系一个方向一条，只列图上的人；空的一行不画；目标相撞两个方向都标，没写关系也画一条", () => {
        const relations = relationsAmong([
            person("jin", {attitudes: [attitude("xia", {称呼: "哥哥", 态度: "还在生气"}), attitude("dad", {称呼: "爸"}), attitude("hui", {})], goals: [goal("g1", "active", ["xia"])]}),
            person("xia", {attitudes: [attitude("jin", {称呼: "小瑾"})], goals: [goal("g2", "achieved", ["hui"]), goal("g3", "blocked", ["xia"])]}),
            person("hui", {goals: [goal("g4", "active", ["jin"])]}),
        ]);
        expect(relations.map((item) => [item.from, item.to, item.address, item.conflict])).toEqual([["jin", "xia", "哥哥", true], ["xia", "jin", "小瑾", true], ["hui", "jin", null, true]]);
    });

    test("线上的态度只取第一句的前几个字", () => {
        expect([shortAttitude("还在生气，但没说"), shortAttitude("嘴上嫌弃心里惦记着"), shortAttitude(" "), shortAttitude(null)]).toEqual(["还在生气", "嘴上嫌弃心里…", null, null]);
    });

    test("人物卡列进行、受挫与已达成的目标，做到了的垫底、不再写相撞；放弃的不列；信错的写他以为的那句", () => {
        const card = personCard(person("jin", {
            goals: [goal("旧的", "achieved", ["xia"]), goal("找哥哥", "active", ["xia"]), goal("算了", "abandoned"), goal("上大学", "blocked")],
            knowing: [{point: "p", degree: "misbelieves", belief: "他不想回家", how: null, from: null, origin: null}, {point: "q", degree: "knows", belief: null, how: null, from: null, origin: null}],
        }), (id) => (id === "xia" ? "星瑕" : null));
        expect(card.goals).toEqual([
            {id: "找哥哥", name: "找哥哥", status: "active", conflictWith: "星瑕"},
            {id: "上大学", name: "上大学", status: "blocked", conflictWith: null},
            {id: "旧的", name: "旧的", status: "achieved", conflictWith: null},
        ]);
        expect(card.mistakes).toEqual([{point: "p", belief: "他不想回家"}]);
    });

    test("知情表：谁都不知道又没有红线的不列，有红线的照列；多出来的只报条数", () => {
        const row = (point: string, reader: string, people: Record<string, unknown>, guards: readonly unknown[] = []) => ({point, secrecy: "secret", reader: {degree: reader}, people, guards});
        const output = {names: {a: {name: "他是谁"}}, items: [
            row("a", "unaware", {jin: {degree: "misbelieves", belief: " 不想回家 "}}),
            row("b", "unaware", {jin: {degree: "none", belief: null}}),
            row("c", "unaware", {}, [{id: "d"}]),
            ...Array.from({length: MATRIX_ROWS_MAX}, (_, at) => row(`m${String(at)}`, "knows", {})),
        ]} as unknown as AuthorOutputs["secrets"];
        const {rows, more} = knowingMatrix(output, ["jin"]);
        expect(rows).toHaveLength(MATRIX_ROWS_MAX);
        expect(more).toBe(2);
        expect(rows.slice(0, 2)).toEqual([
            {point: "a", name: "他是谁", topSecret: false, redline: false, reader: "unaware", cells: [{person: "jin", degree: "misbelieves", belief: "不想回家"}]},
            {point: "c", name: "c", topSecret: false, redline: true, reader: "unaware", cells: [{person: "jin", degree: "unaware", belief: null}]},
        ]);
    });

    test("关系图：几个人都在框里、互不相叠", () => {
        for (let count = 2; count <= 8; count += 1) {
            const people = Array.from({length: count}, (_, at) => `p${String(at)}`);
            const {height, radius, spots} = mapLayout(people, []);
            const all = people.map((id) => spots.get(id)!);
            for (const [at, spot] of all.entries()) {
                expect(spot.x - radius).toBeGreaterThan(0);
                expect(spot.x + radius).toBeLessThan(340);
                // 名字写在圆外 19px 以内。
                expect(spot.y - radius - (spot.above ? 19 : 4)).toBeGreaterThanOrEqual(0);
                expect(spot.y + radius + (spot.above ? 4 : 17)).toBeLessThanOrEqual(height);
                for (const other of all.slice(at + 1)) expect(Math.hypot(spot.x - other.x, spot.y - other.y)).toBeGreaterThan(radius * 2 + 20);
            }
        }
    });
});

describe("伏笔", () => {
    const node = (role: AuthorLedgerNode["role"], chapter: string, written: boolean): AuthorLedgerNode => ({role, chapter, written, note: null}) as unknown as AuthorLedgerNode;
    const row = (id: string, nodes: readonly AuthorLedgerNode[], over: Partial<AuthorLedgerRow> = {}): AuthorLedgerRow => ({id, name: id, stage: "planted", dropped: false, lastMentioned: null, silence: null, nodes, ...over}) as unknown as AuthorLedgerRow;

    test("这一章的、久未提起的、别的分开；三步各写在哪一章，这一章的那处优先", () => {
        const seeds = chapterSeeds("5", [
            row("here", [node("plant", "1", true), node("echo", "3", true), node("mislead", "5", false)]),
            row("quiet", [node("plant", "1", true)], {silence: {chapters: 4, long: true}, lastMentioned: "2"}),
            row("quieter", [node("plant", "1", true)], {silence: {chapters: 9, long: true}}),
            row("dropped", [node("plant", "2", true)], {silence: {chapters: 3, long: true}, dropped: true}),
        ], {here: {name: "饭卡"}});
        expect(seeds.here).toEqual([{id: "here", name: "饭卡", here: [{role: "mislead", written: false}], steps: {plant: {chapter: "1", written: true}, echo: {chapter: "5", written: false}, payoff: null}, dropped: false, paidOff: false, note: null}]);
        expect(seeds.silent.map((item) => [item.id, item.since])).toEqual([["quieter", "1"], ["quiet", "2"]]);
        expect(seeds.others.map((item) => item.id)).toEqual(["dropped"]);
        expect(seedsWaiting(seeds, [])).toBe(true);
        expect(seedsWaiting({here: [{...seeds.here[0]!, here: [{role: "echo", written: true}]}], others: seeds.others, silent: []}, [])).toBe(false);
    });

    test("到期与待定：到期的在前；挂在这一章的拍、人、秘密上的也列；定了的与不相干的不列", () => {
        const decision = (id: string, over: Partial<AuthorDecisionItem>): AuthorDecisionItem => ({id, status: "pending", overdue: false, due: null, about: [], ...over}) as unknown as AuthorDecisionItem;
        const items = [decision("near", {about: [{kind: "entry", id: "jin"}]}), decision("field", {about: [{kind: "address", entry: "jin", path: "x"}]}), decision("far", {about: [{kind: "entry", id: "dad"}], due: "9"}), decision("late", {overdue: true, due: "2"}), decision("now", {due: "5"}), decision("done", {status: "decided", due: "5"})];
        expect(dueDecisions("5", items, new Set(["jin"])).map((item) => item.id)).toEqual(["late", "now", "near", "field"]);
    });
});
