import {describe, expect, test} from "bun:test";

import type {FilesService} from "nbook/plugins/files/shared/contracts";

import {lessonChapter} from "./lesson-chapter";

/** 活页夹的替身：按给的次序列出，正文按地址取；`broken` 里的读失败。 */
function binder(chapters: ReadonlyArray<readonly [string, string]>, options: {broken?: readonly string[]; unlisted?: boolean} = {}): Pick<FilesService, "list" | "read"> {
    const texts = new Map(chapters.map(([name, text]) => [`project://manuscripts.binder/${name}`, text]));
    return {
        list: async () => (options.unlisted === true
            ? {ok: false, code: "not-found", detail: "no binder"}
            : {ok: true, value: {folder: "binder", contentRoot: null, entries: [{name: "binder.xml", kind: "file"}, ...chapters.map(([name]) => ({name, kind: "file" as const}))]}}) as never,
        read: async (address) => (options.broken?.includes(address) === true || !texts.has(address)
            ? {ok: false, code: "io", detail: "broken"}
            : {ok: true, value: {text: texts.get(address)!, baseline: {} as never}}) as never,
    };
}

describe("学一遍带上的那一章", () => {
    test("活动标签是活页夹里的章节：用它", async () => {
        expect(await lessonChapter({active: "project://manuscripts.binder/00002-雨.md", files: binder([["00001-开头.md", "正文"]])})).toBe("project://manuscripts.binder/00002-雨.md");
    });

    test("活动标签不是章节：按列出的次序取第一个有正文的，空白的与读不到的跳过", async () => {
        const files = binder([["00001-空.md", "  \n"], ["00002-坏.md", "正文"], ["00003-有.md", "煎焦的蛋"], ["00004-后.md", "更后"]], {broken: ["project://manuscripts.binder/00002-坏.md"]});
        expect(await lessonChapter({active: "project://设定/人物.md", files})).toBe("project://manuscripts.binder/00003-有.md");
    });

    test("都没有正文、或活页夹读不到：null", async () => {
        expect(await lessonChapter({active: "", files: binder([["00001-空.md", ""]])})).toBeNull();
        expect(await lessonChapter({active: "", files: binder([], {unlisted: true})})).toBeNull();
    });
});
