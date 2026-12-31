/** 作者读取里的细纲（docs/specs/plot/outline.md）：线的选择、名字表与放得下的大小，接在真实的世界服务上。 */

import {afterAll, beforeAll, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {AuthorOutputs} from "../web/author";
import {composeAddOutlineNote} from "../core/outline/note-writes";
import {MARK_IDS} from "../shared/declarations";
import {PlotService} from "../testing/service";
import {chapter, learns, present} from "../testing/world";
import {remoteAuthor} from "./author";
import {fail, type Failure} from "./results";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-plot-author-outline", "unit");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

type Answer = {readonly ok: true; readonly value: AuthorOutputs["chapterOutline"]} | Failure;

test("细纲带名字表；没有这一章明说；三十拍、拍拍写满的长章放得下", async () => {
    const world = await PlotService.open(join(root, "book"), ["1", "2"]);
    try {
        const read = async (input: {chapter: string; line?: string}) => await remoteAuthor({snapshot: async () => world.service.snapshot()} as never).methods.chapterOutline(input as never, undefined as never) as Answer;
        const people = await Promise.all(["星瑕", "星瑾", "彗"].map((name) => world.person(name)));
        const secret = await world.point("哥哥就是星瑕", people[0]!);
        const hall = await world.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: "客厅", aliases: [], summary: "", text: [], data: {}}});
        for (let index = 0; index < 30; index += 1) {
            await world.change(chapter("1", index), {
                kind: "plan",
                text: `第 ${String(index + 1)} 拍，${"话".repeat(120)}`,
                description: "说明".repeat(200),
                cast: people.map(present),
                marks: [{kind: MARK_IDS.where, version: 1, entry: hall}, learns(secret)],
            });
        }
        const found = await read({chapter: "1"});
        if (!found.ok) throw new Error(found.detail.code);
        expect(found.value.line).toBe("main");
        expect(found.value.groups.flatMap((group) => group.beats)).toHaveLength(30);
        expect([...people, secret, hall].map((id) => found.value.names[id]?.name)).toEqual(["星瑕", "星瑾", "彗", "哥哥就是星瑕", "客厅"]);
        expect(await read({chapter: "9"})).toEqual(fail("chapter-not-found"));
        expect(await read({chapter: "1", line: "没有这条线"})).toEqual(fail("line-not-found"));
    } finally {
        await world.stop();
    }
});

test("没给写手的注释与拍写明是哪条、写到了谁，名字一起给", async () => {
    const world = await PlotService.open(join(root, "withheld"), ["1"]);
    try {
        const asked: string[] = [];
        const remote = remoteAuthor({snapshot: async () => world.service.snapshot()} as never, (id) => void asked.push(id) as undefined);
        const hero = await world.person("林晚");
        const truth = await world.point("旧宅失火的真凶", hero, {保密: "topSecret"});
        const beat = await world.change(chapter("1"), {kind: "plan", text: "进门", cast: [present(hero)]});
        const add = async (text: string): Promise<string> => {
            const composed = composeAddOutlineNote({view: world.service.snapshot().view}, {chapter: "1", on: {kind: "beat", beat}, text});
            if (!composed.ok) throw new Error(composed.code);
            return (await world.publish(composed.puts))["tmp:note"]!;
        };
        const kept = await add("进门要慢");
        const held = await add("旧宅失火的真凶先别露");
        world.texts.set("1", "他推开了门。");
        world.service.textChanged("1");
        const written = await world.change(chapter("1", 9), {text: "想起旧宅失火的真凶", cast: [present(hero)], told: [{source: "chapter", chapter: "1", quote: "他推开了门。"}]});
        const found = await remote.methods.chapterOutline({chapter: "1"} as never, undefined as never) as Answer;
        if (!found.ok) throw new Error(found.detail.code);
        // 两条作者都看得到，只有写到绝密那条标明没给写手。
        expect(found.value.groups.flatMap((group) => group.beats).find((item) => item.beat === beat)!.notes.map((note) => note.id)).toEqual([kept, held]);
        expect(found.value.withheld).toEqual([{note: held, reason: "name", entries: [truth]}]);
        expect(found.value.withheldBeats).toEqual([{beat: written, entries: [truth]}]);
        expect(found.value.names[truth]?.name).toBe("旧宅失火的真凶");
        // 与简报用同一份写作指示判。
        expect(asked).toEqual(["1"]);
    } finally {
        await world.stop();
    }
});
