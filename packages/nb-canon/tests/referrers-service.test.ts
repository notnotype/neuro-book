/**
 * 反查读取（docs/specs/canon/project.md 的 `referrers`）：真实 `WorldService`、真实分段日志。哪些条目在一个位置上经一个字段指向
 * 这个条目：引用字段、以引用为键的列表、列表元素里的引用子字段都算（与发布时列引用同一个规则）；删除的与尚未出场的不列，
 * 按位置与模式算，副信息取同一条目上的文字字段。
 */

import {describe, expect, test} from "bun:test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type ComponentDeclaration, type Entry, type WriteRequest} from "../src/index";
import {openTestService} from "./fixtures/service";
import {chapter as at, planned as unbooked, written} from "./fixtures/world";

const CHAPTERS = ["ch1", "ch2", "ch3"];
const PEOPLE: ComponentDeclaration = {
    id: "t.person",
    label: "人物",
    namespace: "character",
    version: 1,
    fields: [
        {id: "身份", label: "身份", kind: "text"},
        {id: "现在在哪", label: "现在在哪", kind: "ref", targets: ["地点"]},
        {id: "年龄", label: "年龄", kind: "number"},
    ],
    instanceFields: true,
};
const ORG: ComponentDeclaration = {
    id: "t.org",
    label: "组织",
    namespace: "org",
    version: 1,
    fields: [
        {id: "成员", label: "成员", kind: "list", keyedBy: "ref", targets: ["人物"], item: [{id: "职位", label: "职位", kind: "text"}]},
        // 列表元素里的引用子字段：也算指向（components.md 输出 18）。
        {id: "据点们", label: "据点们", kind: "list", item: [{id: "地点", label: "地点", kind: "ref", targets: ["地点"]}]},
    ],
};
const registry = buildRegistry([PEOPLE, ORG]);
const author = {kind: "author"} as const;
let sequence = 0;
const id = () => `req-${String(++sequence)}`;
const end = (chapter: string) => ({kind: "chapter" as const, chapter, edge: "end" as const});

function entry(tmp: string, name: string, type: string, data: Entry["init"]["data"], extra: Partial<Entry> = {}): Entry {
    return {id: tmp, type, parent: null, folder: "", order: 0, init: {name, aliases: [], summary: "", text: [], data}, ...extra};
}
const person = (tmp: string, name: string, at: string | null, extra: Partial<Entry> = {}, 身份: string | null = null): Entry => entry(tmp, name, "人物", {character: {type: PEOPLE.id, version: 1, enabled: true, fields: {身份, 现在在哪: at === null ? null : {ref: at}, 年龄: null}}}, extra);
const place = (tmp: string, name: string, extra: Partial<Entry> = {}): Entry => entry(tmp, name, "地点", {}, extra);
const put = (value: Entry): NonNullable<WriteRequest["puts"]>[number] => ({ref: {kind: "entry", id: value.id}, after: value});

function moved(tmp: string, who: string, to: string, chapter: string, booked = true): NonNullable<WriteRequest["puts"]>[number] {
    const patches = [{op: "set" as const, at: {entry: who, path: "character.现在在哪"}, value: {ref: to}}];
    const draft = booked ? written(tmp, at(chapter, 10), patches, {text: "搬走", involves: [who]}) : unbooked(tmp, at(chapter, 10), patches, {text: "搬走", involves: [who]});
    return {ref: {kind: "change", id: tmp}, after: draft};
}

/** 第 3 章开头的一拍：阿七在它之前出场，所以第 3 章末尾读得到、第 1 章末尾读不到。 */
const gate = (): NonNullable<WriteRequest["puts"]>[number] => ({ref: {kind: "change", id: "tmp:gate"}, after: written("tmp:gate", at("ch3", 0), [], {text: "阿七到场"})});
const AT_GATE = {kind: "before", change: "tmp:gate"} as const;

async function service(label: string) {
    const root = await createTestTmpRoot("nb-canon-referrers", label);
    return openTestService(root, {texts: new Map(CHAPTERS.map((chapter) => [chapter, ""])), chapters: CHAPTERS, registry});
}

