/**
 * 会话分页的范围、顺序、游标与搜索（docs/specs/agent/sessions.md 输出 34）。索引条目直接构造：这里只看取哪几条、按什么顺序；
 * 写过之后索引跟着变、变化事件与远程链路在 `../session-pages.test.ts`。
 */

import {describe, expect, test} from "bun:test";

import type {SessionIndexEntry} from "@notnotype/nb-harness/kernel/contracts";

import {SESSION_TREE_MAX, sessionPage, sessionsById, sessionTree} from "./session-catalog";

function entry(id: string, at: number, over: Partial<SessionIndexEntry> = {}): SessionIndexEntry {
    return {id, profile: "writer", project: "book", title: `标题 ${id}`, description: null, archived: false, background: false, createdAt: at, lastActivityAt: at, turns: 0, throughSeq: 1, ...over};
}
const child = (id: string, at: number, parent: string, over: Partial<SessionIndexEntry> = {}): SessionIndexEntry => entry(id, at, {caller: {kind: "session", id: parent} as SessionIndexEntry["caller"], ...over});

function page(entries: readonly SessionIndexEntry[], query: Partial<Parameters<typeof sessionPage>[1]> = {}): {ids: string[]; nextCursor: string | null; total: number} {
    const found = sessionPage(entries, {limit: 20, ...query});
    if (found === "invalid-cursor") throw new Error("invalid cursor");
    return {ids: found.items.map((item) => item.entry.id), nextCursor: found.nextCursor, total: found.total};
}

describe("一批顶层会话（输出 34）", () => {
    test("归档、后台、有归属的树和别的作品不列；子会话不单独列，它的活动让父会话排到前面", () => {
        const entries = [
            entry("a", 10),
            entry("b", 20),
            child("a1", 30, "a"),
            child("a2", 40, "a1"),
            entry("archived", 50, {archived: true}),
            entry("background", 51, {background: true}),
            entry("owned", 52, {owner: {plugin: "x", id: "bot"} as SessionIndexEntry["owner"]}),
            child("owned-child", 53, "owned"),
            entry("elsewhere", 54, {project: "other"}),
        ];
        const found = sessionPage(entries, {project: "book", limit: 20});
        if (found === "invalid-cursor") throw new Error("invalid cursor");
        expect(found.items.map((item) => [item.entry.id, item.updatedAt])).toEqual([["a", 40], ["b", 20]]);
        expect(found.total).toBe(2);
        expect(page(entries).ids).toEqual(["elsewhere", "a", "b"]);
    });

    test("归档的子会话的活动不算给父会话", () => {
        const entries = [entry("a", 10), entry("b", 20), child("a1", 99, "a", {archived: true})];
        expect(page(entries).ids).toEqual(["b", "a"]);
    });

    test("按游标一批批取完，不重不漏；同一时刻的按 id 分批也不漏；最后一批没有游标", () => {
        const entries = ["a", "b", "c", "d", "e"].map((id) => entry(id, id === "c" || id === "b" ? 7 : id.charCodeAt(0) - 96));
        const seen: string[] = [];
        let cursor: string | undefined;
        for (;;) {
            const next = page(entries, {limit: 2, ...(cursor === undefined ? {} : {cursor})});
            expect(next.total).toBe(5);
            seen.push(...next.ids);
            if (next.nextCursor === null) break;
            cursor = next.nextCursor;
        }
        expect(seen).toEqual(["c", "b", "e", "d", "a"]);
    });

    test("两批之间有会话新建或被顶到前面：下一批从上一批末尾接着取，不重复已经给过的", () => {
        const before = [entry("a", 10), entry("b", 20), entry("c", 30)];
        const first = page(before, {limit: 2});
        expect(first.ids).toEqual(["c", "b"]);
        const after = [entry("a", 40), entry("b", 20), entry("c", 30), entry("d", 50)];
        expect(page(after, {limit: 2, cursor: first.nextCursor!}).ids).toEqual([]);
    });

    test("搜索匹配标题与说明的子串、不分大小写，命中数是总的命中数", () => {
        const entries = [entry("a", 1, {title: "Draft Chapter"}), entry("b", 2, {title: null, description: "关于 chapter 三的讨论"}), entry("c", 3, {title: "别的"})];
        expect(page(entries, {query: " CHAPTER ", limit: 1})).toMatchObject({ids: ["b"], total: 2});
    });

    test("解不开的游标", () => {
        for (const cursor of ["nonsense", Buffer.from("{}").toString("base64url"), Buffer.from("[\"x\",1]").toString("base64url")]) {
            expect(sessionPage([entry("a", 1)], {limit: 1, cursor})).toBe("invalid-cursor");
        }
    });

    test("按 id 取不受范围限制，按要的顺序，没有的略过", () => {
        const entries = [entry("a", 1), child("a1", 9, "a"), entry("z", 3, {archived: true})];
        expect(sessionsById(entries, ["z", "missing", "a"]).map((item) => [item.entry.id, item.updatedAt])).toEqual([["z", 3], ["a", 9]]);
    });

    test("5000 个会话时一批在 50 毫秒以内", () => {
        const entries = Array.from({length: 5000}, (_, index) => (index % 5 === 0 || index === 0 ? entry(`s${String(index)}`, index) : child(`s${String(index)}`, index, `s${String(index - (index % 5))}`)));
        sessionPage(entries, {limit: 50});
        const started = performance.now();
        sessionPage(entries, {project: "book", query: "标题", limit: 50});
        expect(performance.now() - started).toBeLessThan(50);
    });
});

