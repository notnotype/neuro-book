import {describe, expect, it} from "bun:test";

import type {Text} from "@notnotype/nb-ui/text";

import {OPEN_ENTRY_COMMAND} from "../../shared/contracts";
import {nameCard, sameNameItem} from "./name-card";
import type {NamedEntry} from "./name-index";

type Read = Parameters<typeof nameCard>[0];

const STAR: NamedEntry = {id: "star", name: "星瑕", aliases: ["哥哥"], kind: "人物"};
const JIN: NamedEntry = {id: "jin", name: "星瑾", aliases: ["小瑾"], kind: "人物"};
const ANYA: NamedEntry = {id: "anya", name: "安雅", aliases: [], kind: "人物"};
const MASK: NamedEntry = {id: "mask", name: "银星", aliases: ["星瑕"], kind: "人物", sameAs: "star"};
const ALL = new Map([STAR, JIN, ANYA, MASK].map((entry) => [entry.id, entry]));
const CAUTION = {label: "不知道", text: "哥哥每天夜里去了哪里"};

const read = (entry: NamedEntry, summary: string, fields: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {}, refNames: Read["refNames"] = {}): Read => ({
    refNames,
    view: {id: entry.id, deleted: false, appeared: true, name: entry.name, aliases: entry.aliases, summary, text: [], upcoming: [], components: [],
        namespaces: Object.fromEntries(Object.entries(fields).map(([name, values]) => [name, {type: name, version: 1, fields: Object.fromEntries(Object.entries(values).map(([id, value]) => [id, {value}]))}]))},
});
/** 文字引用写成“键 参数”，看得出写的是哪一条。 */
const said = (text: Text): string => (typeof text === "string" ? text : "key" in text && typeof text.key === "string" ? [text.key.split(".").at(-1), ...Object.values((text as {readonly params?: Record<string, unknown>}).params ?? {})].join(" ") : JSON.stringify(text));
const rowsOf = (card: ReturnType<typeof nameCard>): string[] => card.rows.map(({label, text}) => `${said(label)}：${said(text)}`);

describe("一个名字的小卡片", () => {
    it("最醒目的是简介，身份跟在名字后面；下面是称呼、提醒与外貌，至多三行", () => {
        const card = nameCard(read(STAR, "替妹妹扛下一切的哥哥", {
            character: {身份: "高中生"},
            look: {外貌: "银发，眼角有痣"},
            rel: {关系: [{id: "jin", 关系: "妹妹", 称呼: "小瑾"}, {id: "anya", 称呼: "安医生"}]},
        }), STAR, ALL, CAUTION);
        expect(card).toMatchObject({title: "星瑕", tone: "person", kind: "高中生", lead: "替妹妹扛下一切的哥哥", open: {command: OPEN_ENTRY_COMMAND, args: {id: "star"}}});
        expect(rowsOf(card)).toEqual(["callsLabel：calls 星瑾 小瑾 安雅 安医生", "不知道：哥哥每天夜里去了哪里", "look：银发，眼角有痣"]);
        expect(card.rows.map((row) => row.warn === true)).toEqual([false, true, false]);
    });

    it("没填身份时取简介开头那个短说明，简介里不再说一遍；取不出就不写，也不写“人物”", () => {
        const summary = "星瑕的妹妹，只认识“哥哥”，还在生他的气";
        expect(nameCard(read(JIN, summary), JIN, ALL, null)).toMatchObject({kind: "星瑕的妹妹", lead: "只认识“哥哥”，还在生他的气"});
        expect(nameCard(read(JIN, summary, {character: {身份: "高中生"}}), JIN, ALL, null)).toMatchObject({kind: "高中生", lead: summary});
        for (const plain of ["替妹妹扛下一切的哥哥", "从小在海边的灯塔里长大的孩子，不爱说话"]) {
            const card = nameCard(read(JIN, plain), JIN, ALL, null);
            expect([card.kind, card.lead]).toEqual([undefined, plain]);
        }
    });

    it("没写简介不拿外貌顶上，直接是下面几行；什么都没写就只剩名字", () => {
        const card = nameCard(read(JIN, " ", {look: {外貌: "短发"}}), JIN, ALL, null);
        expect(card.lead).toBeUndefined();
        expect(rowsOf(card)).toEqual(["look：短发", "aliases：小瑾"]);
        const bare = nameCard(read(ANYA, ""), ANYA, ALL, null);
        expect([bare.lead, bare.rows]).toEqual([undefined, []]);
    });

    it("此刻的状态比穿着、外貌优先，只写一条，不拼成一句", () => {
        const look = {外貌: "银发", 现在穿的: "雨衣"};
        expect(rowsOf(nameCard(read(ANYA, "", {character: {现在的状态: "左臂\n骨折"}, look}), ANYA, ALL, null))).toEqual(["state：左臂 骨折"]);
        expect(rowsOf(nameCard(read(ANYA, "", {look}), ANYA, ALL, null))).toEqual(["wearing：雨衣"]);
    });

    it("还没揭晓的马甲：它的卡片不写本名与提醒，本体的卡片不提它", () => {
        const mask = nameCard(read(MASK, "夜里出现的魔法少女", {rel: {关系: [{id: "star", 称呼: "本人"}]}}), MASK, ALL, CAUTION);
        expect(JSON.stringify(mask)).not.toContain("星瑕");
        expect(mask.rows).toEqual([]);
        const body = nameCard(read({...STAR, aliases: ["哥哥", "银星"]}, "哥哥", {rel: {关系: [{id: "mask", 称呼: "另一个我"}]}}), STAR, ALL, null);
        expect(rowsOf(body)).toEqual(["aliases：哥哥"]);
    });

    it("还没出场的人不写进称呼", () => {
        expect(rowsOf(nameCard(read(ANYA, "", {rel: {关系: [{id: "later", 称呼: "老师"}]}}), ANYA, ALL, null))).toEqual([]);
    });

    it("地点写现状，物品写在谁手里与状态，种类跟在名字后面", () => {
        const shop: NamedEntry = {id: "shop", name: "旧书店", aliases: [], kind: "地点"};
        const watch: NamedEntry = {id: "watch", name: "怀表", aliases: [], kind: "物品"};
        const place = nameCard(read(shop, "", {place: {现状: "正在盘点"}}), shop, ALL, null);
        expect([place.tone, place.kind, rowsOf(place)]).toEqual(["place", "地点", ["now：正在盘点"]]);
        const item = nameCard(read(watch, "停在三点", {item: {持有者: {ref: "jin"}, 状态: "碎了"}}, {jin: "星瑾"}), watch, ALL, null);
        expect([item.tone, item.kind, rowsOf(item)]).toEqual(["thing", "物品", ["holder：星瑾", "now：碎了"]]);
    });

    it("同名的一行写种类与简介", () => {
        expect(sameNameItem(read(STAR, "哥哥"), STAR)).toMatchObject({kind: "人物", lead: "哥哥", rows: [], open: {args: {id: "star"}}});
    });
});
