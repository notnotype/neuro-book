/**
 * 会话分页的范围、顺序、游标与搜索（docs/specs/agent/sessions.md 输出 34）。索引条目直接构造：这里只看取哪几条、按什么顺序；
 * 写过之后索引跟着变、变化事件与远程链路在 `../session-pages.test.ts`。
 */

import {describe, expect, test} from "bun:test";

import type {SessionIndexEntry} from "@notnotype/nb-harness/kernel/contracts";

import {sessionPage, sessionsById} from "./session-catalog";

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