async function publish(world: Awaited<ReturnType<typeof service>>, puts: WriteRequest["puts"]): Promise<Record<string, string>> {
    const result = await world.publish({requestId: id(), by: author, what: "edit", title: "写", baseVersion: world.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

type Page = Exclude<ReturnType<Awaited<ReturnType<typeof service>>["referrers"]>, string>;
const names = (page: Page | string): string[] | string => (typeof page === "string" ? page : page.items.map((item) => item.name));

describe("反查读取（project.md 的 referrers）", () => {
    test("引用字段：按树序列出指向它的，删除的与这个位置上尚未出场的不列；值随位置变，结果跟着变；副信息取文字字段", async () => {
        const world = await service("ref");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家")), put(place("tmp:school", "学院"))]);
            const [home, school] = [ids["tmp:home"]!, ids["tmp:school"]!];
            const people = await publish(world, [
                gate(),
                put(person("tmp:xia", "星瑕", home, {order: 0}, "高中生")),
                put(person("tmp:jin", "星瑾", home, {order: 1})),
                put(person("tmp:qi", "阿七", home, {order: 2, appears: AT_GATE})),
                put(person("tmp:gone", "星屑", home, {order: 3, deleted: true})),
                put(person("tmp:far", "白灵", school, {order: 4})),
            ]);
            // 星瑾第 2 章搬去学院。
            await publish(world, [moved("tmp:c", people["tmp:jin"]!, school, "ch2")]);
            expect(names(world.referrers({entry: home, via: "character.现在在哪", position: end("ch1")}))).toEqual(["星瑕", "星瑾"]);
            expect(names(world.referrers({entry: home, via: "character.现在在哪", position: end("ch3")}))).toEqual(["星瑕", "阿七"]);
            expect(names(world.referrers({entry: school, via: "character.现在在哪", position: end("ch3")}))).toEqual(["星瑾", "白灵"]);
            const withDetail = world.referrers({entry: home, via: "character.现在在哪", detail: "character.身份", position: end("ch1")});
            if (typeof withDetail === "string") throw new Error(withDetail);
            expect(withDetail.items).toEqual([{id: people["tmp:xia"]!, name: "星瑕", kind: "人物", detail: "高中生"}, {id: people["tmp:jin"]!, name: "星瑾", kind: "人物"}]);
            expect(withDetail.total).toBe(2);
        } finally {
            await world.stop();
        }
    });

    test("被用在多少处（usage）：子条目、引用它的条目、写到它的变更各数一次，已删除的不算；条目不在时说不在", async () => {
        const world = await service("usage");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家"))]);
            const home = ids["tmp:home"]!;
            const count = () => {
                const read = world.usage(home);
                if (typeof read === "string") throw new Error(read);
                return {children: read.children, entries: read.entries, changes: read.changes};
            };
            expect(count()).toEqual({children: 0, entries: 0, changes: 0});
            const people = await publish(world, [
                put(person("tmp:xia", "星瑕", home)),
                put(person("tmp:jin", "星瑾", null)),
                put(person("tmp:gone", "星屑", home, {deleted: true})),
                put(place("tmp:room", "书房", {parent: home})),
            ]);
            await publish(world, [moved("tmp:c", people["tmp:jin"]!, home, "ch2")]);
            expect(count()).toEqual({children: 1, entries: 1, changes: 1});
            expect(world.usage(people["tmp:gone"]!)).toBe("not-found");
            expect(world.usage("没有")).toBe("not-found");
        } finally {
            await world.stop();
        }
    });

    test("以引用为键的列表与列表元素里的引用子字段都算指向", async () => {
        const world = await service("list");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家")), put(person("tmp:xia", "星瑕", null))]);
            const [home, xia] = [ids["tmp:home"]!, ids["tmp:xia"]!];
            await publish(world, [
                put(entry("tmp:a", "魔法少女部", "组织", {org: {type: ORG.id, version: 1, enabled: true, fields: {成员: [{id: xia, 职位: "前成员"}], 据点们: []}}})),
                put(entry("tmp:b", "联邦", "组织", {org: {type: ORG.id, version: 1, enabled: true, fields: {成员: [], 据点们: [{id: "e1", label: "老宅", 地点: {ref: home}}]}}}, {order: 1})),
            ]);
            expect(names(world.referrers({entry: xia, via: "org.成员"}))).toEqual(["魔法少女部"]);
            expect(names(world.referrers({entry: home, via: "org.据点们"}))).toEqual(["联邦"]);
            expect(names(world.referrers({entry: home, via: "org.成员"}))).toEqual([]);
        } finally {
            await world.stop();
        }
    });

    test("按计划模式：计划里的搬家只在按计划的读取里算", async () => {
        const world = await service("plan");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家")), put(place("tmp:school", "学院"))]);
            const [home, school] = [ids["tmp:home"]!, ids["tmp:school"]!];
            const xia = (await publish(world, [put(person("tmp:xia", "星瑕", home))]))["tmp:xia"]!;
            await publish(world, [moved("tmp:p", xia, school, "ch2", false)]);
            expect(names(world.referrers({entry: school, via: "character.现在在哪", position: end("ch3")}))).toEqual([]);
            expect(names(world.referrers({entry: school, via: "character.现在在哪", position: end("ch3"), mode: "planned"}))).toEqual(["星瑕"]);
            expect(names(world.referrers({entry: home, via: "character.现在在哪", position: end("ch3"), mode: "planned"}))).toEqual([]);
        } finally {
            await world.stop();
        }
    });

    test("via 不是类型固定的引用字段或键控列表、detail 不是文字字段：invalid-input；条目不存在或已删除：not-found", async () => {
        const world = await service("invalid");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家")), put(place("tmp:gone", "废墟", {deleted: true}))]);
            const home = ids["tmp:home"]!;
            for (const via of ["character.身份", "character.年龄", "nobody.现在在哪", "character.不存在", "现在在哪", ".现在在哪", "org.据点们.地点"]) {
                expect([via, world.referrers({entry: home, via})]).toEqual([via, "invalid-input"]);
            }
            expect(world.referrers({entry: home, via: "character.现在在哪", detail: "character.年龄"})).toBe("invalid-input");
            expect(world.referrers({entry: ids["tmp:gone"]!, via: "character.现在在哪"})).toBe("not-found");
            expect(world.referrers({entry: "e999", via: "character.现在在哪"})).toBe("not-found");
        } finally {
            await world.stop();
        }
    });

    test("不汇总下级：下级地点上的人只算那个下级地点的", async () => {
        const world = await service("nested");
        try {
            const city = (await publish(world, [put(place("tmp:city", "京城"))]))["tmp:city"]!;
            const street = (await publish(world, [put(place("tmp:street", "朱雀街", {parent: city}))]))["tmp:street"]!;
            await publish(world, [put(person("tmp:xia", "星瑕", street)), put(person("tmp:jin", "星瑾", city, {order: 1}))]);
            expect(names(world.referrers({entry: city, via: "character.现在在哪"}))).toEqual(["星瑾"]);
            expect(names(world.referrers({entry: street, via: "character.现在在哪"}))).toEqual(["星瑕"]);
        } finally {
            await world.stop();
        }
    });

    test("分页：按条数与游标翻，世界变了旧游标作废", async () => {
        const world = await service("paging");
        try {
            const home = (await publish(world, [put(place("tmp:home", "星家"))]))["tmp:home"]!;
            // 删除的与这时还没出场的夹在中间：先筛掉再分页，第一页仍是两个能列的。
            await publish(world, [
                gate(),
                ...["甲", "乙", "丙"].map((name, index) => put(person(`tmp:${String(index)}`, name, home, {order: index * 2}))),
                put(person("tmp:gone", "星屑", home, {order: 1, deleted: true})),
                put(person("tmp:late", "阿七", home, {order: 3, appears: AT_GATE})),
            ]);
            const first = world.referrers({entry: home, via: "character.现在在哪", position: end("ch1")}, undefined, 2);
            if (typeof first === "string") throw new Error(first);
            expect([first.items.map((item) => item.name), first.total]).toEqual([["甲", "乙"], 3]);
            const second = world.referrers({entry: home, via: "character.现在在哪", position: end("ch1")}, first.cursor, 2);
            if (typeof second === "string") throw new Error(second);
            expect([second.items.map((item) => item.name), second.cursor]).toEqual([["丙"], undefined]);
            await publish(world, [put(person("tmp:new", "丁", home, {order: 9}))]);
            expect(world.referrers({entry: home, via: "character.现在在哪", position: end("ch1")}, first.cursor, 2)).toBe("cursor-stale");
        } finally {
            await world.stop();
        }
    });
});

