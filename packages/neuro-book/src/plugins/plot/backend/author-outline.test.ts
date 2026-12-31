/** 作者读取里的细纲（docs/specs/plot/outline.md）：线的选择、名字表与放得下的大小，接在真实的世界服务上。 */

import {afterAll, beforeAll, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {AuthorOutputs} from "../web/author";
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
