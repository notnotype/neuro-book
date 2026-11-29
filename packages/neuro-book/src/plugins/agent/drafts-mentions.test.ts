/** 草稿的条数与过期（docs/specs/agent/conversation.md 输出 29）与 `@` 菜单（输出 28）。 */

import {describe, expect, test} from "bun:test";

import {DRAFT_TTL_MS, draftOf, MAX_DRAFTS, NO_DRAFTS, withDraft} from "./web/drafts";
import {createFileMentions, referenceText} from "./web/mentions";

describe("草稿", () => {
    test("写、读、空文字删掉", () => {
        const one = withDraft(NO_DRAFTS, "a", "字", 100);
        expect(draftOf(one, "a", 100)).toBe("字");
        expect(draftOf(one, "b", 100)).toBeNull();
        expect(draftOf(withDraft(one, "a", "", 200), "a", 200)).toBeNull();
    });

    test("过期的读不到，写的时候丢掉；只留最近的几条", () => {
        const old = withDraft(NO_DRAFTS, "old", "字", 0);
        expect(draftOf(old, "old", DRAFT_TTL_MS + 1)).toBeNull();
        expect(withDraft(old, "new", "字", DRAFT_TTL_MS + 1).items.map((item) => item.session)).toEqual(["new"]);
        let many = NO_DRAFTS;
        for (let index = 0; index < MAX_DRAFTS + 3; index += 1) many = withDraft(many, `s${index}`, "字", index);
        expect(many.items).toHaveLength(MAX_DRAFTS);
        expect(draftOf(many, "s0", MAX_DRAFTS)).toBeNull();
        expect(draftOf(many, `s${MAX_DRAFTS + 2}`, MAX_DRAFTS)).toBe("字");
    });
});

describe("拖进来与右键引用的写法", () => {
    test("链接文字是地址的最后一段，文件夹去掉末尾的斜杠；几个之间与末尾各一个空格；含空格的地址按方言写在尖括号里", () => {
        expect(referenceText(["sessions://s1/home/plan.md"])).toBe("[plan.md](sessions://s1/home/plan.md) ");
        expect(referenceText(["profiles://main/notes/", "project://第一章 草稿.md"])).toBe("[notes](profiles://main/notes/) [第一章 草稿.md](<project://第一章 草稿.md>) ");
    });
});

describe("@ 菜单", () => {
    const texts = () => ({title: "引用文件", empty: "没有匹配", noProject: "没有作品", failed: "失败了"});
    const context = (query: string, trigger = "@") => ({trigger, query, atStart: false}) as never;
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
    const SOURCES = [
        {directory: "project://", label: null, limit: 20},
        {directory: "sessions://s1/home", label: "会话", limit: 8},
        {directory: "profiles://写手", label: "Profile 笔记", limit: 8},
    ];

    test("几处一起查，都到了才出列表、按给的先后；选中插入全局地址的引用，文件名里的 # 编码、标题优先；说明写来源与相对路径", async () => {
        let changes = 0;
        const asked: Array<[string, number]> = [];
        const mentions = createFileMentions({
            find: async (directory, _query, limit) => {
                asked.push([directory, limit]);
                if (directory === "project://") return {ok: true, value: {truncated: false, items: [{address: "project://正文/第#3章.md", name: "第#3章.md", title: "雨夜"}]}};
                if (directory === "sessions://s1/home") return {ok: true, value: {truncated: false, items: [{address: "sessions://s1/home/草稿/雨.md", name: "雨.md"}]}};
                return {ok: true, value: {truncated: false, items: []}};
            },
            sources: () => SOURCES,
            texts,
            onChange: () => {
                changes += 1;
            },
            now: () => 0,
        });
        expect(mentions.resolve(context("雨"))).toMatchObject({loading: true});
        await settle();
        expect(asked).toEqual([["project://", 20], ["sessions://s1/home", 8], ["profiles://写手", 8]]);
        expect(changes).toBe(3);
        const menu = mentions.resolve(context("雨"));
        expect(menu.items.map((item) => [item.label, item.description])).toEqual([["雨夜", "正文/第#3章.md"], ["雨.md", "会话 · 草稿/雨.md"]]);
        expect(menu.items.map((item) => item.insertText)).toEqual(["[雨夜](project://正文/第%233章.md)", "[雨.md](sessions://s1/home/草稿/雨.md)"]);
    });

    test("记下的结果过了 10 秒：先照样显示，同时重问一次，到了换成新的（会话的 home 里刚写的文件、刚建出来的目录）", async () => {
        let now = 0;
        let files: Array<{address: string; name: string}> = [];
        let asked = 0;
        const mentions = createFileMentions({
            find: async () => {
                asked += 1;
                return files.length === 0 ? {ok: false, code: "not-found", detail: "还没有 home"} : {ok: true, value: {truncated: false, items: files}};
            },
            sources: () => [SOURCES[1]!],
            texts,
            onChange: () => undefined,
            now: () => now,
        });
        mentions.resolve(context("plan"));
        await settle();
        expect(mentions.resolve(context("plan")).items).toEqual([]);
        files = [{address: "sessions://s1/home/plan.md", name: "plan.md"}];
        now = 9_999;
        mentions.resolve(context("plan"));
        await settle();
        expect(asked).toBe(1);
        now = 10_000;
        expect(mentions.resolve(context("plan")).items).toEqual([]);
        await settle();
        expect(asked).toBe(2);
        expect(mentions.resolve(context("plan")).items.map((item) => item.id)).toEqual(["sessions://s1/home/plan.md"]);
        expect(asked).toBe(2);
    });

    test("一处都没有时说明；目录还没建出来的那一处没有文件；一处失败只少那一组，全都失败才说明，下一次再问；别的触发字符不管", async () => {
        const none = createFileMentions({find: async () => ({ok: false, code: "unavailable", detail: ""}), sources: () => [], texts, onChange: () => undefined, now: () => 0});
        expect(none.resolve(context(""))).toMatchObject({items: [], emptyText: "没有作品"});
        expect(none.resolve(context("", "$")).items).toEqual([]);

        let calls = 0;
        let broken = new Set(["sessions://s1/home"]);
        const partly = createFileMentions({
            find: async (directory) => {
                calls += 1;
                if (broken.has(directory)) return {ok: false, code: "io-failed", detail: "读不了"};
                if (directory === "profiles://写手") return {ok: false, code: "not-found", detail: "还没有笔记"};
                return {ok: true, value: {truncated: false, items: [{address: "project://a.md", name: "a.md"}]}};
            },
            sources: () => SOURCES,
            texts,
            onChange: () => undefined, now: () => 0,
        });
        partly.resolve(context("a"));
        await settle();
        expect(partly.resolve(context("a")).items.map((item) => item.id)).toEqual(["project://a.md"]);

        // 别处都失败、只剩还没建出目录的那一处：是“没有匹配”，不是失败。
        broken = new Set(["project://", "sessions://s1/home"]);
        partly.resolve(context("c"));
        await settle();
        expect(partly.resolve(context("c"))).toMatchObject({items: [], emptyText: "没有匹配"});

        broken = new Set(SOURCES.map((source) => source.directory));
        calls = 0;
        partly.resolve(context("b"));
        await settle();
        expect(partly.resolve(context("b"))).toMatchObject({items: [], emptyText: "失败了"});
        expect(partly.resolve(context("b"))).toMatchObject({loading: true});
        await settle();
        expect(calls).toBe(6);
    });
});