describe("条目读取给出引用字段指向的条目的名字（project.md 的 entry）", () => {
    test("按读取位置上的名字；指向删除的条目写“已删除的条目”；没有引用值时不带这一项", async () => {
        const world = await service("ref-names");
        try {
            const ids = await publish(world, [put(place("tmp:home", "星家")), put(place("tmp:gone", "废墟"))]);
            const [home, gone] = [ids["tmp:home"]!, ids["tmp:gone"]!];
            const people = await publish(world, [put(person("tmp:xia", "星瑕", home)), put(person("tmp:jin", "星瑾", gone, {order: 1})), put(person("tmp:qi", "阿七", null, {order: 2}))]);
            await publish(world, [put({...world.world.data.entries.get(gone)!, deleted: true})]);
            const names = (id: string) => {
                const read = world.entry(id, end("ch1"), "actual");
                if (typeof read === "string" || read.view === null) throw new Error(JSON.stringify(read));
                return (read as {readonly refNames?: Readonly<Record<string, string>>}).refNames;
            };
            expect(names(people["tmp:xia"]!)).toEqual({[home]: "星家"});
            expect(names(people["tmp:jin"]!)).toEqual({[gone]: "已删除的条目"});
            expect(names(people["tmp:qi"]!)).toBeUndefined();
        } finally {
            await world.stop();
        }
    });
});