describe("一个会话所在的树（输出 34）", () => {
    const shape = (entries: readonly SessionIndexEntry[], id: string, limit?: number) => sessionTree(entries, id, limit).map((item) => [item.entry.id, item.updatedAt]);

    test("从树里任一个会话取到的都是整棵：根排第一，其余按自己与后代的最近活动倒序；归档、后台的与它们以下的不在", () => {
        const entries = [
            entry("a", 10), entry("b", 90),
            child("a1", 20, "a"), child("a2", 30, "a"), child("a11", 40, "a1"),
            child("gone", 50, "a", {archived: true}), child("below-gone", 60, "gone"), child("hidden", 70, "a", {background: true}),
        ];
        const whole = [["a", 40], ["a11", 40], ["a1", 40], ["a2", 30]];
        expect(shape(entries, "a")).toEqual(whole);
        expect(shape(entries, "a11")).toEqual(whole);
        expect(shape(entries, "missing")).toEqual([]);
    });

    test("父会话归档了：断开处当根，不把它挂到更上面；自己归档的会话照样取得到自己", () => {
        const entries = [entry("a", 1), child("a1", 2, "a", {archived: true}), child("a11", 3, "a1"), child("a111", 4, "a11")];
        expect(shape(entries, "a11")).toEqual([["a11", 4], ["a111", 4]]);
        expect(shape(entries, "a1")[0]).toEqual(["a", 4]);
    });

    test("超过上限：近的先留，留下的每一个都能走到根；请求的旧会话与它的祖先总在", () => {
        const recent = Array.from({length: SESSION_TREE_MAX}, (_, index) => child(`n${String(index)}`, 1000 + index, "root"));
        // 最近的一个挂在很旧的中间会话下面：要留它，中间的也得留。
        const entries = [entry("root", 1), child("old", 2, "root"), child("deep", 5000, "old"), child("stale", 3, "root"), child("asked", 4, "stale"), ...recent];
        const found = sessionTree(entries, "asked");
        const ids = new Set(found.map((item) => item.entry.id));
        expect(found).toHaveLength(SESSION_TREE_MAX);
        expect(["root", "stale", "asked", "old", "deep", "n199"].every((id) => ids.has(id))).toBe(true);
        expect(ids.has("n0")).toBe(false);
        expect(found.slice(1).every((item) => item.entry.caller?.kind === "session" && ids.has(item.entry.caller.id))).toBe(true);
        // 只剩一个位置时，要两个位置的跳过，换下一个放得下的。
        expect(shape([entry("r", 1), child("mid", 2, "r"), child("leaf", 9, "mid"), child("near", 5, "r")], "r", 2).map(([id]) => id)).toEqual(["r", "near"]);
    });

    test("记录里的派出关系成环时不死循环", () => {
        const entries = [child("a", 1, "b"), child("b", 2, "a")];
        expect(sessionTree(entries, "a").map((item) => item.entry.id).sort()).toEqual(["a", "b"]);
    });
});
