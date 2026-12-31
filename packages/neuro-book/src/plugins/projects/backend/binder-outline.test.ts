/** 作品的卷数与章数（docs/specs/runtime/projects.md 输出第 17 条）：从真实的活页夹清单文件里数。 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {binderOutline} from "./binder-outline";

let root: string;
beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-projects", "outline");
});
afterEach(() => rm(root, {recursive: true, force: true}));

const write = async (xml: string): Promise<void> => {
    await mkdir(join(root, "manuscripts.binder"), {recursive: true});
    await writeFile(join(root, "manuscripts.binder", "binder.xml"), xml);
};

describe("作品的卷数与章数", () => {
    it("卷只数最外层有名字的分组，章连嵌在里面的一起数", async () => {
        await write(`<?xml version="1.0"?>\n<binder>\n<!-- 序章 --><chapter id="1"/><group title="第一卷"><chapter id="2"/><group title="上"><chapter id="3"><segment from="2" line="b"/></chapter></group></group><group title=" "><chapter id="4"/></group></binder>`);
        expect(await binderOutline(root)).toEqual({volumes: 1, chapters: 4});
    });

    it("清单是空的给零；没有活页夹为 null；清单坏了抛错", async () => {
        await write("<binder></binder>");
        expect(await binderOutline(root)).toEqual({volumes: 0, chapters: 0});
        await write("<binder><chapter></binder>");
        await expect(binderOutline(root)).rejects.toThrow("binder.xml");
        await rm(join(root, "manuscripts.binder"), {recursive: true});
        expect(await binderOutline(root)).toBeNull();
    });
});