describe("名字按读取位置取、副信息截到 200 个字", () => {
    test("被指向的条目与指向它的条目第 2 章改了名：第 1 章末尾读旧名、第 3 章末尾读新名（referrers 的名字与 entry 的 refNames 都是）；副信息超过 200 个字只留前 200 个，不切开表情这类两个码元的字", async () => {
        const world = await service("names-at");
        try {
            const home = (await publish(world, [put(place("tmp:home", "老宅"))]))["tmp:home"]!;
            const long = "😀".repeat(210);
            const xia = (await publish(world, [put(person("tmp:xia", "小瑕", home, {}, long))]))["tmp:xia"]!;
            const rename = (tmp: string, who: string, name: string, key: number): NonNullable<WriteRequest["puts"]>[number] => ({ref: {kind: "change", id: tmp}, after: written(tmp, at("ch2", key), [{op: "set", at: {entry: who, path: "entry.name"}, value: name}], {text: "改名", involves: [who]})});
            await publish(world, [rename("tmp:r1", xia, "星瑕", 10), rename("tmp:r2", home, "星家", 11)]);
            const page = (chapter: string) => {
                const read = world.referrers({entry: home, via: "character.现在在哪", detail: "character.身份", position: end(chapter)});
                if (typeof read === "string") throw new Error(read);
                return read.items[0]!;
            };
            expect(page("ch1").name).toBe("小瑕");
            expect(page("ch3").name).toBe("星瑕");
            expect(page("ch3").detail).toBe("😀".repeat(200));
            const refNames = (chapter: string) => (world.entry(xia, end(chapter), "actual") as {readonly refNames?: Readonly<Record<string, string>>}).refNames;
            expect(refNames("ch1")).toEqual({[home]: "老宅"});
            expect(refNames("ch3")).toEqual({[home]: "星家"});
        } finally {
            await world.stop();
        }
    });
});
